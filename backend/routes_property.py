"""Properties, units, leases, expenses ($ or %), and the deal analyzer."""
import json

from fastapi import APIRouter, Body, Depends, HTTPException

from . import market_data
from .auth import assert_property_access, current_user, require_role, visible_property_ids
from .db import get_conn, insert, row, rows, update
from .finance import analyze, default_expenses, property_statement
from .routes_core import _create_user
from .util import need, one_of, pick, tax_view

router = APIRouter(prefix="/api")
realtor = require_role("realtor")
owner_side = require_role("realtor", "investor")

PROP_FIELDS = ["name", "address", "city", "state", "zip", "property_type", "year_built", "sqft", "purchase_price",
               "purchase_date", "current_value", "loan_balance", "mortgage_payment", "status", "investor_id",
               "image_url", "notes", "community_id"]


def _full_property(conn, p: dict, user: dict) -> dict:
    units = rows(conn, "SELECT * FROM units WHERE property_id = ? ORDER BY name", (p["id"],))
    leases = rows(conn, """SELECT l.*, r.name AS renter_name, r.email AS renter_email, r.phone AS renter_phone,
                                  un.name AS unit_name
                           FROM leases l JOIN units un ON un.id = l.unit_id JOIN users r ON r.id = l.renter_id
                           WHERE un.property_id = ? ORDER BY l.status, l.start_date DESC""", (p["id"],))
    expenses = rows(conn, """SELECT e.*, u.name AS created_by_name FROM expenses e LEFT JOIN users u ON u.id = e.created_by
                             WHERE property_id = ? ORDER BY frequency, category""", (p["id"],))
    p["statement"] = property_statement(p, units, leases, expenses)
    active = {l["unit_id"]: l for l in leases if l["status"] == "active"}
    for u in units:
        lease = active.get(u["id"])
        u["lease"] = lease
    if user["role"] == "renter":
        # Renters only see their own unit and lease; owner financials stay private.
        mine = {l["unit_id"] for l in leases if l["renter_id"] == user["id"]}
        units = [u for u in units if u["id"] in mine]
        return {k: p.get(k) for k in ("id", "name", "address", "city", "state", "zip", "property_type", "image_url",
                                      "community_id", "community_name")} | {
            "units": units}
    p["units"] = units
    p["leases"] = leases
    p["expenses"] = expenses
    p["one_time_expenses_total"] = round(sum(e["value"] for e in expenses if e["frequency"] == "one_time"
                                             and e["value_type"] == "usd"), 2)
    p["investor"] = None
    if p["investor_id"]:
        inv = tax_view(row(conn, "SELECT * FROM investors WHERE id = ?", (p["investor_id"],)))
        inv["members"] = rows(conn, """SELECT u.id, u.name, u.email, m.ownership_pct, m.title FROM investor_members m
                                       JOIN users u ON u.id = m.user_id WHERE m.investor_id = ?""", (inv["id"],))
        for m in inv["members"]:
            m["monthly_share"] = round(p["statement"]["cash_flow"] * m["ownership_pct"] / 100, 2)
        p["investor"] = inv
    p["maintenance_open"] = row(conn, """SELECT COUNT(*) n FROM maintenance_requests WHERE property_id = ?
                                         AND status NOT IN ('completed','cancelled')""", (p["id"],))["n"]
    return p


@router.get("/properties")
def list_properties(user=Depends(current_user)):
    with get_conn() as conn:
        ids = visible_property_ids(conn, user)
        props = rows(conn, """SELECT p.*, i.name AS investor_name, i.kind AS investor_kind, c.name AS community_name
                              FROM properties p LEFT JOIN investors i ON i.id = p.investor_id
                              LEFT JOIN communities c ON c.id = p.community_id ORDER BY p.status, p.name""")
        if ids is not None:
            props = [p for p in props if p["id"] in ids]
        out = []
        for p in props:
            full = _full_property(conn, p, user)
            if user["role"] != "renter":
                full.pop("leases", None)
                full.pop("expenses", None)
            out.append(full)
        return out


@router.get("/properties/{pid}")
def get_property(pid: int, user=Depends(current_user)):
    with get_conn() as conn:
        assert_property_access(conn, user, pid)
        p = row(conn, """SELECT p.*, i.name AS investor_name, c.name AS community_name FROM properties p
                         LEFT JOIN investors i ON i.id = p.investor_id LEFT JOIN communities c ON c.id = p.community_id
                         WHERE p.id = ?""", (pid,))
        if not p:
            raise HTTPException(404, "Property not found")
        return _full_property(conn, p, user)


