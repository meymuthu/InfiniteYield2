"""Marketing: listings (for sale to investors / for rent to renters), pushes, leads and inquiries."""
import secrets
from datetime import datetime

from fastapi import APIRouter, Body, Depends, HTTPException

from . import market_data
from .auth import current_user, investor_ids_for, require_role
from .finance import default_expenses, property_statement
from .db import get_conn, insert, row, rows, update
from .routes_core import _statement
from .util import need, one_of, pick

router = APIRouter(prefix="/api")
realtor = require_role("realtor")
investor = require_role("investor")

STATUSES = ["draft", "active", "pending", "closed", "withdrawn"]
LEAD_STATUSES = ["new", "contacted", "touring", "applied", "converted", "lost"]
LISTING_FIELDS = ["title", "description", "highlights", "asking_price", "rent", "deposit", "available_date", "unit_id"]
now = lambda: datetime.now().isoformat(timespec="seconds")

LISTING_SQL = """SELECT l.*, p.name AS property_name, p.address, p.city, p.state, p.zip, p.property_type, p.year_built,
                        p.sqft AS property_sqft, p.investor_id AS owner_investor_id, un.name AS unit_name, un.beds, un.baths,
                        un.sqft AS unit_sqft,
                        (SELECT COUNT(*) FROM listing_pushes WHERE listing_id = l.id) AS push_count,
                        (SELECT COUNT(*) FROM listing_pushes WHERE listing_id = l.id AND response = 'interested') AS interested_count,
                        (SELECT COUNT(*) FROM listing_inquiries WHERE listing_id = l.id) AS inquiry_count
                 FROM listings l JOIN properties p ON p.id = l.property_id LEFT JOIN units un ON un.id = l.unit_id"""


def _snapshot(conn, listing: dict) -> dict:
    """Numbers a buyer or renter needs, without exposing the current owner's private details."""
    p = row(conn, "SELECT * FROM properties WHERE id = ?", (listing["property_id"],))
    units = rows(conn, "SELECT id, name, beds, baths, sqft, market_rent FROM units WHERE property_id = ? ORDER BY name", (p["id"],))
    if listing["audience"] == "renter":
        return {"units": [u for u in units if u["id"] == listing["unit_id"]] or units[:1]}
    st = _statement(conn, p)
    active = {l["unit_id"]: l["rent"] for l in rows(conn, """SELECT l.unit_id, l.rent FROM leases l JOIN units u ON u.id = l.unit_id
                                                           WHERE u.property_id = ? AND l.status = 'active'""", (p["id"],))}
    price = listing["asking_price"] or p["current_value"] or 0

    # Pro forma: every unit leased at market rent, 5% vacancy, the property's recurring expenses
    # (or typical ones for the location when none are recorded yet).
    expenses = rows(conn, "SELECT * FROM expenses WHERE property_id = ? AND frequency != 'one_time'", (p["id"],))
    assumed = not expenses
    if assumed:
        m = market_data.lookup(p["city"], p["state"], price)
        expenses = [{"id": i, "category": e["name"], "description": None, **e}
                    for i, e in enumerate(default_expenses(m["property_tax_pct"], m["insurance_annual"])) if e["value"]]
    full = [{"unit_id": u["id"], "rent": u["market_rent"] or 0, "status": "active"} for u in units]
    pf = property_statement({**p, "current_value": price}, units, full, expenses)
    vacancy = pf["scheduled_rent"] * 0.05
    pf_noi_y = (pf["noi"] - vacancy) * 12

    inplace_noi_y = st["noi"] * 12
    use_inplace = st["scheduled_rent"] > 0
    noi_y = inplace_noi_y if use_inplace else pf_noi_y
    rent_y = (st["scheduled_rent"] if use_inplace else pf["scheduled_rent"]) * 12
    return {
        "units": [{**u, "current_rent": active.get(u["id"]), "occupied": u["id"] in active} for u in units],
        "scheduled_rent": st["scheduled_rent"], "market_rent": st["market_rent"], "occupancy_pct": st["occupancy_pct"],
        "operating_expenses": st["operating_expenses"], "noi_monthly": st["noi"], "noi_annual": round(noi_y, 2),
        "inplace_noi_annual": round(inplace_noi_y, 2) if use_inplace else None,
        "proforma_noi_annual": round(pf_noi_y, 2),
        "proforma_cap_rate": round(pf_noi_y / price * 100, 2) if price else None,
        "noi_basis": "in-place" if use_inplace else "pro forma",
        "cap_rate_at_ask": round(noi_y / price * 100, 2) if price else None,
        "grm_at_ask": round(price / rent_y, 2) if rent_y else None,
        "expenses_assumed": assumed,
        "expense_lines": [{"category": l["category"], "monthly": l["monthly"], "pct_of_rent": l["pct_of_rent"]}
                          for l in pf["lines"]] + [{"category": "Vacancy (5%)", "monthly": round(vacancy, 2), "pct_of_rent": 5.0}],
        "proforma_rent": pf["scheduled_rent"],
    }


