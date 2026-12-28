"""SQLite storage: schema, connection helper and small query helpers."""
import os
import sqlite3
from contextlib import contextmanager

DB_PATH = os.environ.get("IY_DB_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "infiniteyield.db"))

SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT,
    role TEXT NOT NULL CHECK (role IN ('realtor','investor','renter')),
    password_hash TEXT NOT NULL,
    display_mode TEXT NOT NULL DEFAULT 'usd' CHECK (display_mode IN ('usd','pct')),
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- An investor is an owning entity: an individual or an LLC with many member users.
CREATE TABLE IF NOT EXISTS investors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('individual','llc')),
    ein TEXT,
    ssn TEXT,
    email TEXT,
    phone TEXT,
    notes TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS investor_members (
    investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ownership_pct REAL NOT NULL DEFAULT 100,
    title TEXT,
    PRIMARY KEY (investor_id, user_id)
);

CREATE TABLE IF NOT EXISTS properties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    zip TEXT,
    property_type TEXT NOT NULL DEFAULT 'single_family',
    year_built INTEGER,
    sqft INTEGER,
    purchase_price REAL,
    purchase_date TEXT,
    current_value REAL,
    loan_balance REAL DEFAULT 0,
    mortgage_payment REAL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('prospect','active','sold')),
    investor_id INTEGER REFERENCES investors(id) ON DELETE SET NULL,
    community_id INTEGER REFERENCES communities(id) ON DELETE SET NULL,
    realtor_id INTEGER NOT NULL REFERENCES users(id),
    image_url TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS units (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    beds REAL DEFAULT 0,
    baths REAL DEFAULT 0,
    sqft INTEGER,
    market_rent REAL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS leases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    renter_id INTEGER NOT NULL REFERENCES users(id),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    rent REAL NOT NULL,
    deposit REAL DEFAULT 0,
    due_day INTEGER NOT NULL DEFAULT 1,
    late_fee_type TEXT NOT NULL DEFAULT 'usd' CHECK (late_fee_type IN ('usd','pct')),
    late_fee_value REAL NOT NULL DEFAULT 0,
    grace_days INTEGER NOT NULL DEFAULT 5,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended','pending')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Recurring or one-off property costs. value_type 'usd' = fixed dollars,
-- 'pct' = percent of the basis ('rent' = gross scheduled rent, 'value' = property value).
CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    description TEXT,
    value_type TEXT NOT NULL DEFAULT 'usd' CHECK (value_type IN ('usd','pct')),
    value REAL NOT NULL,
    pct_basis TEXT NOT NULL DEFAULT 'rent' CHECK (pct_basis IN ('rent','value')),
    frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly','annual','one_time')),
    expense_date TEXT,
    vendor TEXT,
    maintenance_id INTEGER REFERENCES maintenance_requests(id) ON DELETE SET NULL,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Bills owed by a renter (rent, utilities, late fees, ...).
CREATE TABLE IF NOT EXISTS charges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'rent',
    description TEXT,
    amount REAL NOT NULL,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','partial','void')),
    pay_token TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    charge_id INTEGER NOT NULL REFERENCES charges(id) ON DELETE CASCADE,
    amount REAL NOT NULL,
    method TEXT NOT NULL DEFAULT 'ach',
    paid_at TEXT NOT NULL DEFAULT (datetime('now')),
    paid_by INTEGER REFERENCES users(id),
    reference TEXT
);

CREATE TABLE IF NOT EXISTS maintenance_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
    requested_by INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'general',
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','emergency')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','scheduled','on_hold','completed','cancelled')),
    entry_permitted INTEGER NOT NULL DEFAULT 1,
    vendor TEXT,
    scheduled_for TEXT,
    estimated_cost REAL,
    actual_cost REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS maintenance_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id INTEGER NOT NULL REFERENCES maintenance_requests(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS analyses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    location TEXT,
    inputs TEXT NOT NULL,
    summary TEXT,
    shared_investor_id INTEGER REFERENCES investors(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Marketing: a listing offers a property to investors (for sale) or a unit to renters (for rent).
CREATE TABLE IF NOT EXISTS listings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
    audience TEXT NOT NULL CHECK (audience IN ('investor','renter')),
    title TEXT NOT NULL,
    description TEXT,
    highlights TEXT,
    asking_price REAL,
    rent REAL,
    deposit REAL,
    available_date TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','pending','closed','withdrawn')),
    public_token TEXT UNIQUE,
    views INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    published_at TEXT,
    closed_at TEXT
);

-- Prospective renters (no login) the realtor markets rentals to.
CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    beds_wanted REAL,
    max_rent REAL,
    move_in TEXT,
    source TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','touring','applied','converted','lost')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Each push of a listing to an investor entity or a renter lead.
CREATE TABLE IF NOT EXISTS listing_pushes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    investor_id INTEGER REFERENCES investors(id) ON DELETE CASCADE,
    lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
    channel TEXT NOT NULL DEFAULT 'app',
    message TEXT,
    pushed_by INTEGER REFERENCES users(id),
    pushed_at TEXT NOT NULL DEFAULT (datetime('now')),
    viewed_at TEXT,
    response TEXT CHECK (response IN ('interested','pass')),
    response_note TEXT,
    responded_by INTEGER REFERENCES users(id),
    responded_at TEXT
);

