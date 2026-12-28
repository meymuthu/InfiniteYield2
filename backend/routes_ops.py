"""Bills (charges & payments), bills to investors, public pay links, and maintenance requests."""
import secrets
from datetime import date, datetime

from fastapi import APIRouter, Body, Depends, HTTPException

from .auth import assert_property_access, current_user, investor_ids_for, require_role, visible_property_ids
from .db import get_conn, insert, row, rows, update
from .util import need, one_of, pick

router = APIRouter(prefix="/api")
realtor = require_role("realtor")

CHARGE_SQL = """SELECT c.*, l.renter_id, l.rent AS lease_rent, r.name AS renter_name, un.name AS unit_name,
                       p.id AS property_id, p.name AS property_name,
                       (SELECT COALESCE(SUM(amount),0) FROM payments WHERE charge_id = c.id) AS paid
                FROM charges c JOIN leases l ON l.id = c.lease_id JOIN users r ON r.id = l.renter_id
                JOIN units un ON un.id = l.unit_id JOIN properties p ON p.id = un.property_id"""


def _scoped_charges(conn, user, where="1=1", params=()):
    out = rows(conn, f"{CHARGE_SQL} WHERE {where} ORDER BY c.due_date DESC, c.id DESC", params)
    if user["role"] == "renter":
        out = [c for c in out if c["renter_id"] == user["id"]]
    else:
        ids = visible_property_ids(conn, user)
        if ids is not None:
            out = [c for c in out if c["property_id"] in ids]
    today = date.today().isoformat()
    for c in out:
        c["balance"] = round(c["amount"] - c["paid"], 2)
        c["overdue"] = c["status"] in ("due", "partial") and c["due_date"] < today
    return out


def _charge_for(conn, user, cid):
    found = _scoped_charges(conn, user, "c.id = ?", (cid,))
    if not found:
        raise HTTPException(404, "Bill not found")
    return found[0]


@router.get("/charges")
def list_charges(status: str | None = None, property_id: int | None = None, user=Depends(current_user)):
    with get_conn() as conn:
        out = _scoped_charges(conn, user)
    if status == "open":
        out = [c for c in out if c["status"] in ("due", "partial")]
    elif status:
        out = [c for c in out if c["status"] == status]
    if property_id:
        out = [c for c in out if c["property_id"] == property_id]
    return out


@router.post("/charges")
def create_charge(body: dict = Body(...), user=Depends(realtor)):
    """amount_type 'usd' = dollars, 'pct' = percent of the lease's monthly rent."""
    need(body, "lease_id", "amount", "due_date")
    amount_type = one_of(body.get("amount_type", "usd"), ["usd", "pct"], "amount_type")
    with get_conn() as conn:
        lease = row(conn, "SELECT * FROM leases WHERE id = ?", (body["lease_id"],))
        if not lease:
            raise HTTPException(404, "Lease not found")
        amt = float(body["amount"])
        if amount_type == "pct":
            amt = round(lease["rent"] * amt / 100, 2)
        cid = insert(conn, "charges", {"lease_id": lease["id"], "kind": body.get("kind", "other"),
                                       "description": body.get("description"), "amount": amt,
                                       "due_date": body["due_date"]})
        return _charge_for(conn, user, cid)


