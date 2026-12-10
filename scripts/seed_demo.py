"""Initialize or reset the local synthetic families in a single transaction."""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.demo import reset_demo_data
from app.core.security import ApiError, engine_for


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument('--reset-demo', action='store_true', help='replace synthetic demo families only')
    modes.add_argument('--init-demo', action='store_true', help='seed demo data only when demo users are absent')
    args = parser.parse_args()
    try:
        settings = get_settings()
        with Session(engine_for(settings)) as db, db.begin():
            seeded = reset_demo_data(db, settings, initialize_only=args.init_demo)
    except ApiError as exc:
        raise SystemExit(f'Demo seed refused (code {exc.code})') from None
    print('Synthetic demo families seeded successfully.' if seeded else 'Synthetic demo families already initialized.')


if __name__ == '__main__':
    main()
