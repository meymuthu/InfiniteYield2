"""Communities (groups of properties, with HOA details) and property utilities."""
from fastapi import APIRouter, Body, Depends, HTTPException

from .auth import assert_property_access, current_user, require_role, visible_property_ids
from .db import get_conn, insert, row, rows, update
from .finance import property_statement
from .util import need, one_of, pick

router = APIRouter(prefix="/api")
realtor = require_role("realtor")
owner_side = require_role("realtor", "investor")

COMMUNITY_FIELDS = ["name", "city", "state", "zip", "description", "hoa_name", "hoa_contact", "hoa_phone", "hoa_email",
                    "hoa_fee", "hoa_fee_frequency", "amenities", "rules"]


def _statement(conn, p):
    units = rows(conn, "SELECT * FROM units WHERE property_id = ?", (p["id"],))
    leases = rows(conn, "SELECT l.* FROM leases l JOIN units u ON u.id = l.unit_id WHERE u.property_id = ?", (p["id"],))
    expenses = rows(conn, "SELECT * FROM expenses WHERE property_id = ?", (p["id"],))
    return property_statement(p, units, leases, expenses)


def _community(conn, c: dict, user: dict) -> dict:
    props = rows(conn, """SELECT p.*, i.name AS investor_name FROM properties p LEFT JOIN investors i ON i.id = p.investor_id
                          WHERE p.community_id = ? ORDER BY p.name""", (c["id"],))
    ids = visible_property_ids(conn, user)
    if ids is not None:
        props = [p for p in props if p["id"] in ids]
    total_rent = total_cf = 0.0
    units = occupied = 0
    for p in props:
        st = _statement(conn, p)
        p["statement"] = {k: st[k] for k in ("scheduled_rent", "cash_flow", "units", "occupied", "occupancy_pct")}
        total_rent += st["scheduled_rent"]
        total_cf += st["cash_flow"]
        units += st["units"]
        occupied += st["occupied"]
    c["properties"] = props
    c["totals"] = {"properties": len(props), "units": units, "occupied": occupied,
                   "scheduled_rent": round(total_rent, 2), "cash_flow": round(total_cf, 2)}
    return c


def _visible_communities(conn, user):
    allc = rows(conn, "SELECT * FROM communities ORDER BY name")
    ids = visible_property_ids(conn, user)
    if ids is None:
        return allc
    if not ids:
        return []
    q = ",".join("?" * len(ids))
    mine = {r[0] for r in conn.execute(f"SELECT DISTINCT community_id FROM properties WHERE id IN ({q})", ids)}
    return [c for c in allc if c["id"] in mine]


def _clean(data: dict) -> dict:
    if "hoa_fee_frequency" in data:
        one_of(data["hoa_fee_frequency"] or "monthly", ["monthly", "quarterly", "annual"], "hoa_fee_frequency")
        data["hoa_fee_frequency"] = data["hoa_fee_frequency"] or "monthly"
    if data.get("state"):
        data["state"] = data["state"].upper()
    if data.get("hoa_fee") in ("",):
        data["hoa_fee"] = None
    return data


@router.get("/communities")
def list_communities(user=Depends(current_user)):
    with get_conn() as conn:
        return [_community(conn, c, user) for c in _visible_communities(conn, user)]


@router.get("/communities/{cid}")
def get_community(cid: int, user=Depends(current_user)):
    with get_conn() as conn:
        c = next((c for c in _visible_communities(conn, user) if c["id"] == cid), None)
        if not c:
            raise HTTPException(404, "Community not found")
        return _community(conn, c, user)


@router.post("/communities")
def create_community(body: dict = Body(...), user=Depends(realtor)):
    need(body, "name")
    with get_conn() as conn:
        cid = insert(conn, "communities", {**_clean(pick(body, COMMUNITY_FIELDS)), "created_by": user["id"]})
        for pid in body.get("property_ids") or []:
            update(conn, "properties", int(pid), {"community_id": cid})
    return get_community(cid, user)