@router.post("/charges/generate")
def generate_rent(body: dict = Body(default={}), user=Depends(realtor)):
    """Bill rent for every active lease for the month (YYYY-MM) and assess late fees on overdue rent."""
    month = body.get("month") or date.today().strftime("%Y-%m")
    created = late = 0
    with get_conn() as conn:
        for l in rows(conn, "SELECT * FROM leases WHERE status = 'active'"):
            if not (l["start_date"][:7] <= month <= l["end_date"][:7]):
                continue
            due = f"{month}-{min(int(l['due_day']), 28):02d}"
            if not row(conn, "SELECT id FROM charges WHERE lease_id = ? AND kind = 'rent' AND due_date = ?", (l["id"], due)):
                insert(conn, "charges", {"lease_id": l["id"], "kind": "rent", "amount": l["rent"], "due_date": due,
                                         "description": f"Rent {datetime.strptime(month, '%Y-%m').strftime('%B %Y')}"})
                created += 1
        today = date.today()
        for c in rows(conn, """SELECT c.*, l.late_fee_type, l.late_fee_value, l.grace_days, l.rent FROM charges c
                               JOIN leases l ON l.id = c.lease_id
                               WHERE c.kind = 'rent' AND c.status IN ('due','partial') AND l.late_fee_value > 0"""):
            if (today - date.fromisoformat(c["due_date"])).days <= c["grace_days"]:
                continue
            if row(conn, "SELECT id FROM charges WHERE lease_id = ? AND kind = 'late_fee' AND description = ?",
                   (c["lease_id"], f"Late fee for bill #{c['id']}")):
                continue
            fee = c["late_fee_value"] if c["late_fee_type"] == "usd" else round(c["rent"] * c["late_fee_value"] / 100, 2)
            insert(conn, "charges", {"lease_id": c["lease_id"], "kind": "late_fee", "amount": fee,
                                     "due_date": today.isoformat(), "description": f"Late fee for bill #{c['id']}"})
            late += 1
    return {"rent_bills_created": created, "late_fees_assessed": late, "month": month}


@router.post("/charges/{cid}/pay")
def pay_charge(cid: int, body: dict = Body(default={}), user=Depends(current_user)):
    if user["role"] == "investor":
        raise HTTPException(403, "Investors cannot record payments")
    with get_conn() as conn:
        c = _charge_for(conn, user, cid)
        _record_payment(conn, "payments", "charges", c, body, user["id"])
        return _charge_for(conn, user, cid)


@router.post("/charges/{cid}/void")
def void_charge(cid: int, user=Depends(realtor)):
    with get_conn() as conn:
        update(conn, "charges", cid, {"status": "void"})
        return _charge_for(conn, user, cid)


@router.get("/payments")
def list_payments(user=Depends(current_user)):
    with get_conn() as conn:
        allowed = {c["id"]: c for c in _scoped_charges(conn, user)}
        pays = rows(conn, """SELECT pay.*, u.name AS paid_by_name FROM payments pay LEFT JOIN users u ON u.id = pay.paid_by
                             ORDER BY pay.paid_at DESC""")
    out = []
    for p in pays:
        c = allowed.get(p["charge_id"])
        if c:
            out.append({**p, "description": c["description"] or c["kind"], "property_name": c["property_name"],
                        "unit_name": c["unit_name"], "renter_name": c["renter_name"]})
    return out


def _new_token():
    return secrets.token_urlsafe(12)


@router.post("/charges/{cid}/pay-link")
def charge_pay_link(cid: int, user=Depends(realtor)):
    """Create (once) the shareable link a renter can pay this bill from without signing in."""
    with get_conn() as conn:
        c = _charge_for(conn, user, cid)
        if c["status"] == "void":
            raise HTTPException(409, "This bill is void")
        token = c["pay_token"] or _new_token()
        if not c["pay_token"]:
            update(conn, "charges", cid, {"pay_token": token})
    return {"token": token}


# ---------------------------------------------------------------- bills to investors
INV_CHARGE_KINDS = ["management_fee", "leasing_fee", "repair", "capex", "hoa", "property_tax", "insurance", "utility",
                    "reserve", "capital_call", "other"]
INV_CHARGE_SQL = """SELECT c.*, i.name AS investor_name, i.kind AS investor_kind, p.name AS property_name,
                           (SELECT COALESCE(SUM(amount),0) FROM investor_payments WHERE charge_id = c.id) AS paid
                    FROM investor_charges c JOIN investors i ON i.id = c.investor_id
                    LEFT JOIN properties p ON p.id = c.property_id"""


def _scoped_inv_charges(conn, user, where="1=1", params=()):
    out = rows(conn, f"{INV_CHARGE_SQL} WHERE {where} ORDER BY c.due_date DESC, c.id DESC", params)
    if user["role"] == "investor":
        mine = set(investor_ids_for(conn, user["id"]))
        out = [c for c in out if c["investor_id"] in mine]
    elif user["role"] != "realtor":
        out = []
    today = date.today().isoformat()
    for c in out:
        c["balance"] = round(c["amount"] - c["paid"], 2)
        c["overdue"] = c["status"] in ("due", "partial") and c["due_date"] < today
    return out