@router.post("/properties")
def create_property(body: dict = Body(...), user=Depends(realtor)):
    need(body, "name", "address", "city", "state")
    data = pick(body, PROP_FIELDS)
    data["state"] = data["state"].upper()
    data["realtor_id"] = user["id"]
    with get_conn() as conn:
        pid = insert(conn, "properties", data)
        units = body.get("units") or [{"name": "Main", "beds": body.get("beds", 3), "baths": body.get("baths", 2),
                                       "sqft": body.get("sqft"), "market_rent": body.get("market_rent", 0)}]
        for u in units:
            insert(conn, "units", {"property_id": pid, **pick(u, ["name", "beds", "baths", "sqft", "market_rent"])})
        for e in body.get("expenses") or []:
            _insert_expense(conn, pid, e, user["id"])
    return get_property(pid, user)


@router.patch("/properties/{pid}")
def edit_property(pid: int, body: dict = Body(...), user=Depends(realtor)):
    data = pick(body, PROP_FIELDS)
    if "status" in data:
        one_of(data["status"], ["prospect", "active", "sold"], "status")
    for k in ("investor_id", "community_id"):
        if k in data and data[k] in ("", 0):
            data[k] = None
    with get_conn() as conn:
        update(conn, "properties", pid, data)
    return get_property(pid, user)


@router.delete("/properties/{pid}")
def delete_property(pid: int, user=Depends(realtor)):
    with get_conn() as conn:
        conn.execute("DELETE FROM properties WHERE id = ?", (pid,))
    return {"ok": True}


# ---------------------------------------------------------------- units
@router.post("/properties/{pid}/units")
def add_unit(pid: int, body: dict = Body(...), user=Depends(realtor)):
    need(body, "name")
    with get_conn() as conn:
        insert(conn, "units", {"property_id": pid, **pick(body, ["name", "beds", "baths", "sqft", "market_rent"])})
    return get_property(pid, user)


@router.patch("/units/{uid}")
def edit_unit(uid: int, body: dict = Body(...), user=Depends(realtor)):
    with get_conn() as conn:
        update(conn, "units", uid, pick(body, ["name", "beds", "baths", "sqft", "market_rent"]))
        return row(conn, "SELECT * FROM units WHERE id = ?", (uid,))


@router.delete("/units/{uid}")
def delete_unit(uid: int, user=Depends(realtor)):
    with get_conn() as conn:
        conn.execute("DELETE FROM units WHERE id = ?", (uid,))
    return {"ok": True}


# ---------------------------------------------------------------- expenses
def _insert_expense(conn, pid, body, user_id):
    need(body, "category")
    if body.get("value") in (None, ""):
        raise HTTPException(422, "Missing: value")
    one_of(body.get("value_type", "usd"), ["usd", "pct"], "value_type")
    one_of(body.get("pct_basis", "rent"), ["rent", "value"], "pct_basis")
    one_of(body.get("frequency", "monthly"), ["monthly", "annual", "one_time"], "frequency")
    if body.get("frequency") == "one_time" and body.get("value_type") == "pct":
        raise HTTPException(422, "A one-time expense must be a dollar amount")
    return insert(conn, "expenses", {"property_id": pid, "created_by": user_id,
                                     **pick(body, ["category", "description", "value_type", "value", "pct_basis",
                                                   "frequency", "expense_date", "vendor", "maintenance_id"])})


@router.post("/properties/{pid}/expenses")
def add_expense(pid: int, body: dict = Body(...), user=Depends(owner_side)):
    with get_conn() as conn:
        assert_property_access(conn, user, pid)
        _insert_expense(conn, pid, body, user["id"])
    return get_property(pid, user)


@router.patch("/expenses/{eid}")
def edit_expense(eid: int, body: dict = Body(...), user=Depends(owner_side)):
    with get_conn() as conn:
        e = row(conn, "SELECT * FROM expenses WHERE id = ?", (eid,))
        if not e:
            raise HTTPException(404, "Expense not found")
        assert_property_access(conn, user, e["property_id"])
        update(conn, "expenses", eid, pick(body, ["category", "description", "value_type", "value", "pct_basis",
                                                  "frequency", "expense_date", "vendor"]))
    return get_property(e["property_id"], user)


