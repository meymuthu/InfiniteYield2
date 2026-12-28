"""Auth, profile, users, investor entities (individual / LLC), dashboard, announcements."""
from datetime import date

from fastapi import APIRouter, Body, Depends, HTTPException

from .auth import (create_session, current_user, hash_password, investor_ids_for, public_user,
                   require_role, verify_password, visible_property_ids)
from .db import get_conn, insert, row, rows, update
from .finance import property_statement
from .util import need, one_of, pick, tax_id, tax_view

router = APIRouter(prefix="/api")
realtor = require_role("realtor")


# ---------------------------------------------------------------- auth
@router.post("/auth/login")
def login(body: dict = Body(...)):
    need(body, "email", "password")
    with get_conn() as conn:
        u = row(conn, "SELECT * FROM users WHERE lower(email) = lower(?)", (body["email"].strip(),))
        if not u or not verify_password(body["password"], u["password_hash"]):
            raise HTTPException(401, "Wrong email or password")
        token = create_session(conn, u["id"])
    return {"token": token, "user": public_user(u)}


@router.post("/auth/logout")
def logout(user=Depends(current_user)):
    with get_conn() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?", (user["token"],))
    return {"ok": True}


@router.get("/me")
def me(user=Depends(current_user)):
    with get_conn() as conn:
        user = dict(user)
        user["investors"] = rows(conn, """SELECT i.*, m.ownership_pct, m.title FROM investor_members m
                                          JOIN investors i ON i.id = m.investor_id WHERE m.user_id = ?""", (user["id"],))
        for inv in user["investors"]:
            tax_view(inv)
    user.pop("token", None)
    return user


@router.patch("/me")
def update_me(body: dict = Body(...), user=Depends(current_user)):
    data = pick(body, ["name", "phone", "display_mode"])
    if "display_mode" in data:
        one_of(data["display_mode"], ["usd", "pct"], "display_mode")
    if body.get("new_password"):
        with get_conn() as conn:
            u = row(conn, "SELECT password_hash FROM users WHERE id = ?", (user["id"],))
        if not verify_password(body.get("current_password", ""), u["password_hash"]):
            raise HTTPException(400, "Current password is wrong")
        data["password_hash"] = hash_password(body["new_password"])
    with get_conn() as conn:
        update(conn, "users", user["id"], data)
    return me(user)


# ---------------------------------------------------------------- users
def _create_user(conn, body: dict, role: str, creator_id: int) -> int:
    need(body, "name", "email")
    if row(conn, "SELECT id FROM users WHERE lower(email) = lower(?)", (body["email"].strip(),)):
        raise HTTPException(409, f"{body['email']} already has an account")
    return insert(conn, "users", {
        "name": body["name"].strip(), "email": body["email"].strip().lower(), "phone": body.get("phone"),
        "role": role, "password_hash": hash_password(body.get("password") or "changeme123"),
        "created_by": creator_id,
    })


@router.get("/users")
def list_users(role: str | None = None, user=Depends(realtor)):
    with get_conn() as conn:
        sql = "SELECT id, name, email, phone, role, created_at FROM users"
        if role:
            return rows(conn, sql + " WHERE role = ? ORDER BY name", (role,))
        return rows(conn, sql + " ORDER BY role, name")


@router.post("/users")
def create_user(body: dict = Body(...), user=Depends(realtor)):
    role = one_of(body.get("role", "renter"), ["realtor", "investor", "renter"], "role")
    with get_conn() as conn:
        uid = _create_user(conn, body, role, user["id"])
        return row(conn, "SELECT id, name, email, phone, role FROM users WHERE id = ?", (uid,))


@router.get("/renters")
def list_renters(user=Depends(require_role("realtor", "investor"))):
    with get_conn() as conn:
        ids = visible_property_ids(conn, user)
        sql = """SELECT u.id, u.name, u.email, u.phone, l.id AS lease_id, l.rent, l.start_date, l.end_date,
                        l.status AS lease_status, un.name AS unit_name, p.id AS property_id, p.name AS property_name,
                        (SELECT COALESCE(SUM(c.amount),0) - COALESCE((SELECT SUM(pay.amount) FROM payments pay
                            JOIN charges c2 ON c2.id = pay.charge_id WHERE c2.lease_id = l.id AND c2.status != 'void'),0)
                         FROM charges c WHERE c.lease_id = l.id AND c.status != 'void') AS balance
                 FROM users u
                 LEFT JOIN leases l ON l.renter_id = u.id
                 LEFT JOIN units un ON un.id = l.unit_id
                 LEFT JOIN properties p ON p.id = un.property_id
                 WHERE u.role = 'renter'"""
        out = rows(conn, sql + " ORDER BY u.name")
        if ids is not None:
            out = [r for r in out if r["property_id"] in ids]
        return out