def _inv_charge_for(conn, user, cid):
    found = _scoped_inv_charges(conn, user, "c.id = ?", (cid,))
    if not found:
        raise HTTPException(404, "Bill not found")
    return found[0]


@router.get("/investor-charges")
def list_investor_charges(investor_id: int | None = None, user=Depends(require_role("realtor", "investor"))):
    with get_conn() as conn:
        out = _scoped_inv_charges(conn, user)
    return [c for c in out if c["investor_id"] == investor_id] if investor_id else out


@router.post("/investor-charges")
def create_investor_charge(body: dict = Body(...), user=Depends(realtor)):
    """amount_type 'usd' = dollars, 'pct' = percent of the property's scheduled monthly rent (needs property_id)."""
    need(body, "investor_id", "amount", "due_date")
    one_of(body.get("kind", "other"), INV_CHARGE_KINDS, "kind")
    amount_type = one_of(body.get("amount_type", "usd"), ["usd", "pct"], "amount_type")
    with get_conn() as conn:
        if not row(conn, "SELECT id FROM investors WHERE id = ?", (body["investor_id"],)):
            raise HTTPException(404, "Investor not found")
        pid = body.get("property_id") or None
        if pid and not row(conn, "SELECT id FROM properties WHERE id = ? AND investor_id = ?", (pid, body["investor_id"])):
            raise HTTPException(422, "That property is not owned by this investor")
        amt = float(body["amount"])
        if amount_type == "pct":
            if not pid:
                raise HTTPException(422, "Pick a property to bill a percent of its rent")
            rent = row(conn, """SELECT COALESCE(SUM(l.rent),0) r FROM leases l JOIN units u ON u.id = l.unit_id
                                WHERE u.property_id = ? AND l.status = 'active'""", (pid,))["r"]
            if not rent:
                raise HTTPException(422, "That property has no active rent to take a percent of")
            amt = round(rent * amt / 100, 2)
        if amt <= 0:
            raise HTTPException(422, "Amount must be more than $0")
        cid = insert(conn, "investor_charges", {"investor_id": body["investor_id"], "property_id": pid,
                                                "kind": body.get("kind", "other"), "description": body.get("description"),
                                                "amount": amt, "due_date": body["due_date"], "pay_token": _new_token(),
                                                "created_by": user["id"]})
        return _inv_charge_for(conn, user, cid)


@router.post("/investor-charges/{cid}/pay")
def pay_investor_charge(cid: int, body: dict = Body(default={}), user=Depends(require_role("realtor", "investor"))):
    with get_conn() as conn:
        c = _inv_charge_for(conn, user, cid)
        _record_payment(conn, "investor_payments", "investor_charges", c, body, user["id"])
        return _inv_charge_for(conn, user, cid)


@router.post("/investor-charges/{cid}/void")
def void_investor_charge(cid: int, user=Depends(realtor)):
    with get_conn() as conn:
        _inv_charge_for(conn, user, cid)
        update(conn, "investor_charges", cid, {"status": "void"})
        return _inv_charge_for(conn, user, cid)


@router.get("/investor-payments")
def list_investor_payments(user=Depends(require_role("realtor", "investor"))):
    with get_conn() as conn:
        allowed = {c["id"]: c for c in _scoped_inv_charges(conn, user)}
        pays = rows(conn, """SELECT pay.*, u.name AS paid_by_name FROM investor_payments pay
                             LEFT JOIN users u ON u.id = pay.paid_by ORDER BY pay.paid_at DESC""")
    return [{**p, "description": allowed[p["charge_id"]]["description"] or allowed[p["charge_id"]]["kind"],
             "investor_name": allowed[p["charge_id"]]["investor_name"]} for p in pays if p["charge_id"] in allowed]


def _record_payment(conn, pay_table, charge_table, c, body, paid_by):
    if c["status"] in ("paid", "void"):
        raise HTTPException(409, "This bill is already settled")
    try:
        amt = round(float(body.get("amount") or c["balance"]), 2)
    except (TypeError, ValueError):
        raise HTTPException(422, "Enter a valid amount")
    if amt <= 0 or amt > c["balance"] + 0.001:
        raise HTTPException(422, f"Pay between $0.01 and ${c['balance']:,.2f}")
    insert(conn, pay_table, {"charge_id": c["id"], "amount": amt, "method": body.get("method", "ach"),
                             "paid_by": paid_by, "reference": body.get("reference")})
    update(conn, charge_table, c["id"], {"status": "paid" if amt >= c["balance"] - 0.001 else "partial"})


