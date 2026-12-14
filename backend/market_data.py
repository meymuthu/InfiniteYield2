"""Built-in location data used to pre-fill the deal analyzer.

These are rough 2025 planning estimates (state effective property-tax rates,
average homeowner-insurance premiums, metro median prices and rents). They are
starting points, not quotes: every field they fill stays editable in the UI.
Swap `lookup()` for a live provider (RentCast, ATTOM, Zillow, ...) when you
have an API key.
"""

# state: (effective property tax %, avg annual homeowner insurance $ for ~$300k home)
STATES = {
    "AL": (0.38, 2700), "AK": (1.04, 1300), "AZ": (0.52, 1700), "AR": (0.57, 3000), "CA": (0.71, 1500),
    "CO": (0.49, 3000), "CT": (1.70, 1800), "DE": (0.51, 1000), "DC": (0.57, 1300), "FL": (0.79, 4200),
    "GA": (0.83, 2100), "HI": (0.27, 500), "ID": (0.56, 1100), "IL": (1.95, 1900), "IN": (0.75, 1700),
    "IA": (1.43, 2100), "KS": (1.29, 3500), "KY": (0.75, 2500), "LA": (0.51, 4000), "ME": (1.09, 1200),
    "MD": (0.99, 1500), "MA": (1.04, 1600), "MI": (1.24, 1900), "MN": (1.02, 2500), "MS": (0.67, 2900),
    "MO": (0.88, 2600), "MT": (0.68, 2600), "NE": (1.48, 3900), "NV": (0.49, 1100), "NH": (1.61, 1100),
    "NJ": (2.08, 1300), "NM": (0.61, 1900), "NY": (1.40, 1600), "NC": (0.70, 1900), "ND": (0.95, 2600),
    "OH": (1.36, 1300), "OK": (0.82, 4500), "OR": (0.85, 1000), "PA": (1.35, 1300), "RI": (1.20, 1800),
    "SC": (0.51, 2000), "SD": (1.09, 2900), "TN": (0.55, 2300), "TX": (1.47, 3800), "UT": (0.52, 1200),
    "VT": (1.61, 1000), "VA": (0.80, 1400), "WA": (0.80, 1300), "WV": (0.52, 1500), "WI": (1.38, 1400),
    "WY": (0.55, 1600),
}

# (city, state): (median home price, median single-family rent / month, long-run appreciation %, rent growth %)
METROS = {
    ("cleveland", "OH"): (230000, 1500, 4.5, 4.0), ("columbus", "OH"): (290000, 1650, 4.5, 3.5),
    ("cincinnati", "OH"): (270000, 1600, 4.5, 3.5), ("indianapolis", "IN"): (270000, 1600, 4.5, 3.5),
    ("memphis", "TN"): (220000, 1500, 3.5, 3.0), ("nashville", "TN"): (450000, 2100, 4.5, 3.0),
    ("birmingham", "AL"): (240000, 1450, 3.5, 3.0), ("kansas city", "MO"): (290000, 1650, 4.5, 3.5),
    ("st. louis", "MO"): (250000, 1550, 3.5, 3.0), ("st louis", "MO"): (250000, 1550, 3.5, 3.0),
    ("detroit", "MI"): (230000, 1500, 5.0, 3.5), ("pittsburgh", "PA"): (230000, 1500, 3.5, 3.0),
    ("philadelphia", "PA"): (320000, 1900, 4.0, 3.0), ("atlanta", "GA"): (390000, 2000, 4.5, 3.0),
    ("charlotte", "NC"): (400000, 2000, 5.0, 3.0), ("raleigh", "NC"): (430000, 2000, 5.0, 3.0),
    ("jacksonville", "FL"): (360000, 1900, 4.5, 2.5), ("tampa", "FL"): (400000, 2200, 5.0, 2.5),
    ("orlando", "FL"): (410000, 2200, 5.0, 2.5), ("miami", "FL"): (600000, 3200, 5.5, 3.0),
    ("houston", "TX"): (330000, 1950, 3.5, 2.5), ("dallas", "TX"): (390000, 2200, 4.0, 2.5),
    ("san antonio", "TX"): (300000, 1750, 3.0, 2.0), ("austin", "TX"): (470000, 2300, 3.5, 1.5),
    ("phoenix", "AZ"): (450000, 2100, 4.5, 2.5), ("las vegas", "NV"): (440000, 2100, 4.5, 2.5),
    ("denver", "CO"): (600000, 2700, 4.0, 2.5), ("chicago", "IL"): (340000, 2200, 3.5, 4.0),
    ("naperville", "IL"): (520000, 2900, 4.0, 4.0), ("aurora", "IL"): (330000, 2300, 4.0, 4.0),
    ("milwaukee", "WI"): (280000, 1600, 4.5, 4.0), ("minneapolis", "MN"): (370000, 2000, 3.5, 3.0),
    ("oklahoma city", "OK"): (240000, 1450, 4.0, 3.0), ("little rock", "AR"): (220000, 1350, 3.5, 3.0),
    ("louisville", "KY"): (260000, 1550, 4.0, 3.5), ("baltimore", "MD"): (330000, 2000, 3.5, 3.0),
    ("boise", "ID"): (480000, 2200, 4.0, 2.5), ("salt lake city", "UT"): (520000, 2300, 4.5, 2.5),
    ("seattle", "WA"): (800000, 3200, 4.5, 3.0), ("portland", "OR"): (540000, 2500, 3.5, 2.5),
    ("los angeles", "CA"): (950000, 3800, 4.5, 3.0), ("san diego", "CA"): (900000, 3700, 5.0, 3.5),
    ("sacramento", "CA"): (570000, 2700, 4.0, 3.0), ("new york", "NY"): (750000, 3800, 3.5, 4.0),
    ("boston", "MA"): (780000, 3600, 4.5, 4.0), ("buffalo", "NY"): (250000, 1600, 5.0, 4.0),
    ("rochester", "NY"): (230000, 1600, 5.5, 4.5),
}

