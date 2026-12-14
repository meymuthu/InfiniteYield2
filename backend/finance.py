"""Rental-property math: deal analysis and per-property operating statements.

Every rent/expense line can be entered as dollars ('usd') or as a percent ('pct')
of a basis: 'rent' (gross scheduled rent) or 'value' (property value / price).
Results always carry both the dollar amount and its percent of gross rent so
any user can view either way.
"""
from __future__ import annotations

FREQ_PER_MONTH = {"monthly": 1.0, "annual": 1 / 12, "one_time": 0.0}


def monthly_payment(principal: float, annual_rate_pct: float, years: int) -> float:
    if principal <= 0 or years <= 0:
        return 0.0
    r = annual_rate_pct / 100 / 12
    n = years * 12
    if r == 0:
        return principal / n
    return principal * r / (1 - (1 + r) ** -n)


def loan_balance(principal: float, annual_rate_pct: float, years: int, months_paid: int) -> float:
    if principal <= 0:
        return 0.0
    r = annual_rate_pct / 100 / 12
    pmt = monthly_payment(principal, annual_rate_pct, years)
    if r == 0:
        return max(0.0, principal - pmt * months_paid)
    bal = principal * (1 + r) ** months_paid - pmt * ((1 + r) ** months_paid - 1) / r
    return max(0.0, bal)


def irr(cashflows: list[float]) -> float | None:
    """Annual IRR by bisection; None if it can't be bracketed."""
    def npv(rate):
        return sum(cf / (1 + rate) ** i for i, cf in enumerate(cashflows))
    lo, hi = -0.99, 10.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        f_mid = npv(mid)
        if abs(f_mid) < 1e-7:
            break
        if f_lo * f_mid < 0:
            hi, f_hi = mid, f_mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2


def line_monthly(item: dict, gross_rent_m: float, value: float) -> float:
    """Monthly dollar amount of one $/% line item."""
    v = float(item.get("value") or 0)
    per_month = FREQ_PER_MONTH.get(item.get("frequency", "monthly"), 1.0)
    if item.get("value_type") == "pct":
        if item.get("pct_basis", "rent") == "value":
            return value * v / 100 / 12  # % of value is always an annual rate
        return gross_rent_m * v / 100  # % of rent tracks rent whatever the frequency
    return v * per_month


def default_expenses(tax_pct: float = 1.2, insurance_annual: float = 1500) -> list[dict]:
    return [
        {"name": "Property tax", "value_type": "pct", "value": tax_pct, "pct_basis": "value", "frequency": "annual"},
        {"name": "Insurance", "value_type": "usd", "value": insurance_annual, "pct_basis": "rent", "frequency": "annual"},
        {"name": "Property management", "value_type": "pct", "value": 8, "pct_basis": "rent", "frequency": "monthly"},
        {"name": "Repairs & maintenance", "value_type": "pct", "value": 5, "pct_basis": "rent", "frequency": "monthly"},
        {"name": "Capital expenditures", "value_type": "pct", "value": 5, "pct_basis": "rent", "frequency": "monthly"},
        {"name": "HOA", "value_type": "usd", "value": 0, "pct_basis": "rent", "frequency": "monthly"},
        {"name": "Utilities (owner paid)", "value_type": "usd", "value": 0, "pct_basis": "rent", "frequency": "monthly"},
    ]


