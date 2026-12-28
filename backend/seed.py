"""Demo data so every persona has something to look at. All demo passwords: demo123"""
import json
from datetime import date, timedelta

from .auth import hash_password
from .db import get_conn, insert
from .finance import analyze, default_expenses, monthly_payment

PW = "demo123"


def _month_start(d: date, back: int) -> date:
    y, m = d.year, d.month - back
    while m <= 0:
        y, m = y - 1, m + 12
    return date(y, m, 1)


def seed():
    today = date.today()
    with get_conn() as conn:
        def user(name, email, role, phone=None, by=None):
            return insert(conn, "users", {"name": name, "email": email, "role": role, "phone": phone,
                                          "password_hash": hash_password(PW), "created_by": by})

        realtor = user("Riley Morgan", "realtor@demo.com", "realtor", "(312) 555-0100")
        ian = user("Ian Patel", "ian@demo.com", "investor", "(312) 555-0111", realtor)
        maya = user("Maya Chen", "maya@demo.com", "investor", "(312) 555-0122", realtor)
        sam = user("Sam Okafor", "sam@demo.com", "investor", "(312) 555-0133", realtor)
        renters = {n: user(n, e, "renter", p, realtor) for n, e, p in [
            ("Rita Gomez", "rita@demo.com", "(216) 555-0141"), ("Tom Becker", "tom@demo.com", "(216) 555-0152"),
            ("Ana Silva", "ana@demo.com", "(317) 555-0163"), ("Leo Park", "leo@demo.com", "(614) 555-0174"),
            ("Nia Brooks", "nia@demo.com", "(614) 555-0185"), ("Omar Haddad", "omar@demo.com", "(614) 555-0196"),
            ("Jade Wu", "jade@demo.com", "(901) 555-0107")]}

        ind = insert(conn, "investors", {"name": "Ian Patel", "kind": "individual", "email": "ian@demo.com",
                                         "created_by": realtor})
        conn.execute("INSERT INTO investor_members VALUES (?,?,?,?)", (ind, ian, 100, "Owner"))
        llc = insert(conn, "investors", {"name": "Lakeview Holdings LLC", "kind": "llc", "ein": "88-1234567",
                                         "email": "ops@lakeview.example", "created_by": realtor,
                                         "notes": "Two-member LLC focused on Ohio small multifamily."})
        conn.execute("INSERT INTO investor_members VALUES (?,?,?,?)", (llc, maya, 60, "Managing member"))
        conn.execute("INSERT INTO investor_members VALUES (?,?,?,?)", (llc, sam, 40, "Member"))

        def prop(name, addr, city, st, zip_, price, value, units, investor=None, status="active", ptype="single_family",
                 year=1995, sqft=1400, bought_years_ago=3, rate=6.5):
            loan = price * 0.75
            pmt = monthly_payment(loan, rate, 30)
            from .finance import loan_balance
            bal = loan_balance(loan, rate, 30, bought_years_ago * 12)
            pid = insert(conn, "properties", {
                "name": name, "address": addr, "city": city, "state": st, "zip": zip_, "property_type": ptype,
                "year_built": year, "sqft": sqft, "purchase_price": price,
                "purchase_date": (today - timedelta(days=365 * bought_years_ago)).isoformat(),
                "current_value": value, "loan_balance": round(bal) if status == "active" else 0,
                "mortgage_payment": round(pmt, 2) if status == "active" else 0,
                "status": status, "investor_id": investor, "realtor_id": realtor})
            ids = [insert(conn, "units", {"property_id": pid, "name": n, "beds": b, "baths": ba, "sqft": s,
                                          "market_rent": r}) for n, b, ba, s, r in units]
            return pid, ids

        maple, maple_u = prop("Maple Duplex", "1418 Maple Ave", "Cleveland", "OH", "44107", 210000, 245000,
                              [("Unit A", 2, 1, 900, 1250), ("Unit B", 2, 1, 900, 1225)], llc, ptype="duplex",
                              year=1928, sqft=1800)
        oak, oak_u = prop("Oak Street House", "7720 Oak St", "Indianapolis", "IN", "46220", 255000, 290000,
                          [("Main", 3, 2, 1550, 1795)], ind, year=2004, sqft=1550, bought_years_ago=2)
        river, river_u = prop("Riverside Fourplex", "55 Riverside Dr", "Columbus", "OH", "43215", 440000, 495000,
                              [("101", 2, 1, 850, 1550), ("102", 2, 1, 850, 1550), ("201", 2, 1, 850, 1600),
                               ("202", 2, 1.5, 900, 1625)], llc, ptype="multi_family", year=1972, sqft=3450,
                              bought_years_ago=4, rate=4.25)
        pine, pine_u = prop("Pine Avenue Ranch", "302 Pine Ave", "Memphis", "TN", "38117", 189000, 205000,
                            [("Main", 3, 2, 1300, 1550)], None, year=1985, sqft=1300, bought_years_ago=1, rate=7.1)
        prop("Elm Court (prospect)", "9 Elm Ct", "Kansas City", "MO", "64114", 245000, 260000,
             [("Main", 3, 2, 1480, 1700)], None, status="prospect", year=1999, sqft=1480)

        # Expenses: a mix of $ and % entries, as users would enter them.
        def exp(pid, cat, vt, v, freq="monthly", basis="rent", desc=None, when=None, vendor=None):
            insert(conn, "expenses", {"property_id": pid, "category": cat, "value_type": vt, "value": v,
                                      "frequency": freq, "pct_basis": basis, "description": desc,
                                      "expense_date": when, "vendor": vendor, "created_by": realtor})
        for pid, tax, ins in [(maple, 1.6, 1900), (oak, 0.85, 1450), (river, 1.3, 3600), (pine, 0.6, 1800)]:
            exp(pid, "Property tax", "pct", tax, "annual", "value")
            exp(pid, "Insurance", "usd", ins, "annual")
            exp(pid, "Property management", "pct", 8)
            exp(pid, "Repairs & maintenance", "pct", 5)
            exp(pid, "Capital expenditures", "pct", 5)
        exp(maple, "Water & sewer", "usd", 120)
        exp(river, "Water & sewer", "usd", 260)
        exp(river, "Trash", "usd", 85)
        exp(river, "Lawn & snow", "usd", 150)
        exp(oak, "HOA", "usd", 45)
        exp(maple, "Repairs & maintenance", "usd", 640, "one_time", desc="Replaced water heater (Unit B)",
            when=(today - timedelta(days=40)).isoformat(), vendor="Lakeshore Plumbing")
        exp(river, "Capital expenditures", "usd", 3800, "one_time", desc="Parking lot seal & stripe",
            when=(today - timedelta(days=75)).isoformat(), vendor="Buckeye Paving")

        # Leases
        def lease(unit, renter, rent, start_months_ago, months=12, late=("usd", 75), deposit=None):
            start = _month_start(today, start_months_ago)
            end = date(start.year + (start.month - 1 + months) // 12, (start.month - 1 + months) % 12 + 1, 1) - timedelta(days=1)
            return insert(conn, "leases", {"unit_id": unit, "renter_id": renter, "start_date": start.isoformat(),
                                           "end_date": end.isoformat(), "rent": rent, "deposit": deposit or rent,
                                           "due_day": 1, "late_fee_type": late[0], "late_fee_value": late[1],
                                           "grace_days": 5})
        L = [
            lease(maple_u[0], renters["Rita Gomez"], 1250, 10),
            lease(maple_u[1], renters["Tom Becker"], 1200, 3, late=("pct", 5)),
            lease(oak_u[0], renters["Ana Silva"], 1795, 11),
            lease(river_u[0], renters["Leo Park"], 1550, 6),
            lease(river_u[1], renters["Nia Brooks"], 1575, 8, late=("pct", 5)),
            lease(river_u[2], renters["Omar Haddad"], 1600, 2),
            lease(pine_u[0], renters["Jade Wu"], 1550, 5),
        ]
        # river 202 stays vacant.

        # Rent bills for the last 3 months + this month. Most paid, a couple outstanding.
        late_payers = {L[1]: 0, L[5]: 1}  # lease -> months back still unpaid
        for back in range(3, -1, -1):
            m = _month_start(today, back)
            for lid in L:
                ls = conn.execute("SELECT rent, start_date FROM leases WHERE id = ?", (lid,)).fetchone()
                if ls["start_date"] > m.isoformat():
                    continue
                cid = insert(conn, "charges", {"lease_id": lid, "kind": "rent", "amount": ls["rent"],
                                               "due_date": m.isoformat(), "description": f"Rent {m.strftime('%B %Y')}"})
                unpaid = back == 0 or late_payers.get(lid) == back
                if not unpaid:
                    insert(conn, "payments", {"charge_id": cid, "amount": ls["rent"], "method": "ach",
                                              "paid_at": (m + timedelta(days=2)).isoformat() + " 09:12:00",
                                              "reference": f"ACH-{cid:05d}"})
                    conn.execute("UPDATE charges SET status = 'paid' WHERE id = ?", (cid,))
            if back == 0:
                # current month: early payers already paid
                for lid in (L[2], L[3], L[6]):
                    c = conn.execute("SELECT id, amount FROM charges WHERE lease_id = ? AND due_date = ?",
                                     (lid, m.isoformat())).fetchone()
                    if c and today.day > 1:
                        insert(conn, "payments", {"charge_id": c["id"], "amount": c["amount"], "method": "ach",
                                                  "reference": f"ACH-{c['id']:05d}"})
                        conn.execute("UPDATE charges SET status = 'paid' WHERE id = ?", (c["id"],))
        insert(conn, "charges", {"lease_id": L[3], "kind": "utility", "amount": 64.20,
                                 "due_date": (today + timedelta(days=10)).isoformat(),
                                 "description": "Water & sewer share"})

        # Maintenance
        def maint(pid, unit, by, title, desc, cat, pri, status, days_ago, vendor=None, est=None, cost=None, comments=()):
            created = (today - timedelta(days=days_ago)).isoformat() + " 10:00:00"
            mid = insert(conn, "maintenance_requests", {
                "property_id": pid, "unit_id": unit, "requested_by": by, "title": title, "description": desc,
                "category": cat, "priority": pri, "status": status, "vendor": vendor, "estimated_cost": est,
                "actual_cost": cost, "created_at": created, "updated_at": created,
                "scheduled_for": (today + timedelta(days=2)).isoformat() if status == "scheduled" else None,
                "completed_at": created if status == "completed" else None})
            for who, text in comments:
                insert(conn, "maintenance_comments", {"request_id": mid, "user_id": who, "body": text,
                                                      "created_at": created})
            return mid
        maint(maple, maple_u[0], renters["Rita Gomez"], "Kitchen sink draining slowly",
              "Water backs up after running the dishwasher.", "plumbing", "normal", "scheduled", 3,
              "Lakeshore Plumbing", 180, comments=[(realtor, "Plumber booked; they'll call 30 minutes ahead.")])
        maint(river, river_u[1], renters["Nia Brooks"], "No heat in bedroom",
              "Radiator in the back bedroom stays cold.", "hvac", "high", "in_progress", 1, "Arch City HVAC", 350,
              comments=[(renters["Nia Brooks"], "It's about 58°F in there at night."),
                        (realtor, "Tech is on site tomorrow morning. Space heater dropped off today.")])
        maint(oak, oak_u[0], renters["Ana Silva"], "Garage door opener broken",
              "Remote and wall button both stopped working.", "appliance", "low", "open", 0)
        maint(pine, pine_u[0], renters["Jade Wu"], "Smoke detector chirping", "Hallway detector.", "safety",
              "normal", "completed", 20, "In-house", None, 0)
        maint(maple, maple_u[1], renters["Tom Becker"], "Water heater leaking", "Puddle under the tank.",
              "plumbing", "emergency", "completed", 40, "Lakeshore Plumbing", 600, 640,
              comments=[(realtor, "Tank replaced. Logged as a one-time expense.")])
        maint(river, None, maya, "Seal and stripe parking lot", "Owner-requested capex for spring.", "exterior",
              "low", "open", 6, est=3800)

        # Saved analysis, shared with the LLC
        inputs = {"address": "9 Elm Ct", "city": "Kansas City", "state": "MO", "beds": 3, "baths": 2, "sqft": 1480,
                  "purchase_price": 245000, "after_repair_value": 260000, "rehab_cost": 6000,
                  "closing_costs_type": "pct", "closing_costs": 3, "financed": True, "down_payment_pct": 25,
                  "interest_rate": 7.0, "loan_term_years": 30, "monthly_rent": 2150, "other_income": 0,
                  "vacancy_type": "pct", "vacancy": 5, "expenses": default_expenses(0.88, 2700),
                  "appreciation_pct": 4.5, "rent_growth_pct": 3.5, "expense_growth_pct": 3, "hold_years": 10,
                  "selling_costs_pct": 7}
        r = analyze(inputs)
        insert(conn, "analyses", {"user_id": realtor, "name": "Elm Court – Kansas City", "location": "9 Elm Ct, Kansas City, MO",
                                  "inputs": json.dumps(inputs), "shared_investor_id": llc,
                                  "summary": json.dumps({"grade": r["grade"], "cash_flow": r["monthly"]["cash_flow"],
                                                         "cap_rate": r["metrics"]["cap_rate"],
                                                         "cash_on_cash": r["metrics"]["cash_on_cash"],
                                                         "arr": r["metrics"]["arr"], "irr": r["metrics"]["irr"],
                                                         "price": 245000, "rent": 2150})})

        insert(conn, "announcements", {"author_id": realtor, "property_id": river, "title": "Parking lot work in spring",
                                       "body": "We'll reseal and restripe the lot. You'll get a week's notice to move cars."})
        insert(conn, "announcements", {"author_id": realtor, "title": "Pay rent online",
                                       "body": "Rent is due on the 1st. Pay from the Bills page by bank transfer or card; "
                                               "a 5-day grace period applies before late fees."})


def seed_marketing():
    """Demo listings, leads and pushes. Runs once, only on a demo database without listings."""
    from datetime import datetime
    import secrets
    with get_conn() as conn:
        if conn.execute("SELECT COUNT(*) FROM listings").fetchone()[0]:
            return
        r = conn.execute("SELECT id FROM users WHERE email = 'realtor@demo.com'").fetchone()
        elm = conn.execute("SELECT * FROM properties WHERE name LIKE 'Elm Court%'").fetchone()
        river = conn.execute("SELECT * FROM properties WHERE name = 'Riverside Fourplex'").fetchone()
        if not (r and elm and river):
            return
        realtor = r["id"]
        llc = conn.execute("SELECT id FROM investors WHERE kind = 'llc' ORDER BY id").fetchone()
        ind = conn.execute("SELECT id FROM investors WHERE kind = 'individual' ORDER BY id").fetchone()
        vacant = conn.execute("""SELECT un.* FROM units un WHERE un.property_id = ? AND un.id NOT IN
                                 (SELECT unit_id FROM leases WHERE status = 'active') ORDER BY un.name""", (river["id"],)).fetchone()
        stamp = datetime.now().isoformat(timespec="seconds")
        today = date.today()

        sale = insert(conn, "listings", {
            "property_id": elm["id"], "audience": "investor", "status": "active", "created_by": realtor,
            "title": "Turnkey 3/2 single-family in Kansas City",
            "description": "1999 ranch on a quiet cul-de-sac in south Kansas City. Updated roof (2021) and HVAC (2019). "
                           "Comparable homes rent for $1,700–1,850. Seller will close in 30 days.",
            "highlights": "Newer roof & HVAC\nTenant-ready, no deferred maintenance\nStrong school district",
            "asking_price": 245000, "public_token": secrets.token_urlsafe(9), "published_at": stamp})
        for inv in (llc, ind):
            if inv:
                insert(conn, "listing_pushes", {"listing_id": sale, "investor_id": inv["id"], "channel": "app", "pushed_by": realtor,
                                                "message": "Fits your buy box; numbers are in the analysis I shared."})
        conn.execute("UPDATE listing_pushes SET viewed_at = ? WHERE listing_id = ? AND investor_id = ?", (stamp, sale, llc["id"]))

        leads = [insert(conn, "leads", d) for d in [
            {"name": "Priya Raman", "email": "priya.r@example.com", "phone": "(614) 555-0201", "beds_wanted": 2, "max_rent": 1700,
             "move_in": (today + timedelta(days=30)).isoformat(), "source": "Zillow", "status": "new"},
            {"name": "Marcus Lee", "email": "marcus.lee@example.com", "phone": "(614) 555-0212", "beds_wanted": 2, "max_rent": 1650,
             "move_in": (today + timedelta(days=45)).isoformat(), "source": "Referral", "status": "touring",
             "notes": "Works at OSU medical center. Has a small dog."},
            {"name": "Elena Torres", "email": "elena.t@example.com", "beds_wanted": 3, "max_rent": 2000, "source": "Yard sign", "status": "new"},
        ]]
        if vacant:
            rent = insert(conn, "listings", {
                "property_id": river["id"], "unit_id": vacant["id"], "audience": "renter", "status": "active", "created_by": realtor,
                "title": f"Bright 2 bd / {vacant['baths']:g} ba near downtown Columbus",
                "description": "Top-floor unit with new vinyl plank floors, in-unit laundry hookups and off-street parking. "
                               "Water, sewer and trash included. Cats and small dogs welcome.",
                "highlights": "Water, sewer & trash included\nOff-street parking\nPet friendly",
                "rent": vacant["market_rent"], "deposit": vacant["market_rent"],
                "available_date": (today + timedelta(days=14)).isoformat(), "public_token": secrets.token_urlsafe(9),
                "published_at": stamp, "views": 37})
            for lid in leads[:2]:
                insert(conn, "listing_pushes", {"listing_id": rent, "lead_id": lid, "channel": "email", "pushed_by": realtor})
            conn.execute("UPDATE leads SET status = 'contacted' WHERE id = ?", (leads[0],))
            insert(conn, "listing_inquiries", {"listing_id": rent, "lead_id": leads[1], "name": "Marcus Lee",
                                               "email": "marcus.lee@example.com", "phone": "(614) 555-0212",
                                               "message": "Is Saturday morning open for a showing? I have a 15 lb dog."})
        insert(conn, "listings", {"property_id": river["id"], "audience": "investor", "status": "draft", "created_by": realtor,
                                  "title": "Stabilized fourplex in Columbus (pocket listing)", "asking_price": 525000,
                                  "description": "Owner is weighing a sale. Share only with qualified buyers.",
                                  "public_token": secrets.token_urlsafe(9)})


def seed_extras():
    """Demo SSN, community, utilities and an investor bill. Runs once on a demo database without communities."""
    import secrets
    with get_conn() as conn:
        if conn.execute("SELECT COUNT(*) FROM communities").fetchone()[0]:
            return
        r = conn.execute("SELECT id FROM users WHERE email = 'realtor@demo.com'").fetchone()
        maple = conn.execute("SELECT * FROM properties WHERE name = 'Maple Duplex'").fetchone()
        river = conn.execute("SELECT * FROM properties WHERE name = 'Riverside Fourplex'").fetchone()
        if not (r and maple and river):
            return
        realtor = r["id"]
        today = date.today()
        conn.execute("UPDATE investors SET ssn = '123-45-6789' WHERE kind = 'individual' AND name = 'Ian Patel' AND ssn IS NULL")

        cid = insert(conn, "communities", {
            "name": "Ohio Small Multifamily", "city": "Columbus", "state": "OH", "created_by": realtor,
            "description": "Lakeview Holdings' Ohio duplex and fourplex holdings, managed as one group.",
            "amenities": "Off-street parking\nOn-site laundry (Riverside)"})
        conn.execute("UPDATE properties SET community_id = ? WHERE id IN (?, ?)", (cid, maple["id"], river["id"]))
        insert(conn, "communities", {
            "name": "Brookside Commons HOA", "city": "Indianapolis", "state": "IN", "created_by": realtor,
            "description": "Townhome and single-family HOA in north Indianapolis.", "hoa_name": "Brookside Commons HOA",
            "hoa_contact": "Dana Whitfield (manager)", "hoa_phone": "(317) 555-0300", "hoa_email": "board@brookside.example",
            "hoa_fee": 45, "hoa_fee_frequency": "monthly", "amenities": "Pool\nWalking trails\nPlayground",
            "rules": "No short-term rentals under 30 days. Trash cans out of sight except pickup day."})

        units = {u["name"]: u["id"] for u in conn.execute("SELECT * FROM units WHERE property_id = ?", (maple["id"],))}
        for d in [
            {"property_id": maple["id"], "utility_type": "water", "provider": "Cleveland Water", "account_number": "CW-448812",
             "responsibility": "owner", "avg_monthly": 85, "phone": "(216) 664-3130"},
            {"property_id": maple["id"], "utility_type": "trash", "provider": "City of Cleveland Waste", "responsibility": "owner",
             "avg_monthly": 0, "notes": "Included in water/sewer bill"},
            {"property_id": maple["id"], "unit_id": units.get("Unit A"), "utility_type": "electric", "provider": "FirstEnergy",
             "responsibility": "renter", "avg_monthly": 95},
            {"property_id": maple["id"], "unit_id": units.get("Unit B"), "utility_type": "electric", "provider": "FirstEnergy",
             "responsibility": "renter", "avg_monthly": 90},
            {"property_id": maple["id"], "utility_type": "gas", "provider": "Dominion Energy Ohio", "account_number": "DEO-10293",
             "responsibility": "split", "avg_monthly": 120, "notes": "Shared boiler; owner pays, bills tenants 50% each in winter"},
            {"property_id": river["id"], "utility_type": "water", "provider": "City of Columbus Utilities", "account_number": "COL-77120",
             "responsibility": "owner", "avg_monthly": 210},
            {"property_id": river["id"], "utility_type": "electric", "provider": "AEP Ohio", "responsibility": "renter",
             "notes": "Each unit separately metered"},
            {"property_id": river["id"], "utility_type": "internet", "provider": "Spectrum", "responsibility": "renter"},
        ]:
            insert(conn, "utilities", d)

        if maple["investor_id"]:
            insert(conn, "investor_charges", {
                "investor_id": maple["investor_id"], "property_id": maple["id"], "kind": "repair",
                "description": "Water heater replacement, Unit B", "amount": 1450, "due_date": (today + timedelta(days=10)).isoformat(),
                "pay_token": secrets.token_urlsafe(12), "created_by": realtor})
            insert(conn, "investor_charges", {
                "investor_id": maple["investor_id"], "kind": "reserve", "description": "Q1 capital reserve top-up",
                "amount": 2500, "due_date": (today - timedelta(days=5)).isoformat(),
                "pay_token": secrets.token_urlsafe(12), "created_by": realtor})
