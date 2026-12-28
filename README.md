# InfiniteYield

Rental-property investing and management in one app:

1. **Deal analyzer.** Underwrite a rental by location. The analyzer pre-fills property tax, landlord insurance, estimated rent, appreciation and rent growth for the city or state, then calculates cash flow, NOI, cap rate, cash-on-cash, **ARR** (average annual return), IRR, annualized return, equity multiple, DSCR, GRM, the 1% and 50% rules, break-even occupancy, a deal grade, and a year-by-year projection.
2. **Property management** with three personas:
   - **Realtor**: sees every property. Creates investors and their users, assigns properties to them, and manages units, leases, renters, bills, late fees, work orders and announcements.
   - **Investor**: an *individual* (one user) or an *LLC* (several member users with ownership %). Each member sees the entity's properties, financials, rent roll and maintenance, plus their share of the cash flow.
   - **Renter**: sees their lease, pays bills, and files and tracks maintenance requests.
3. **Marketing** (realtor menu). Create a listing from any property: a property *for sale to investors*, or a unit *for rent to potential renters*. Move it through Draft → Active → Pending → Closed, or Withdrawn. Push it:
   - **To investors.** Each selected investor entity's users see it under **Opportunities**, with in-place and pro forma numbers (cap rate at the asking price, NOI, rent roll, expenses), and reply *Interested* or *Pass* with a note. Closing a sale and choosing the buyer reassigns the property to that investor.
   - **To potential renters (leads).** Track prospects in a simple pipeline: new → contacted → touring → applied → converted, or lost. Each rental listing has a public page (`/#/l/<token>`, no login) whose inquiries become leads automatically.
   - Emails and text messages are simulated: pushes are recorded, but nothing is delivered until you connect an email or SMS provider.
4. **Investor tax IDs.** An *individual* investor stores an SSN, an *LLC* stores an EIN; the form shows the right one for the type. SSNs are masked (`***-**-1234`) everywhere except the realtor's edit form.
5. **Communities.** Group properties by subdivision, HOA, complex or neighborhood, with HOA contact, dues, amenities and rules. Investors see the communities their properties are in.
6. **Vault.** Upload leases, deeds, insurance, tax forms and receipts (up to 15 MB each), linked to a property, an investor or a community. Investors see documents for their entities and properties; renters see only documents marked *shared with renters*. Files are stored in `data/vault/`.
7. **Bills to investors.** The realtor bills an investor entity (management fees, repairs, HOA, reserves, capital calls…) in $ or as a % of a property's rent. Every member user sees it under **Bills → Billed to you** and can pay it.
8. **Payment links.** Every open bill, to a renter or to an investor, has a shareable **🔗 Pay link** (`/#/p/<token>`). Whoever has the link can pay by bank transfer or card without signing in.
9. **Utilities.** Each property has a Utilities tab: provider, account number, which unit it serves, who pays (owner, renter or split), average monthly cost and contact details. Renters see their services on *My lease*, without the account numbers of owner-paid services.
10. **$ or %, everywhere.** Expenses, vacancy, closing costs, late fees and extra bills can each be entered in dollars or as a percent: of rent, or of property value per year. A switch in the top bar (saved per user) shows amounts as dollars or as a percent of gross rent, for every role.

## Run it

Needs Python 3.10+.

```powershell
pip install -r requirements.txt
python -m uvicorn backend.main:app --port 8001
```

Or double-click `run.bat`. Then open http://localhost:8001.

On first start the app creates `data/infiniteyield.db` (SQLite) and loads demo data. Every demo password is `demo123`:

| Email | Persona |
|---|---|
| realtor@demo.com | Realtor (Riley) |
| maya@demo.com | Investor: 60% member of Lakeview Holdings LLC |
| sam@demo.com | Investor: 40% member of Lakeview Holdings LLC |
| ian@demo.com | Individual investor |
| rita@demo.com, tom@demo.com, … | Renters |

To start over, delete `data/infiniteyield.db`. To start with an empty database, set `IY_SEED=0`. With no data at all you also need a first realtor account; create it from a Python shell with `backend.auth.hash_password`, or keep the seed and change its passwords.

API docs (Swagger) are at http://localhost:8001/docs.

## Layout

```
backend/
  main.py            FastAPI app; serves the API and the front end
  db.py              SQLite schema and helpers
  auth.py            PBKDF2 passwords, bearer-token sessions, role/visibility rules
  finance.py         Deal analysis, amortization, IRR, property operating statements ($/% lines)
  market_data.py     Built-in location estimates (state tax & insurance, ~45 metros)
  routes_core.py     Auth, profile, users, investors/LLC members, dashboards, announcements
  routes_property.py Properties, units, leases, expenses, analyzer, saved analyses
  routes_ops.py      Bills (charges, payments, rent runs, late fees), bills to investors, pay links, maintenance
  routes_marketing.py Listings, pushes, leads, investor opportunities, public rental pages
  routes_community.py Communities and property utilities
  routes_vault.py    Document vault (upload, list, download, delete)
  seed.py            Demo data
frontend/            Single-page app (plain ES modules, no build step)
```

## Notes and next steps

- **Market data is built in and approximate** (2025 planning estimates). Every pre-filled field stays editable. For live rents, comps and taxes, replace `market_data.lookup()` with a provider such as RentCast, ATTOM or Zillow.
- **Payments are simulated.** "Pay now" and pay links record a payment but no money moves. Connect Stripe or Plaid for ACH and card payments.
- **SSNs are stored as plain text** in SQLite and masked in the API. Before production, encrypt them at rest and audit who reveals them.
- Run **Bill rent & late fees** on the Bills page, or on a schedule, to bill each month's rent. It also assesses each lease's late fee ($ or %) once the grace period has passed.
- Completing a work order with an actual cost logs it as a one-time expense on the property.
- Sessions are bearer tokens in `localStorage`. Before you deploy, add HTTPS, token expiry and rate limiting.