CREATE TABLE IF NOT EXISTS listing_inquiries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A community groups properties (a subdivision, HOA, complex or neighborhood).
CREATE TABLE IF NOT EXISTS communities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    city TEXT,
    state TEXT,
    zip TEXT,
    description TEXT,
    hoa_name TEXT,
    hoa_contact TEXT,
    hoa_phone TEXT,
    hoa_email TEXT,
    hoa_fee REAL,
    hoa_fee_frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (hoa_fee_frequency IN ('monthly','quarterly','annual')),
    amenities TEXT,
    rules TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Bills the realtor sends to an investor entity (management fees, repairs, HOA, reserves, ...).
CREATE TABLE IF NOT EXISTS investor_charges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
    property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'other',
    description TEXT,
    amount REAL NOT NULL,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','partial','void')),
    pay_token TEXT UNIQUE,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS investor_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    charge_id INTEGER NOT NULL REFERENCES investor_charges(id) ON DELETE CASCADE,
    amount REAL NOT NULL,
    method TEXT NOT NULL DEFAULT 'ach',
    paid_at TEXT NOT NULL DEFAULT (datetime('now')),
    paid_by INTEGER REFERENCES users(id),
    reference TEXT
);

-- Utility accounts serving a property (or one unit of it), and who pays each.
CREATE TABLE IF NOT EXISTS utilities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
    utility_type TEXT NOT NULL,
    provider TEXT,
    account_number TEXT,
    responsibility TEXT NOT NULL DEFAULT 'owner' CHECK (responsibility IN ('owner','renter','split')),
    avg_monthly REAL,
    phone TEXT,
    website TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Document vault. Files live in data/vault; a document can be linked to a property, investor or community.
CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    filename TEXT NOT NULL,
    content_type TEXT,
    size INTEGER NOT NULL DEFAULT 0,
    stored_name TEXT NOT NULL,
    property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    investor_id INTEGER REFERENCES investors(id) ON DELETE CASCADE,
    community_id INTEGER REFERENCES communities(id) ON DELETE CASCADE,
    share_with_renters INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    uploaded_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
"""


def _connect():
    os.makedirs(os.path.dirname(os.path.abspath(DB_PATH)), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def get_conn():
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# Columns added after the first release; ALTER them into databases created earlier.
MIGRATIONS = [
    ("investors", "ssn", "TEXT"),
    ("properties", "community_id", "INTEGER REFERENCES communities(id) ON DELETE SET NULL"),
    ("charges", "pay_token", "TEXT"),
]


def init_db():
    with get_conn() as conn:
        conn.executescript(SCHEMA)
        for table, col, decl in MIGRATIONS:
            have = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
            if col not in have:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {decl}")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_charges_pay_token ON charges(pay_token)")


def rows(conn, sql, params=()):
    return [dict(r) for r in conn.execute(sql, params).fetchall()]


def row(conn, sql, params=()):
    r = conn.execute(sql, params).fetchone()
    return dict(r) if r else None


def insert(conn, table, data: dict) -> int:
    cols = ", ".join(data.keys())
    qs = ", ".join("?" for _ in data)
    cur = conn.execute(f"INSERT INTO {table} ({cols}) VALUES ({qs})", tuple(data.values()))
    return cur.lastrowid


def update(conn, table, row_id: int, data: dict):
    if not data:
        return
    sets = ", ".join(f"{k} = ?" for k in data)
    conn.execute(f"UPDATE {table} SET {sets} WHERE id = ?", (*data.values(), row_id))
