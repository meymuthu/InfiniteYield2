"""InfiniteYield API + static front end.  Run:  python -m uvicorn backend.main:app --reload"""
import os

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import routes_community, routes_core, routes_marketing, routes_ops, routes_property, routes_vault
from .db import get_conn, init_db, row
from .seed import seed, seed_extras, seed_marketing

app = FastAPI(title="InfiniteYield", version="1.0")
app.include_router(routes_core.router)
app.include_router(routes_property.router)
app.include_router(routes_ops.router)
app.include_router(routes_marketing.router)
app.include_router(routes_community.router)
app.include_router(routes_vault.router)

FRONTEND = os.path.join(os.path.dirname(__file__), "..", "frontend")


@app.on_event("startup")
def startup():
    init_db()
    with get_conn() as conn:
        empty = row(conn, "SELECT COUNT(*) n FROM users")["n"] == 0
    if empty and os.environ.get("IY_SEED", "1") == "1":
        seed()
    seed_marketing()  # adds demo listings/leads once, also to databases created before Marketing existed
    seed_extras()  # demo communities, utilities, SSN and investor bills, once


@app.get("/api/health")
def health():
    return {"ok": True}


app.mount("/static", StaticFiles(directory=FRONTEND), name="static")


@app.get("/")
def index():
    return FileResponse(os.path.join(FRONTEND, "index.html"))