def _get(conn, lid) -> dict:
    l = row(conn, LISTING_SQL + " WHERE l.id = ?", (lid,))
    if not l:
        raise HTTPException(404, "Listing not found")
    return l


# ---------------------------------------------------------------- realtor: listings
@router.get("/listings")
def list_listings(user=Depends(realtor)):
    with get_conn() as conn:
        return rows(conn, LISTING_SQL + """ ORDER BY CASE l.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 WHEN 'draft' THEN 2
                                            ELSE 3 END, l.updated_at DESC""")


@router.post("/listings")
def create_listing(body: dict = Body(...), user=Depends(realtor)):
    need(body, "property_id", "audience")
    one_of(body["audience"], ["investor", "renter"], "audience")
    status = one_of(body.get("status", "draft"), STATUSES, "status")
    with get_conn() as conn:
        p = row(conn, "SELECT * FROM properties WHERE id = ?", (body["property_id"],))
        if not p:
            raise HTTPException(404, "Property not found")
        unit = None
        if body["audience"] == "renter":
            uid = body.get("unit_id") or (row(conn, "SELECT id FROM units WHERE property_id = ? ORDER BY name", (p["id"],)) or {}).get("id")
            unit = row(conn, "SELECT * FROM units WHERE id = ? AND property_id = ?", (uid, p["id"]))
            if not unit:
                raise HTTPException(422, "Pick a unit to rent out")
        data = pick(body, LISTING_FIELDS)
        data.update({
            "property_id": p["id"], "audience": body["audience"], "status": status, "created_by": user["id"],
            "unit_id": unit["id"] if unit else None,
            "public_token": secrets.token_urlsafe(9),
        })
        if not data.get("title"):
            data["title"] = (f"{unit['beds']:g} bd {unit['baths']:g} ba for rent · {p['name']} {unit['name']}" if unit
                             else f"For sale: {p['name']}, {p['city']}")
        if unit and not data.get("rent"):
            data["rent"] = unit["market_rent"]
        if unit and not data.get("deposit"):
            data["deposit"] = data["rent"]
        if not unit and not data.get("asking_price"):
            data["asking_price"] = p["current_value"] or p["purchase_price"]
        if status in ("active", "pending"):
            data["published_at"] = now()
        lid = insert(conn, "listings", data)
    return get_listing(lid, user)


@router.get("/listings/{lid}")
def get_listing(lid: int, user=Depends(current_user)):
    with get_conn() as conn:
        l = _get(conn, lid)
        if user["role"] == "realtor":
            l["pushes"] = rows(conn, """SELECT pu.*, i.name AS investor_name, i.kind AS investor_kind, ld.name AS lead_name,
                                               ld.email AS lead_email, u.name AS responded_by_name
                                        FROM listing_pushes pu LEFT JOIN investors i ON i.id = pu.investor_id
                                        LEFT JOIN leads ld ON ld.id = pu.lead_id LEFT JOIN users u ON u.id = pu.responded_by
                                        WHERE pu.listing_id = ? ORDER BY pu.pushed_at DESC""", (lid,))
            l["inquiries"] = rows(conn, "SELECT * FROM listing_inquiries WHERE listing_id = ? ORDER BY created_at DESC", (lid,))
        elif user["role"] == "investor":
            mine = investor_ids_for(conn, user["id"]) or [-1]
            q = ",".join("?" * len(mine))
            pushes = rows(conn, f"SELECT * FROM listing_pushes WHERE listing_id = ? AND investor_id IN ({q})", (lid, *mine))
            if not pushes or l["status"] == "draft":
                raise HTTPException(404, "Listing not found")
            conn.execute(f"UPDATE listing_pushes SET viewed_at = COALESCE(viewed_at, ?) WHERE listing_id = ? AND investor_id IN ({q})",
                         (now(), lid, *mine))
            l["my_response"] = next((p for p in pushes if p["response"]), pushes[0])
            for k in ("public_token", "views", "push_count", "interested_count", "inquiry_count", "owner_investor_id"):
                l.pop(k, None)
        else:
            raise HTTPException(404, "Listing not found")
        l["snapshot"] = _snapshot(conn, l)
        return l