# ---------------------------------------------------------------- investors
def _investor_detail(conn, inv: dict, reveal: bool = False) -> dict:
    """reveal=True keeps the full SSN (realtor viewing one investor); otherwise it is masked."""
    tax_view(inv, reveal)
    inv["members"] = rows(conn, """SELECT u.id, u.name, u.email, u.phone, m.ownership_pct, m.title
                                   FROM investor_members m JOIN users u ON u.id = m.user_id
                                   WHERE m.investor_id = ? ORDER BY m.ownership_pct DESC""", (inv["id"],))
    props = rows(conn, "SELECT * FROM properties WHERE investor_id = ?", (inv["id"],))
    total_cf = total_value = total_equity = 0.0
    for p in props:
        st = _statement(conn, p)
        p["statement"] = {k: st[k] for k in ("scheduled_rent", "cash_flow", "noi", "occupancy_pct", "units", "occupied")}
        total_cf += st["cash_flow"]
        total_value += p["current_value"] or p["purchase_price"] or 0
        total_equity += st["equity"]
    inv["properties"] = props
    inv["totals"] = {"properties": len(props), "monthly_cash_flow": round(total_cf, 2),
                     "portfolio_value": round(total_value, 2), "equity": round(total_equity, 2)}
    for m in inv["members"]:
        m["monthly_share"] = round(total_cf * m["ownership_pct"] / 100, 2)
    return inv


def _statement(conn, p):
    units = rows(conn, "SELECT * FROM units WHERE property_id = ?", (p["id"],))
    leases = rows(conn, """SELECT l.* FROM leases l JOIN units u ON u.id = l.unit_id WHERE u.property_id = ?""", (p["id"],))
    expenses = rows(conn, "SELECT * FROM expenses WHERE property_id = ?", (p["id"],))
    return property_statement(p, units, leases, expenses)


@router.get("/investors")
def list_investors(user=Depends(require_role("realtor", "investor"))):
    with get_conn() as conn:
        if user["role"] == "realtor":
            invs = rows(conn, "SELECT * FROM investors ORDER BY name")
        else:
            ids = investor_ids_for(conn, user["id"])
            invs = [row(conn, "SELECT * FROM investors WHERE id = ?", (i,)) for i in ids]
        return [_investor_detail(conn, i) for i in invs]


@router.get("/investors/{inv_id}")
def get_investor(inv_id: int, user=Depends(require_role("realtor", "investor"))):
    with get_conn() as conn:
        if user["role"] == "investor" and inv_id not in investor_ids_for(conn, user["id"]):
            raise HTTPException(404, "Investor not found")
        inv = row(conn, "SELECT * FROM investors WHERE id = ?", (inv_id,))
        if not inv:
            raise HTTPException(404, "Investor not found")
        return _investor_detail(conn, inv, reveal=user["role"] == "realtor")


@router.post("/investors")
def create_investor(body: dict = Body(...), user=Depends(realtor)):
    """Creates the entity and its member user accounts. An individual has one member at 100%."""
    need(body, "name", "kind")
    one_of(body["kind"], ["individual", "llc"], "kind")
    members = body.get("members") or []
    if not members:
        raise HTTPException(422, "Add at least one member")
    if body["kind"] == "individual" and len(members) != 1:
        raise HTTPException(422, "An individual investor has exactly one user")
    if body["kind"] == "individual":
        members[0]["ownership_pct"] = 100
    _check_pct(members)
    data = {**pick(body, ["name", "kind", "email", "phone", "notes"]), **_tax_fields(body, body["kind"])}
    with get_conn() as conn:
        inv_id = insert(conn, "investors", {**data, "created_by": user["id"]})
        for m in members:
            _add_member(conn, inv_id, m, user["id"])
        return _investor_detail(conn, row(conn, "SELECT * FROM investors WHERE id = ?", (inv_id,)), reveal=True)


def _tax_fields(body: dict, kind: str) -> dict:
    """Individuals carry an SSN, LLCs an EIN; the other one is cleared."""
    if kind == "individual":
        return {"ssn": tax_id(body.get("ssn"), "ssn"), "ein": None} if "ssn" in body else {"ein": None}
    return {"ein": tax_id(body.get("ein"), "ein"), "ssn": None} if "ein" in body else {"ssn": None}