@router.delete("/expenses/{eid}")
def delete_expense(eid: int, user=Depends(owner_side)):
    with get_conn() as conn:
        e = row(conn, "SELECT * FROM expenses WHERE id = ?", (eid,))
        if not e:
            raise HTTPException(404, "Expense not found")
        assert_property_access(conn, user, e["property_id"])
        conn.execute("DELETE FROM expenses WHERE id = ?", (eid,))
    return get_property(e["property_id"], user)


# ---------------------------------------------------------------- leases
@router.get("/leases")
def list_leases(user=Depends(current_user)):
    with get_conn() as conn:
        ids = visible_property_ids(conn, user)
        out = rows(conn, """SELECT l.*, r.name AS renter_name, r.email AS renter_email, un.name AS unit_name,
                                   p.id AS property_id, p.name AS property_name
                            FROM leases l JOIN users r ON r.id = l.renter_id JOIN units un ON un.id = l.unit_id
                            JOIN properties p ON p.id = un.property_id ORDER BY l.status, l.end_date""")
        if user["role"] == "renter":
            return [l for l in out if l["renter_id"] == user["id"]]
        return out if ids is None else [l for l in out if l["property_id"] in ids]


@router.post("/leases")
def create_lease(body: dict = Body(...), user=Depends(realtor)):
    """Body: unit_id, renter_id or renter {name,email,phone,password}, start_date, end_date, rent, ..."""
    need(body, "unit_id", "start_date", "end_date", "rent")
    one_of(body.get("late_fee_type", "usd"), ["usd", "pct"], "late_fee_type")
    with get_conn() as conn:
        if not row(conn, "SELECT id FROM units WHERE id = ?", (body["unit_id"],)):
            raise HTTPException(404, "Unit not found")
        if row(conn, "SELECT id FROM leases WHERE unit_id = ? AND status = 'active'", (body["unit_id"],)) \
                and body.get("status", "active") == "active":
            raise HTTPException(409, "That unit already has an active lease")
        renter_id = body.get("renter_id") or _create_user(conn, body.get("renter") or {}, "renter", user["id"])
        lid = insert(conn, "leases", {"renter_id": renter_id, **pick(body, [
            "unit_id", "start_date", "end_date", "rent", "deposit", "due_day", "late_fee_type", "late_fee_value",
            "grace_days", "status"])})
        if float(body.get("deposit") or 0) > 0 and body.get("bill_deposit", True):
            insert(conn, "charges", {"lease_id": lid, "kind": "deposit", "description": "Security deposit",
                                     "amount": float(body["deposit"]), "due_date": body["start_date"]})
        return row(conn, "SELECT * FROM leases WHERE id = ?", (lid,))


@router.patch("/leases/{lid}")
def edit_lease(lid: int, body: dict = Body(...), user=Depends(realtor)):
    data = pick(body, ["start_date", "end_date", "rent", "deposit", "due_day", "late_fee_type", "late_fee_value",
                       "grace_days", "status"])
    with get_conn() as conn:
        update(conn, "leases", lid, data)
        return row(conn, "SELECT * FROM leases WHERE id = ?", (lid,))


# ---------------------------------------------------------------- analyzer
@router.get("/market")
def market(city: str = "", state: str = "", price: float | None = None, beds: float | None = None,
           user=Depends(current_user)):
    return market_data.lookup(city, state, price, beds)


@router.get("/market/list")
def market_list(user=Depends(current_user)):
    return {"metros": market_data.known_markets(), "states": sorted(market_data.STATES)}


@router.get("/analyze/defaults")
def analyzer_defaults(city: str = "", state: str = "", price: float | None = None, beds: float | None = None,
                      user=Depends(current_user)):
    m = market_data.lookup(city, state, price, beds)
    p = price or m["median_price"]
    return {
        "market": m,
        "inputs": {
            "city": city, "state": m["state"], "address": "", "beds": beds or 3, "baths": 2, "sqft": None,
            "purchase_price": p, "after_repair_value": p, "rehab_cost": 0,
            "closing_costs_type": "pct", "closing_costs": 3,
            "financed": True, "down_payment_pct": 25, "interest_rate": 7.0, "loan_term_years": 30,
            "monthly_rent": m["estimated_rent"], "other_income": 0, "vacancy_type": "pct", "vacancy": 5,
            "expenses": default_expenses(m["property_tax_pct"], m["insurance_annual"]),
            "appreciation_pct": m["appreciation_pct"], "rent_growth_pct": m["rent_growth_pct"],
            "expense_growth_pct": 3, "hold_years": 10, "selling_costs_pct": 7,
        },
    }