@router.patch("/listings/{lid}")
def edit_listing(lid: int, body: dict = Body(...), user=Depends(realtor)):
    data = pick(body, LISTING_FIELDS + ["status"])
    with get_conn() as conn:
        l = _get(conn, lid)
        if "status" in data:
            one_of(data["status"], STATUSES, "status")
            if data["status"] in ("active", "pending") and not l["published_at"]:
                data["published_at"] = now()
            if data["status"] == "closed":
                data["closed_at"] = now()
                # Selling to an investor reassigns the property to the buyer.
                if l["audience"] == "investor" and body.get("buyer_investor_id"):
                    conn.execute("UPDATE properties SET investor_id = ?, status = 'active' WHERE id = ?",
                                 (int(body["buyer_investor_id"]), l["property_id"]))
                # Renting to a lead marks the lead converted.
                if l["audience"] == "renter" and body.get("lead_id"):
                    conn.execute("UPDATE leads SET status = 'converted' WHERE id = ?", (int(body["lead_id"]),))
        data["updated_at"] = now()
        update(conn, "listings", lid, data)
    return get_listing(lid, user)


@router.delete("/listings/{lid}")
def delete_listing(lid: int, user=Depends(realtor)):
    with get_conn() as conn:
        conn.execute("DELETE FROM listings WHERE id = ?", (lid,))
    return {"ok": True}


@router.post("/listings/{lid}/push")
def push_listing(lid: int, body: dict = Body(...), user=Depends(realtor)):
    """Send a listing to investor entities (investor listings) or renter leads (rental listings).
    Re-sending to the same recipient refreshes the push and keeps their earlier response."""
    with get_conn() as conn:
        l = _get(conn, lid)
        if l["status"] == "draft" and body.get("publish"):
            update(conn, "listings", lid, {"status": "active", "published_at": now(), "updated_at": now()})
        elif l["status"] not in ("active", "pending"):
            raise HTTPException(409, "Set the listing to Active before pushing it")
        key, ids = ("investor_id", body.get("investor_ids") or []) if l["audience"] == "investor" else ("lead_id", body.get("lead_ids") or [])
        if not ids:
            raise HTTPException(422, "Pick at least one recipient")
        table = "investors" if key == "investor_id" else "leads"
        sent = resent = 0
        for rid in ids:
            if not row(conn, f"SELECT id FROM {table} WHERE id = ?", (rid,)):
                raise HTTPException(404, f"Recipient {rid} not found")
            existing = row(conn, f"SELECT id FROM listing_pushes WHERE listing_id = ? AND {key} = ?", (lid, rid))
            if existing:
                update(conn, "listing_pushes", existing["id"], {"pushed_at": now(), "message": body.get("message"),
                                                                 "channel": body.get("channel", "app"), "pushed_by": user["id"]})
                resent += 1
            else:
                insert(conn, "listing_pushes", {"listing_id": lid, key: rid, "message": body.get("message"),
                                                "channel": body.get("channel", "app" if key == "investor_id" else "email"),
                                                "pushed_by": user["id"], "pushed_at": now()})
                sent += 1
            if key == "lead_id":
                conn.execute("UPDATE leads SET status = 'contacted' WHERE id = ? AND status = 'new'", (rid,))
        update(conn, "listings", lid, {"updated_at": now()})
    return {"sent": sent, "resent": resent}


# ---------------------------------------------------------------- realtor: leads
LEAD_FIELDS = ["name", "email", "phone", "beds_wanted", "max_rent", "move_in", "source", "notes", "status"]


@router.get("/leads")
def list_leads(user=Depends(realtor)):
    with get_conn() as conn:
        return rows(conn, """SELECT ld.*, (SELECT COUNT(*) FROM listing_pushes WHERE lead_id = ld.id) AS pushes,
                                    (SELECT COUNT(*) FROM listing_inquiries WHERE lead_id = ld.id) AS inquiries
                             FROM leads ld ORDER BY CASE ld.status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 WHEN 'touring' THEN 2
                             WHEN 'applied' THEN 3 ELSE 4 END, ld.created_at DESC""")


@router.post("/leads")
def create_lead(body: dict = Body(...), user=Depends(realtor)):
    need(body, "name")
    if not body.get("email") and not body.get("phone"):
        raise HTTPException(422, "Add an email or phone so you can reach them")
    with get_conn() as conn:
        lid = insert(conn, "leads", pick(body, LEAD_FIELDS))
        return row(conn, "SELECT * FROM leads WHERE id = ?", (lid,))


