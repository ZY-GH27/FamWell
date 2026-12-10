"""Export the local OpenAPI examples as deterministic, development-only fixtures."""
import argparse
import json
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / "docs/api/openapi.yaml"
OUTPUT = SPEC.parent / "mock"
METHODS = {"get", "post", "put", "patch", "delete"}


def resolve(spec, obj):
    while "$ref" in obj:
        pointer = obj["$ref"]
        if not pointer.startswith("#/"):
            raise ValueError(f"Expected a local reference: {pointer}")
        obj = spec
        for key in pointer[2:].split("/"):
            obj = obj[key.replace("~1", "/").replace("~0", "~")]
    return obj


def parse_sse(text):
    frames = []
    for block in text.strip().split("\n\n"):
        fields = dict(line.split(": ", 1) for line in block.splitlines())
        fields["data"] = json.loads(fields["data"])
        frames.append(fields)
    return frames


def fixtures(spec):
    result = {}
    for name, example in spec["components"]["examples"].items():
        result[f"{name}.json"] = {**example["value"], "_mock": True}
    for path_item in spec["paths"].values():
        for method, operation in path_item.items():
            if method not in METHODS:
                continue
            prefix = operation["operationId"]
            for status, response_ref in operation["responses"].items():
                response = resolve(spec, response_ref)
                for kind, content in response["content"].items():
                    for variant, candidate in content.get("examples", {}).items():
                        # Reusable HTTP errors are shared across operations.
                        if "$ref" in candidate:
                            continue
                        suffix = "" if variant == "zhang_family" else f".{variant}"
                        if not status.startswith("2"):
                            suffix = f".{status}{suffix}"
                        value = candidate["value"]
                        payload = value if kind == "application/json" else {"events": parse_sse(value)}
                        filename = f"{prefix}{suffix}.json"
                        if filename in result:
                            raise ValueError(f"Duplicate fixture: {filename}")
                        result[filename] = {**payload, "_mock": True}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="check for drift without writing")
    args = parser.parse_args()
    expected = fixtures(yaml.safe_load(SPEC.read_text(encoding="utf-8")))
    stale = set(path.name for path in OUTPUT.glob("*.json")) - expected.keys()
    if stale:
        parser.exit(1, f"Remove obsolete fixtures: {', '.join(sorted(stale))}\n")
    for name, payload in expected.items():
        path = OUTPUT / name
        text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
        if args.check:
            if not path.is_file() or path.read_text(encoding="utf-8") != text:
                parser.exit(1, f"Fixture drift: {name}\n")
        else:
            path.write_text(text, encoding="utf-8")
    print(f"{len(expected)} OpenAPI fixtures {'verified' if args.check else 'generated'}")


if __name__ == "__main__":
    main()