# ---------------------------------------------------------------- public pay links (no login)
def _bill_by_token(conn, token):
    """A pay token points at a renter bill or an investor bill. Returns (kind, charge)."""
    c = row(conn, f"{CHARGE_SQL} WHERE c.pay_token = ?", (token,))
    if c:
        kind = "renter"
        c["payer"] = c["renter_name"]
    else:
        c = row(conn, f"{INV_CHARGE_SQL} WHERE c.pay_token = ?", (token,))
        if not c:
            raise HTTPException(404, "This payment link is not valid")
        kind = "investor"
        c["payer"] = c["investor_name"]
        c["unit_name"] = None
    c["balance"] = round(c["amount"] - c["paid"], 2)
    c["overdue"] = c["status"] in ("due", "partial") and c["due_date"] < date.today().isoformat()
    return kind, c


@router.get("/public/pay/{token}")
def public_bill(token: str):
    with get_conn() as conn:
        kind, c = _bill_by_token(conn, token)
    # Show the first name only: anyone holding the link can see this page.
    payer = c["payer"] if kind == "investor" else (c["payer"] or "").split(" ")[0]
    return {"payer_type": kind, "payer": payer, "kind": c["kind"], "description": c["description"],
            "amount": c["amount"], "paid": c["paid"], "balance": c["balance"], "due_date": c["due_date"],
            "status": c["status"], "overdue": c["overdue"], "property_name": c["property_name"], "unit_name": c["unit_name"],
            "bill_id": c["id"]}


@router.post("/public/pay/{token}")
def public_pay(token: str, body: dict = Body(default={})):
    one_of(body.get("method", "ach"), ["ach", "card"], "method")
    with get_conn() as conn:
        kind, c = _bill_by_token(conn, token)
        who = (body.get("name") or "").strip()
        ref = f"Pay link{' · ' + who if who else ''}"
        if kind == "renter":
            _record_payment(conn, "payments", "charges", c, {**body, "reference": ref}, None)
        else:
            _record_payment(conn, "investor_payments", "investor_charges", c, {**body, "reference": ref}, None)
    return public_bill(token)


# ---------------------------------------------------------------- maintenance
MAINT_SQL = """SELECT m.*, p.name AS property_name, p.address, un.name AS unit_name, u.name AS requested_by_name,
                      u.role AS requested_by_role,
                      (SELECT COUNT(*) FROM maintenance_comments WHERE request_id = m.id) AS comment_count
               FROM maintenance_requests m JOIN properties p ON p.id = m.property_id
               LEFT JOIN units un ON un.id = m.unit_id JOIN users u ON u.id = m.requested_by"""
STATUSES = ["open", "in_progress", "scheduled", "on_hold", "completed", "cancelled"]


def _scoped_maint(conn, user, where="1=1", params=()):
    out = rows(conn, f"""{MAINT_SQL} WHERE {where} ORDER BY
                        CASE m.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
                        CASE m.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                        m.created_at DESC""", params)
    if user["role"] == "renter":
        # renters see requests for their own units (and the ones they filed)
        units = {r[0] for r in conn.execute("SELECT unit_id FROM leases WHERE renter_id = ?", (user["id"],))}
        return [m for m in out if m["requested_by"] == user["id"] or m["unit_id"] in units]
    ids = visible_property_ids(conn, user)
    return out if ids is None else [m for m in out if m["property_id"] in ids]


@router.get("/maintenance")
def list_maintenance(user=Depends(current_user)):
    with get_conn() as conn:
        return _scoped_maint(conn, user)


@router.get("/maintenance/{mid}")
def get_maintenance(mid: int, user=Depends(current_user)):
    with get_conn() as conn:
        found = _scoped_maint(conn, user, "m.id = ?", (mid,))
        if not found:
            raise HTTPException(404, "Request not found")
        m = found[0]
        m["comments"] = rows(conn, """SELECT c.*, u.name AS author, u.role AS author_role FROM maintenance_comments c
                                      JOIN users u ON u.id = c.user_id WHERE request_id = ? ORDER BY c.created_at, c.id""", (mid,))
        if user["role"] == "renter":
            m.pop("estimated_cost", None)
            m.pop("actual_cost", None)
        return m