@router.patch("/leads/{lead_id}")
def edit_lead(lead_id: int, body: dict = Body(...), user=Depends(realtor)):
    data = pick(body, LEAD_FIELDS)
    if "status" in data:
        one_of(data["status"], LEAD_STATUSES, "status")
    with get_conn() as conn:
        update(conn, "leads", lead_id, data)
        return row(conn, "SELECT * FROM leads WHERE id = ?", (lead_id,))


@router.delete("/leads/{lead_id}")
def delete_lead(lead_id: int, user=Depends(realtor)):
    with get_conn() as conn:
        conn.execute("DELETE FROM leads WHERE id = ?", (lead_id,))
    return {"ok": True}


# ---------------------------------------------------------------- investor: opportunities
@router.get("/opportunities")
def opportunities(user=Depends(investor)):
    with get_conn() as conn:
        mine = investor_ids_for(conn, user["id"]) or [-1]
        q = ",".join("?" * len(mine))
        out = rows(conn, f"""SELECT l.id, l.title, l.asking_price, l.status, l.published_at, l.updated_at, l.property_id,
                                    p.name AS property_name, p.city, p.state, p.property_type,
                                    MAX(pu.pushed_at) AS pushed_at, MIN(pu.viewed_at) AS viewed_at,
                                    MAX(pu.response) AS response, i.name AS investor_name
                             FROM listing_pushes pu JOIN listings l ON l.id = pu.listing_id JOIN properties p ON p.id = l.property_id
                             JOIN investors i ON i.id = pu.investor_id
                             WHERE pu.investor_id IN ({q}) AND l.status != 'draft'
                             GROUP BY l.id ORDER BY CASE l.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
                             pushed_at DESC""", mine)
        for o in out:
            snap = _snapshot(conn, {**o, "audience": "investor", "unit_id": None})
            o.update({k: snap[k] for k in ("scheduled_rent", "noi_annual", "cap_rate_at_ask", "occupancy_pct")})
            o["units"] = len(snap["units"])
        return out


@router.post("/opportunities/{lid}/respond")
def respond(lid: int, body: dict = Body(...), user=Depends(investor)):
    resp = one_of(body.get("response"), ["interested", "pass"], "response")
    with get_conn() as conn:
        mine = investor_ids_for(conn, user["id"]) or [-1]
        q = ",".join("?" * len(mine))
        cur = conn.execute(f"""UPDATE listing_pushes SET response = ?, response_note = ?, responded_by = ?, responded_at = ?,
                               viewed_at = COALESCE(viewed_at, ?) WHERE listing_id = ? AND investor_id IN ({q})""",
                           (resp, body.get("note"), user["id"], now(), now(), lid, *mine))
        if not cur.rowcount:
            raise HTTPException(404, "Listing not found")
    return get_listing(lid, user)


# ---------------------------------------------------------------- public rental page (no login)
def _public(conn, token):
    l = row(conn, LISTING_SQL + " WHERE l.public_token = ? AND l.audience = 'renter' AND l.status IN ('active','pending')", (token,))
    if not l:
        raise HTTPException(404, "This listing is no longer available")
    return l


@router.get("/public/listings/{token}")
def public_listing(token: str):
    with get_conn() as conn:
        l = _public(conn, token)
        conn.execute("UPDATE listings SET views = views + 1 WHERE id = ?", (l["id"],))
        return {k: l[k] for k in ("id", "title", "description", "highlights", "rent", "deposit", "available_date", "status",
                                  "property_name", "address", "city", "state", "zip", "property_type", "unit_name",
                                  "beds", "baths", "unit_sqft", "year_built")}


@router.post("/public/listings/{token}/inquire")
def public_inquire(token: str, body: dict = Body(...)):
    need(body, "name")
    if not body.get("email") and not body.get("phone"):
        raise HTTPException(422, "Leave an email or phone so we can reply")
    with get_conn() as conn:
        l = _public(conn, token)
        lead = row(conn, "SELECT * FROM leads WHERE lower(email) = lower(?)", (body.get("email") or "",)) if body.get("email") else None
        lead_id = lead["id"] if lead else insert(conn, "leads", {
            "name": body["name"], "email": body.get("email"), "phone": body.get("phone"), "source": "Listing page",
            "beds_wanted": l["beds"], "max_rent": l["rent"], "notes": f"Inquired about: {l['title']}"})
        insert(conn, "listing_inquiries", {"listing_id": l["id"], "lead_id": lead_id, "name": body["name"],
                                           "email": body.get("email"), "phone": body.get("phone"), "message": body.get("message")})
    return {"ok": True}
