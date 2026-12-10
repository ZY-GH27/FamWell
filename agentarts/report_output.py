import json


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate model JSON key")
        result[key] = value
    return result


def reject_constant(value):
    raise ValueError("Unexpected constant in model JSON")


def main(args: dict) -> dict:
    raw_output = args.get("raw_output")
    if not isinstance(raw_output, str) or not raw_output.strip():
        raise ValueError("Model output is missing")

    try:
        decoded = json.loads(raw_output, object_pairs_hook=unique_object,
                             parse_constant=reject_constant)
    except ValueError:
        raise ValueError("Model output is not valid JSON") from None

    if not isinstance(decoded, dict):
        raise ValueError("Model output must be a JSON object")
    return {"result": raw_output}
