from fastapi import HTTPException


def pick(body: dict, allowed: list[str]) -> dict:
    return {k: body[k] for k in allowed if k in body}


def need(body: dict, *keys):
    missing = [k for k in keys if body.get(k) in (None, "")]
    if missing:
        raise HTTPException(422, f"Missing: {', '.join(missing)}")


def one_of(value, options, field):
    if value not in options:
        raise HTTPException(422, f"{field} must be one of {', '.join(options)}")
    return value
