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


def tax_id(value, kind: str):
    """Normalize an SSN (###-##-####) or EIN (##-#######); blank stays None."""
    if value in (None, ""):
        return None
    digits = "".join(ch for ch in str(value) if ch.isdigit())
    label = "SSN" if kind == "ssn" else "EIN"
    if len(digits) != 9:
        raise HTTPException(422, f"{label} must have 9 digits")
    return f"{digits[:3]}-{digits[3:5]}-{digits[5:]}" if kind == "ssn" else f"{digits[:2]}-{digits[2:]}"


def tax_view(inv: dict, reveal: bool = False) -> dict:
    """Add tax_id_type / tax_id_masked to an investor row. The full SSN is kept only when reveal is set."""
    if not inv:
        return inv
    if inv.get("kind") == "individual":
        ssn = inv.get("ssn")
        inv["tax_id_type"] = "SSN"
        inv["tax_id_masked"] = f"***-**-{ssn[-4:]}" if ssn else None
        if not reveal:
            inv.pop("ssn", None)
    else:
        inv["tax_id_type"] = "EIN"
        inv["tax_id_masked"] = inv.get("ein")
        inv.pop("ssn", None)
    return inv