@router.patch("/communities/{cid}")
def edit_community(cid: int, body: dict = Body(...), user=Depends(realtor)):
    with get_conn() as conn:
        if not row(conn, "SELECT id FROM communities WHERE id = ?", (cid,)):
            raise HTTPException(404, "Community not found")
        update(conn, "communities", cid, _clean(pick(body, COMMUNITY_FIELDS)))
    return get_community(cid, user)


@router.delete("/communities/{cid}")
def delete_community(cid: int, user=Depends(realtor)):
    with get_conn() as conn:
        conn.execute("UPDATE properties SET community_id = NULL WHERE community_id = ?", (cid,))
        conn.execute("DELETE FROM communities WHERE id = ?", (cid,))
    return {"ok": True}


# ---------------------------------------------------------------- utilities
UTILITY_TYPES = ["electric", "gas", "water", "sewer", "trash", "recycling", "internet", "cable_tv", "propane", "heating_oil",
                 "solar", "security", "other"]
UTILITY_FIELDS = ["unit_id", "utility_type", "provider", "account_number", "responsibility", "avg_monthly", "phone",
                  "website", "notes"]


def _utilities(conn, pid, user):
    out = rows(conn, """SELECT ut.*, un.name AS unit_name FROM utilities ut LEFT JOIN units un ON un.id = ut.unit_id
                        WHERE ut.property_id = ? ORDER BY ut.utility_type, un.name""", (pid,))
    if user["role"] == "renter":
        # Renters see the services for their unit (or the whole building) and who pays; not owner account numbers.
        mine = {r[0] for r in conn.execute("SELECT unit_id FROM leases WHERE renter_id = ?", (user["id"],))}
        out = [u for u in out if u["unit_id"] is None or u["unit_id"] in mine]
        for u in out:
            if u["responsibility"] == "owner":
                u.pop("account_number", None)
                u.pop("avg_monthly", None)
    return out


def _check_utility(conn, pid, data):
    if "utility_type" in data:
        one_of(data["utility_type"], UTILITY_TYPES, "utility_type")
    if "responsibility" in data:
        one_of(data["responsibility"], ["owner", "renter", "split"], "responsibility")
    if data.get("unit_id") in ("", 0):
        data["unit_id"] = None
    if data.get("unit_id") and not row(conn, "SELECT id FROM units WHERE id = ? AND property_id = ?", (data["unit_id"], pid)):
        raise HTTPException(422, "That unit is not part of this property")
    if data.get("avg_monthly") == "":
        data["avg_monthly"] = None
    return data


@router.get("/properties/{pid}/utilities")
def list_utilities(pid: int, user=Depends(current_user)):
    with get_conn() as conn:
        assert_property_access(conn, user, pid)
        return _utilities(conn, pid, user)


@router.post("/properties/{pid}/utilities")
def add_utility(pid: int, body: dict = Body(...), user=Depends(owner_side)):
    need(body, "utility_type")
    with get_conn() as conn:
        assert_property_access(conn, user, pid)
        insert(conn, "utilities", {"property_id": pid, **_check_utility(conn, pid, pick(body, UTILITY_FIELDS))})
        return _utilities(conn, pid, user)


@router.patch("/utilities/{uid}")
def edit_utility(uid: int, body: dict = Body(...), user=Depends(owner_side)):
    with get_conn() as conn:
        u = row(conn, "SELECT * FROM utilities WHERE id = ?", (uid,))
        if not u:
            raise HTTPException(404, "Utility not found")
        assert_property_access(conn, user, u["property_id"])
        update(conn, "utilities", uid, _check_utility(conn, u["property_id"], pick(body, UTILITY_FIELDS)))
        return _utilities(conn, u["property_id"], user)


@router.delete("/utilities/{uid}")
def delete_utility(uid: int, user=Depends(owner_side)):
    with get_conn() as conn:
        u = row(conn, "SELECT * FROM utilities WHERE id = ?", (uid,))
        if not u:
            raise HTTPException(404, "Utility not found")
        assert_property_access(conn, user, u["property_id"])
        conn.execute("DELETE FROM utilities WHERE id = ?", (uid,))
        return _utilities(conn, u["property_id"], user)