def analyze(inp: dict) -> dict:
    price = float(inp.get("purchase_price") or 0)
    arv = float(inp.get("after_repair_value") or 0) or price
    rehab = float(inp.get("rehab_cost") or 0)
    cc_type = inp.get("closing_costs_type", "pct")
    cc_val = float(inp.get("closing_costs") or 0)
    closing = price * cc_val / 100 if cc_type == "pct" else cc_val

    financed = bool(inp.get("financed", True))
    dp_pct = float(inp.get("down_payment_pct") or 0) if financed else 100.0
    rate = float(inp.get("interest_rate") or 0)
    term = int(inp.get("loan_term_years") or 30)
    loan = price * (1 - dp_pct / 100) if financed else 0.0
    down = price - loan
    cash_invested = down + closing + rehab
    pi = monthly_payment(loan, rate, term)

    rent = float(inp.get("monthly_rent") or 0)
    other = float(inp.get("other_income") or 0)
    vac_type = inp.get("vacancy_type", "pct")
    vac_val = float(inp.get("vacancy") or 0)
    vacancy = rent * vac_val / 100 if vac_type == "pct" else vac_val
    gross = rent + other
    egi = gross - vacancy

    expenses = inp.get("expenses") or []
    lines = []
    for e in expenses:
        amt = line_monthly(e, rent, arv)
        lines.append({**e, "monthly": round(amt, 2), "annual": round(amt * 12, 2),
                      "pct_of_rent": round(amt / rent * 100, 2) if rent else 0})
    opex = sum(l["monthly"] for l in lines)
    noi_m = egi - opex
    cf_m = noi_m - pi
    noi_y, cf_y = noi_m * 12, cf_m * 12
    debt_y = pi * 12
    all_in = price + closing + rehab

    metrics = {
        "cap_rate": noi_y / all_in * 100 if all_in else 0,
        "cash_on_cash": cf_y / cash_invested * 100 if cash_invested else 0,
        "dscr": noi_y / debt_y if debt_y else None,
        "grm": price / (rent * 12) if rent else None,
        "one_pct_rule": rent / all_in * 100 if all_in else 0,
        "expense_ratio": (opex + vacancy) / gross * 100 if gross else 0,
        "break_even_occupancy": (opex + pi) / gross * 100 if gross else 0,
        "rent_to_price": rent / price * 100 if price else 0,
    }
    # 50% rule: opex (excluding debt) should be ~50% of rent.
    metrics["fifty_rule_cash_flow"] = rent * 0.5 - pi

    # ---- projection -------------------------------------------------------
    hold = max(1, min(40, int(inp.get("hold_years") or 10)))
    appr = float(inp.get("appreciation_pct") or 0) / 100
    rent_g = float(inp.get("rent_growth_pct") or 0) / 100
    exp_g = float(inp.get("expense_growth_pct") or 0) / 100
    sell_pct = float(inp.get("selling_costs_pct") or 0) / 100

    years = []
    cum_cf = 0.0
    flows = [-cash_invested]
    for y in range(1, hold + 1):
        r_y = rent * 12 * (1 + rent_g) ** (y - 1)
        o_y = other * 12 * (1 + rent_g) ** (y - 1)
        vac_y = r_y * vac_val / 100 if vac_type == "pct" else vacancy * 12 * (1 + rent_g) ** (y - 1)
        value_start = arv * (1 + appr) ** (y - 1)
        ex_y = 0.0
        for e in expenses:
            if e.get("value_type") == "pct":
                ex_y += line_monthly(e, r_y / 12, value_start) * 12
            else:
                ex_y += line_monthly(e, 0, 0) * 12 * (1 + exp_g) ** (y - 1)
        noi = r_y + o_y - vac_y - ex_y
        cf = noi - debt_y
        cum_cf += cf
        value = arv * (1 + appr) ** y
        bal = loan_balance(loan, rate, term, y * 12)
        equity = value - bal
        sale_net = value * (1 - sell_pct) - bal
        total_profit = cum_cf + sale_net - cash_invested
        years.append({
            "year": y, "gross_rent": round(r_y + o_y), "vacancy": round(vac_y), "expenses": round(ex_y),
            "noi": round(noi), "debt_service": round(debt_y), "cash_flow": round(cf),
            "cumulative_cash_flow": round(cum_cf), "property_value": round(value), "loan_balance": round(bal),
            "equity": round(equity), "net_sale_proceeds": round(sale_net), "total_profit": round(total_profit),
            "total_return_pct": round(total_profit / cash_invested * 100, 2) if cash_invested else 0,
        })
        flows.append(cf + (sale_net if y == hold else 0))

    last = years[-1]
    total_profit = last["total_profit"]
    irr_v = irr(flows) if cash_invested > 0 else None
    ending = cash_invested + total_profit
    metrics.update({
        "irr": irr_v * 100 if irr_v is not None else None,
        # ARR (average annual return): simple average of total profit per year on cash invested.
        "arr": total_profit / cash_invested / hold * 100 if cash_invested else 0,
        # Annualized (compound) return of the equity.
        "annualized_return": ((ending / cash_invested) ** (1 / hold) - 1) * 100 if cash_invested > 0 and ending > 0 else None,
        "equity_multiple": ending / cash_invested if cash_invested else None,
        "total_profit": total_profit,
    })

    grade, notes = _grade(metrics, cf_m)
    return {
        "summary": {
            "purchase_price": price, "after_repair_value": arv, "closing_costs": round(closing, 2),
            "rehab_cost": rehab, "loan_amount": round(loan, 2), "down_payment": round(down, 2),
            "cash_invested": round(cash_invested, 2), "monthly_pi": round(pi, 2),
        },
        "monthly": {
            "rent": rent, "other_income": other, "gross_income": gross, "vacancy": round(vacancy, 2),
            "effective_income": round(egi, 2), "operating_expenses": round(opex, 2), "noi": round(noi_m, 2),
            "debt_service": round(pi, 2), "cash_flow": round(cf_m, 2),
        },
        "annual": {"noi": round(noi_y, 2), "cash_flow": round(cf_y, 2), "debt_service": round(debt_y, 2)},
        "expense_lines": lines,
        "metrics": {k: (round(v, 2) if isinstance(v, float) else v) for k, v in metrics.items()},
        "projection": years,
        "grade": grade,
        "notes": notes,
    }


