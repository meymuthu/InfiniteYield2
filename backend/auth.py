"""Password hashing, bearer-token sessions and role checks."""
import hashlib
import hmac
import secrets

from fastapi import Depends, Header, HTTPException

from .db import get_conn, row

_ITER = 200_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), _ITER).hex()
    return f"pbkdf2${_ITER}${salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, iters, salt, digest = stored.split("$")
        check = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iters)).hex()
        return hmac.compare_digest(check, digest)
    except ValueError:
        return False


def create_session(conn, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    conn.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, user_id))
    return token


def public_user(u: dict) -> dict:
    return {k: v for k, v in u.items() if k != "password_hash"}


def current_user(authorization: str = Header(default="")) -> dict:
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Not signed in")
    token = authorization[7:].strip()
    with get_conn() as conn:
        u = row(conn, "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?", (token,))
    if not u:
        raise HTTPException(401, "Session expired")
    u["token"] = token
    return public_user(u)


def require_role(*roles):
    def dep(user: dict = Depends(current_user)) -> dict:
        if user["role"] not in roles:
            raise HTTPException(403, "Not allowed for your role")
        return user
    return dep


def investor_ids_for(conn, user_id: int) -> list[int]:
    return [r["investor_id"] for r in conn.execute(
        "SELECT investor_id FROM investor_members WHERE user_id = ?", (user_id,)).fetchall()]


def visible_property_ids(conn, user: dict) -> list[int] | None:
    """None means 'all properties' (realtor)."""
    if user["role"] == "realtor":
        return None
    if user["role"] == "investor":
        ids = investor_ids_for(conn, user["id"])
        if not ids:
            return []
        q = ",".join("?" * len(ids))
        return [r[0] for r in conn.execute(f"SELECT id FROM properties WHERE investor_id IN ({q})", ids).fetchall()]
    # renter: properties where they hold a lease
    return [r[0] for r in conn.execute(
        """SELECT DISTINCT u.property_id FROM leases l JOIN units u ON u.id = l.unit_id
           WHERE l.renter_id = ?""", (user["id"],)).fetchall()]


def assert_property_access(conn, user: dict, property_id: int):
    ids = visible_property_ids(conn, user)
    if ids is not None and property_id not in ids:
        raise HTTPException(404, "Property not found")