def _check_pct(members):
    total = sum(float(m.get("ownership_pct") or 0) for m in members)
    if abs(total - 100) > 0.01:
        raise HTTPException(422, f"Ownership must add up to 100% (now {total:g}%)")


def _add_member(conn, inv_id, m, creator_id):
    if m.get("user_id"):
        uid = m["user_id"]
        u = row(conn, "SELECT role FROM users WHERE id = ?", (uid,))
        if not u or u["role"] != "investor":
            raise HTTPException(422, "Members must be investor users")
    else:
        uid = _create_user(conn, m, "investor", creator_id)
    conn.execute("INSERT OR REPLACE INTO investor_members (investor_id, user_id, ownership_pct, title) VALUES (?,?,?,?)",
                 (inv_id, uid, float(m.get("ownership_pct") or 0), m.get("title")))


@router.patch("/investors/{inv_id}")
def edit_investor(inv_id: int, body: dict = Body(...), user=Depends(realtor)):
    with get_conn() as conn:
        inv = row(conn, "SELECT kind FROM investors WHERE id = ?", (inv_id,))
        if not inv:
            raise HTTPException(404, "Investor not found")
        update(conn, "investors", inv_id, {**pick(body, ["name", "email", "phone", "notes"]), **_tax_fields(body, inv["kind"])})
        if "members" in body:  # full replacement of ownership split
            members = body["members"]
            _check_pct(members)
            conn.execute("DELETE FROM investor_members WHERE investor_id = ?", (inv_id,))
            for m in members:
                _add_member(conn, inv_id, m, user["id"])
        return _investor_detail(conn, row(conn, "SELECT * FROM investors WHERE id = ?", (inv_id,)), reveal=True)


@router.delete("/investors/{inv_id}")
def delete_investor(inv_id: int, user=Depends(realtor)):
    with get_conn() as conn:
        conn.execute("DELETE FROM investors WHERE id = ?", (inv_id,))
    return {"ok": True}


@router.get("/investor-users")
def investor_users(user=Depends(realtor)):
    with get_conn() as conn:
        return rows(conn, "SELECT id, name, email FROM users WHERE role = 'investor' ORDER BY name")