NATIONAL = {"tax": 1.0, "insurance": 2100, "price": 400000, "rent": 2100, "appreciation": 3.5, "rent_growth": 3.0}
LANDLORD_INSURANCE_FACTOR = 1.15  # landlord (DP-3) policies typically cost more than HO-3


def lookup(city: str, state: str, price: float | None = None, beds: float | None = None, sqft: float | None = None):
    state = (state or "").strip().upper()
    city_key = (city or "").strip().lower()
    tax_pct, ins = STATES.get(state, (NATIONAL["tax"], NATIONAL["insurance"]))
    metro = METROS.get((city_key, state))
    source = "metro" if metro else ("state" if state in STATES else "national")
    m_price, m_rent, appr, rent_g = metro or (NATIONAL["price"], NATIONAL["rent"], NATIONAL["appreciation"], NATIONAL["rent_growth"])

    p = price or m_price
    # Rent yield falls as price rises above the local median, so scale sub-linearly.
    rent = m_rent * (p / m_price) ** 0.75
    if beds:
        rent *= (max(beds, 1) / 3) ** 0.25
    rent = round(rent / 25) * 25

    insurance = round(ins * (p / 300000) * LANDLORD_INSURANCE_FACTOR / 50) * 50
    rent_to_price = m_rent / m_price * 100
    # Simple 0-100 score: rent yield carries most weight, tax and insurance burden pull it down.
    score = 50 + (rent_to_price - 0.6) * 60 - (tax_pct - 1.0) * 8 - (ins - 2000) / 250 + (appr - 3.5) * 4
    score = max(0, min(100, round(score)))

    return {
        "city": city, "state": state, "source": source,
        "median_price": m_price, "median_rent": m_rent,
        "rent_to_price_pct": round(rent_to_price, 3),
        "price_to_rent_ratio": round(m_price / (m_rent * 12), 1),
        "property_tax_pct": tax_pct,
        "insurance_annual": insurance,
        "appreciation_pct": appr,
        "rent_growth_pct": rent_g,
        "estimated_rent": rent,
        "location_score": score,
        "note": "Built-in planning estimates (2025). Verify taxes, insurance quotes and rent comps before you buy.",
    }


def known_markets():
    return sorted(f"{c.title()}, {s}" for (c, s) in METROS if c != "st louis")