@router.post("/maintenance")
def create_maintenance(body: dict = Body(...), user=Depends(current_user)):
    need(body, "title")
    one_of(body.get("priority", "normal"), ["low", "normal", "high", "emergency"], "priority")
    with get_conn() as conn:
        if user["role"] == "renter":
            lease = row(conn, """SELECT l.unit_id, un.property_id FROM leases l JOIN units un ON un.id = l.unit_id
                                 WHERE l.renter_id = ? AND l.status = 'active'""", (user["id"],))
            if not lease:
                raise HTTPException(400, "You need an active lease to submit a request")
            pid, unit_id = lease["property_id"], lease["unit_id"]
        else:
            need(body, "property_id")
            pid, unit_id = int(body["property_id"]), body.get("unit_id") or None
            assert_property_access(conn, user, pid)
        mid = insert(conn, "maintenance_requests", {
            "property_id": pid, "unit_id": unit_id, "requested_by": user["id"],
            **pick(body, ["title", "description", "category", "priority", "entry_permitted"])})
    return get_maintenance(mid, user)


@router.patch("/maintenance/{mid}")
def edit_maintenance(mid: int, body: dict = Body(...), user=Depends(current_user)):
    with get_conn() as conn:
        found = _scoped_maint(conn, user, "m.id = ?", (mid,))
        if not found:
            raise HTTPException(404, "Request not found")
        m = found[0]
        if user["role"] == "renter":
            if body.get("status") not in ("cancelled", None) or set(body) - {"status", "description", "entry_permitted"}:
                raise HTTPException(403, "Renters can only update the description or cancel")
            data = pick(body, ["status", "description", "entry_permitted"])
        elif user["role"] == "investor":
            data = {}  # investors follow along and comment
            if body:
                raise HTTPException(403, "Your realtor manages work orders; add a comment instead")
        else:
            data = pick(body, ["title", "description", "category", "priority", "status", "vendor", "scheduled_for",
                               "estimated_cost", "actual_cost"])
        if "status" in data:
            one_of(data["status"], STATUSES, "status")
            if data["status"] != m["status"]:
                note = f"Status changed from {m['status'].replace('_', ' ')} to {data['status'].replace('_', ' ')}"
                insert(conn, "maintenance_comments", {"request_id": mid, "user_id": user["id"], "body": note})
            if data["status"] == "completed":
                data["completed_at"] = datetime.now().isoformat(timespec="seconds")
        data["updated_at"] = datetime.now().isoformat(timespec="seconds")
        update(conn, "maintenance_requests", mid, data)
        # A completed job with a cost becomes a one-time property expense (once).
        cost = data.get("actual_cost", m["actual_cost"])
        if (data.get("status") or m["status"]) == "completed" and cost:
            existing = row(conn, "SELECT id FROM expenses WHERE maintenance_id = ?", (mid,))
            if existing:
                update(conn, "expenses", existing["id"], {"value": float(cost)})
            else:
                insert(conn, "expenses", {"property_id": m["property_id"], "category": "Repairs & maintenance",
                                          "description": f"Work order #{mid}: {m['title']}", "value_type": "usd",
                                          "value": float(cost), "frequency": "one_time",
                                          "expense_date": date.today().isoformat(),
                                          "vendor": data.get("vendor", m["vendor"]), "maintenance_id": mid,
                                          "created_by": user["id"]})
    return get_maintenance(mid, user)


@router.post("/maintenance/{mid}/comments")
def comment_maintenance(mid: int, body: dict = Body(...), user=Depends(current_user)):
    need(body, "body")
    with get_conn() as conn:
        if not _scoped_maint(conn, user, "m.id = ?", (mid,)):
            raise HTTPException(404, "Request not found")
        insert(conn, "maintenance_comments", {"request_id": mid, "user_id": user["id"], "body": body["body"]})
        conn.execute("UPDATE maintenance_requests SET updated_at = datetime('now') WHERE id = ?", (mid,))
    return get_maintenance(mid, user)