@router.post("/analyze")
def run_analysis(body: dict = Body(...), user=Depends(current_user)):
    return analyze(body)


@router.get("/analyses")
def list_analyses(user=Depends(current_user)):
    with get_conn() as conn:
        if user["role"] == "investor":
            from .auth import investor_ids_for
            inv = investor_ids_for(conn, user["id"]) or [-1]
            q = ",".join("?" * len(inv))
            out = rows(conn, f"""SELECT a.*, u.name AS author FROM analyses a JOIN users u ON u.id = a.user_id
                                 WHERE a.user_id = ? OR a.shared_investor_id IN ({q})
                                 ORDER BY a.created_at DESC""", [user["id"], *inv])
        else:
            out = rows(conn, """SELECT a.*, u.name AS author, i.name AS shared_with FROM analyses a
                                JOIN users u ON u.id = a.user_id LEFT JOIN investors i ON i.id = a.shared_investor_id
                                WHERE a.user_id = ? ORDER BY a.created_at DESC""", (user["id"],))
        for a in out:
            a["inputs"] = json.loads(a["inputs"])
            a["summary"] = json.loads(a["summary"]) if a["summary"] else None
        return out


@router.post("/analyses")
def save_analysis(body: dict = Body(...), user=Depends(current_user)):
    need(body, "name", "inputs")
    res = analyze(body["inputs"])
    summary = {"grade": res["grade"], "cash_flow": res["monthly"]["cash_flow"],
               "cap_rate": res["metrics"]["cap_rate"], "cash_on_cash": res["metrics"]["cash_on_cash"],
               "arr": res["metrics"]["arr"], "irr": res["metrics"]["irr"],
               "price": res["summary"]["purchase_price"], "rent": res["monthly"]["rent"]}
    i = body["inputs"]
    with get_conn() as conn:
        aid = insert(conn, "analyses", {"user_id": user["id"], "name": body["name"],
                                        "location": ", ".join(x for x in [i.get("address"), i.get("city"), i.get("state")] if x),
                                        "inputs": json.dumps(i), "summary": json.dumps(summary)})
    return {"id": aid, "summary": summary}


@router.delete("/analyses/{aid}")
def delete_analysis(aid: int, user=Depends(current_user)):
    with get_conn() as conn:
        conn.execute("DELETE FROM analyses WHERE id = ? AND user_id = ?", (aid, user["id"]))
    return {"ok": True}


@router.post("/analyses/{aid}/share")
def share_analysis(aid: int, body: dict = Body(...), user=Depends(realtor)):
    with get_conn() as conn:
        conn.execute("UPDATE analyses SET shared_investor_id = ? WHERE id = ? AND user_id = ?",
                     (body.get("investor_id") or None, aid, user["id"]))
    return {"ok": True}


@router.post("/analyses/{aid}/convert")
def convert_analysis(aid: int, body: dict = Body(default={}), user=Depends(realtor)):
    """Turn a saved deal into a property (prospect or active) with its expense lines."""
    with get_conn() as conn:
        a = row(conn, "SELECT * FROM analyses WHERE id = ? AND user_id = ?", (aid, user["id"]))
        if not a:
            raise HTTPException(404, "Analysis not found")
        i = json.loads(a["inputs"])
        res = analyze(i)
    payload = {
        "name": a["name"], "address": i.get("address") or a["name"], "city": i.get("city") or "-",
        "state": i.get("state") or "-", "zip": i.get("zip"), "status": body.get("status", "prospect"),
        "investor_id": body.get("investor_id") or a["shared_investor_id"],
        "purchase_price": i.get("purchase_price"), "current_value": i.get("after_repair_value") or i.get("purchase_price"),
        "loan_balance": res["summary"]["loan_amount"], "mortgage_payment": res["summary"]["monthly_pi"],
        "sqft": i.get("sqft"),
        "units": [{"name": "Main", "beds": i.get("beds", 3), "baths": i.get("baths", 2), "sqft": i.get("sqft"),
                   "market_rent": i.get("monthly_rent", 0)}],
        "expenses": [{"category": e["name"], "value_type": e["value_type"], "value": e["value"],
                      "pct_basis": e.get("pct_basis", "rent"), "frequency": e.get("frequency", "monthly")}
                     for e in i.get("expenses", []) if float(e.get("value") or 0) > 0],
    }
    return create_property(payload, user)