# ---------------------------------------------------------------- dashboard
@router.get("/dashboard")
def dashboard(user=Depends(current_user)):
    with get_conn() as conn:
        ids = visible_property_ids(conn, user)
        props = rows(conn, "SELECT * FROM properties WHERE status != 'sold'")
        if ids is not None:
            props = [p for p in props if p["id"] in ids]
        pids = [p["id"] for p in props] or [-1]
        q = ",".join("?" * len(pids))
        today = date.today().isoformat()

        maint = rows(conn, f"""SELECT status, priority, COUNT(*) n FROM maintenance_requests
                               WHERE property_id IN ({q}) GROUP BY status, priority""", pids)
        open_maint = sum(m["n"] for m in maint if m["status"] not in ("completed", "cancelled"))
        urgent = sum(m["n"] for m in maint if m["status"] not in ("completed", "cancelled")
                     and m["priority"] in ("high", "emergency"))

        charge_scope = f"""FROM charges c JOIN leases l ON l.id = c.lease_id JOIN units u ON u.id = l.unit_id
                           WHERE u.property_id IN ({q}) AND c.status != 'void'"""
        params = list(pids)
        if user["role"] == "renter":
            charge_scope += " AND l.renter_id = ?"
            params.append(user["id"])
        charges = rows(conn, f"""SELECT c.*, (SELECT COALESCE(SUM(amount),0) FROM payments WHERE charge_id = c.id) AS paid
                                 {charge_scope}""", params)
        outstanding = sum(c["amount"] - c["paid"] for c in charges if c["status"] in ("due", "partial"))
        overdue = sum(c["amount"] - c["paid"] for c in charges if c["status"] in ("due", "partial") and c["due_date"] < today)
        month = today[:7]
        billed_month = sum(c["amount"] for c in charges if c["due_date"].startswith(month))
        collected_month = sum(c["paid"] for c in charges if c["due_date"].startswith(month))

        out = {"role": user["role"], "outstanding": round(outstanding, 2), "overdue": round(overdue, 2),
               "billed_this_month": round(billed_month, 2), "collected_this_month": round(collected_month, 2),
               "open_maintenance": open_maint, "urgent_maintenance": urgent}

        if user["role"] in ("realtor", "investor"):
            stmts = [(p, _statement(conn, p)) for p in props]
            out.update({
                "properties": len(props),
                "units": sum(s["units"] for _, s in stmts),
                "occupied": sum(s["occupied"] for _, s in stmts),
                "scheduled_rent": round(sum(s["scheduled_rent"] for _, s in stmts), 2),
                "operating_expenses": round(sum(s["operating_expenses"] for _, s in stmts), 2),
                "noi": round(sum(s["noi"] for _, s in stmts), 2),
                "cash_flow": round(sum(s["cash_flow"] for _, s in stmts), 2),
                "portfolio_value": round(sum((p["current_value"] or p["purchase_price"] or 0) for p, _ in stmts), 2),
                "equity": round(sum(s["equity"] for _, s in stmts), 2),
                "by_property": [{"id": p["id"], "name": p["name"], "cash_flow": s["cash_flow"],
                                 "scheduled_rent": s["scheduled_rent"], "occupancy_pct": s["occupancy_pct"]}
                                for p, s in stmts],
            })
            out["expiring_leases"] = rows(conn, f"""SELECT l.id, l.end_date, l.rent, r.name AS renter, un.name AS unit,
                                                    p.name AS property FROM leases l JOIN units un ON un.id = l.unit_id
                                                    JOIN properties p ON p.id = un.property_id JOIN users r ON r.id = l.renter_id
                                                    WHERE l.status = 'active' AND un.property_id IN ({q})
                                                    AND l.end_date <= date('now', '+90 day') ORDER BY l.end_date""", pids)
            # monthly collections, last 6 months
            hist = []
            y, m = int(month[:4]), int(month[5:])
            for _ in range(6):
                key = f"{y:04d}-{m:02d}"
                hist.append({"month": key,
                             "billed": round(sum(c["amount"] for c in charges if c["due_date"].startswith(key)), 2),
                             "collected": round(sum(c["paid"] for c in charges if c["due_date"].startswith(key)), 2)})
                m -= 1
                if m == 0:
                    y, m = y - 1, 12
            out["collections"] = list(reversed(hist))
        if user["role"] == "investor":
            out["entities"] = []
            for inv_id in investor_ids_for(conn, user["id"]):
                inv = _investor_detail(conn, row(conn, "SELECT * FROM investors WHERE id = ?", (inv_id,)))
                mine = next((m for m in inv["members"] if m["id"] == user["id"]), None)
                out["entities"].append({"id": inv["id"], "name": inv["name"], "kind": inv["kind"],
                                        "ownership_pct": mine["ownership_pct"] if mine else 0,
                                        "monthly_cash_flow": inv["totals"]["monthly_cash_flow"],
                                        "my_share": mine["monthly_share"] if mine else 0,
                                        "members": len(inv["members"])})
        if user["role"] == "renter":
            out["lease"] = row(conn, """SELECT l.*, un.name AS unit_name, p.name AS property_name, p.address, p.city, p.state
                                       FROM leases l JOIN units un ON un.id = l.unit_id JOIN properties p ON p.id = un.property_id
                                       WHERE l.renter_id = ? AND l.status = 'active' ORDER BY l.start_date DESC""", (user["id"],))
            nxt = [c for c in charges if c["status"] in ("due", "partial")]
            nxt.sort(key=lambda c: c["due_date"])
            out["next_charge"] = nxt[0] if nxt else None
        out["announcements"] = _announcements(conn, user, ids)[:5]
        return out


# ---------------------------------------------------------------- announcements
def _announcements(conn, user, ids):
    items = rows(conn, """SELECT a.*, u.name AS author, p.name AS property_name FROM announcements a
                          JOIN users u ON u.id = a.author_id LEFT JOIN properties p ON p.id = a.property_id
                          ORDER BY a.created_at DESC, a.id DESC""")
    if ids is not None:
        items = [a for a in items if a["property_id"] is None or a["property_id"] in ids]
    return items


@router.get("/announcements")
def list_announcements(user=Depends(current_user)):
    with get_conn() as conn:
        return _announcements(conn, user, visible_property_ids(conn, user))


@router.post("/announcements")
def create_announcement(body: dict = Body(...), user=Depends(realtor)):
    need(body, "title", "body")
    with get_conn() as conn:
        insert(conn, "announcements", {"title": body["title"], "body": body["body"],
                                       "property_id": body.get("property_id") or None, "author_id": user["id"]})
    return {"ok": True}