def _grade(m: dict, cf_m: float):
    pts, notes = 0, []
    coc = m["cash_on_cash"]
    if coc >= 10: pts += 3; notes.append(("good", f"Cash-on-cash {coc:.1f}% beats the 8–10% investor benchmark."))
    elif coc >= 6: pts += 2; notes.append(("warn", f"Cash-on-cash {coc:.1f}% is moderate."))
    else: notes.append(("bad", f"Cash-on-cash {coc:.1f}% is weak; negotiate price or raise rent."))
    cap = m["cap_rate"]
    if cap >= 7: pts += 2; notes.append(("good", f"Cap rate {cap:.1f}% is strong."))
    elif cap >= 5: pts += 1; notes.append(("warn", f"Cap rate {cap:.1f}% is market-typical."))
    else: notes.append(("bad", f"Cap rate {cap:.1f}% is low; returns depend on appreciation."))
    if m["dscr"] is not None:
        if m["dscr"] >= 1.25: pts += 2; notes.append(("good", f"DSCR {m['dscr']:.2f} clears the 1.25 most lenders want."))
        elif m["dscr"] >= 1.0: pts += 1; notes.append(("warn", f"DSCR {m['dscr']:.2f} covers debt with a thin margin."))
        else: notes.append(("bad", f"DSCR {m['dscr']:.2f}: income doesn't cover the mortgage."))
    else:
        pts += 2
    if m["one_pct_rule"] >= 1: pts += 1; notes.append(("good", "Passes the 1% rule."))
    else: notes.append(("warn", f"Rent is {m['one_pct_rule']:.2f}% of all-in cost (1% rule target)."))
    if cf_m < 0: notes.append(("bad", f"Negative monthly cash flow of ${-cf_m:,.0f}."))
    else: pts += 1
    grade = "A" if pts >= 8 else "B" if pts >= 6 else "C" if pts >= 4 else "D" if pts >= 2 else "F"
    return grade, [{"level": l, "text": t} for l, t in notes]


def property_statement(prop: dict, units: list[dict], leases: list[dict], expenses: list[dict]) -> dict:
    """Monthly operating statement for a managed property."""
    active = {l["unit_id"]: l for l in leases if l["status"] == "active"}
    scheduled = 0.0
    occupied = 0
    for u in units:
        if u["id"] in active:
            scheduled += active[u["id"]]["rent"]
            occupied += 1
        else:
            scheduled += 0  # vacant units earn nothing
    market = sum(u["market_rent"] or 0 for u in units)
    value = prop.get("current_value") or prop.get("purchase_price") or 0
    lines = []
    for e in expenses:
        if e["frequency"] == "one_time":
            continue
        amt = line_monthly(e, scheduled, value)
        lines.append({"id": e["id"], "category": e["category"], "description": e["description"],
                      "value_type": e["value_type"], "value": e["value"], "pct_basis": e["pct_basis"],
                      "frequency": e["frequency"], "monthly": round(amt, 2),
                      "pct_of_rent": round(amt / scheduled * 100, 2) if scheduled else None})
    opex = sum(l["monthly"] for l in lines)
    debt = prop.get("mortgage_payment") or 0
    noi = scheduled - opex
    cf = noi - debt
    pct = lambda v: round(v / scheduled * 100, 2) if scheduled else None
    return {
        "units": len(units), "occupied": occupied,
        "occupancy_pct": round(occupied / len(units) * 100, 1) if units else 0,
        "scheduled_rent": round(scheduled, 2), "market_rent": round(market, 2),
        "operating_expenses": round(opex, 2), "operating_expenses_pct": pct(opex),
        "noi": round(noi, 2), "noi_pct": pct(noi),
        "debt_service": round(debt, 2), "debt_service_pct": pct(debt),
        "cash_flow": round(cf, 2), "cash_flow_pct": pct(cf),
        "cap_rate": round(noi * 12 / value * 100, 2) if value else None,
        "equity": round(value - (prop.get("loan_balance") or 0), 2),
        "lines": lines,
    }
