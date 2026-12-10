from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Annotated
from uuid import UUID, uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy import create_engine, delete, insert, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.family import refresh_sessions, users

ACCESS_SECONDS = 1800
REFRESH_SECONDS = 604800
ISSUER = "famwell"
AUDIENCE = "famwell-api-v1"
PASSWORDS = PasswordHasher()
DUMMY_HASH = PASSWORDS.hash(uuid4().hex)
BEARER = HTTPBearer(auto_error=False)


class ApiError(Exception):
    def __init__(self, code: int, details: dict | None = None):
        self.code = code
        self.details = details


def utc_now() -> datetime:
    return datetime.now(UTC)


@lru_cache(maxsize=8)
def _engine(settings_url, timeout):
    return create_engine(settings_url, pool_pre_ping=True, hide_parameters=True,
                         connect_args={"connect_timeout": timeout, "options": "-c timezone=UTC"})


def engine_for(settings: Settings):
    return _engine(settings.postgres_url(), settings.probe_timeout_seconds)


def database(request: Request):
    try:
        engine = engine_for(request.app.state.settings)
    except ValueError:
        raise ApiError(10006) from None
    with Session(engine) as session:
        yield session


DB = Annotated[Session, Depends(database)]


def signing_key(settings: Settings) -> str:
    key = settings.jwt_secret.get_secret_value()
    if len(key.encode()) < 32 or key == "__FILL_ME__":
        raise ApiError(10006)
    return key


def rate_limit(request: Request, operation: str, limit: int) -> None:
    # Use the direct peer. Configure trusted proxies at deployment before accepting forwarded addresses.
    peer = request.client.host if request.client else "unknown"
    settings = request.app.state.settings
    script = """local clicks = redis.call('INCR', KEYS[1])
if clicks == 1 then redis.call('EXPIRE', KEYS[1], 60) end
return clicks"""
    try:
        with Redis.from_url(settings.redis_url.get_secret_value(), socket_connect_timeout=2, socket_timeout=2) as client:
            count = client.eval(script, 1, f"famwell:auth:{operation}:{peer}")
    except RedisError:
        raise ApiError(10006) from None
    if count > limit:
        raise ApiError(10008)


def issue_tokens(db: Session, settings: Settings, user) -> dict:
    key = signing_key(settings)
    issued = int(utc_now().timestamp())
    common = {"iss": ISSUER, "aud": AUDIENCE, "sub": str(user.id), "iat": issued, "ver": user.auth_version}
    refresh_id = uuid4()
    db.execute(delete(refresh_sessions).where(refresh_sessions.c.user_id == user.id,
                                              refresh_sessions.c.expires_at <= utc_now()))
    db.execute(insert(refresh_sessions).values(id=refresh_id, user_id=user.id,
                                               expires_at=datetime.fromtimestamp(issued, UTC) + timedelta(seconds=REFRESH_SECONDS)))
    return {
        "access_token": jwt.encode({**common, "kind": "access", "exp": issued + ACCESS_SECONDS}, key, algorithm="HS256"),
        "refresh_token": jwt.encode({**common, "kind": "refresh", "exp": issued + REFRESH_SECONDS,
                                     "jti": str(refresh_id)}, key, algorithm="HS256"),
        "token_type": "Bearer", "expires_in": ACCESS_SECONDS,
    }


def read_token(settings: Settings, token: str, kind: str, error: int) -> dict:
    key = signing_key(settings)
    try:
        required = ["sub", "iat", "exp", "iss", "aud", "kind", "ver"]
        if kind == "refresh":
            required.append("jti")
        claims = jwt.decode(token, key, algorithms=["HS256"], issuer=ISSUER, audience=AUDIENCE,
                            options={"require": required})
        if claims["kind"] != kind or type(claims["ver"]) is not int:
            raise ValueError
        claims["sub"] = UUID(claims["sub"])
        if kind == "refresh":
            claims["jti"] = UUID(claims["jti"])
        return claims
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError):
        raise ApiError(error) from None


def find_user(db: Session, claims: dict, error: int):
    user = db.execute(select(users).where(users.c.id == claims["sub"], users.c.is_active.is_(True),
                                           users.c.auth_version == claims["ver"]).with_for_update(read=True)).first()
    if user is None:
        raise ApiError(error)
    return user


def current_user(request: Request, db: DB,
                 credential: Annotated[HTTPAuthorizationCredentials | None, Depends(BEARER)]):
    if credential is None or len(credential.credentials) > 500:
        raise ApiError(20001)
    claims = read_token(request.app.state.settings, credential.credentials, "access", 20001)
    user = find_user(db, claims, 20001)
    settings = request.app.state.settings
    if user.is_demo and not (settings.demo_enabled and settings.app_env in {"development", "test"}):
        raise ApiError(20001)
    return user


Actor = Annotated[object, Depends(current_user)]


def password_matches(user, password: str) -> bool:
    try:
        return PASSWORDS.verify(user.password_hash if user else DUMMY_HASH, password) and user is not None
    except (VerificationError, InvalidHashError):
        return False
