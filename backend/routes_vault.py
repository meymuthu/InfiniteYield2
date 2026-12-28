"""Document vault: leases, deeds, insurance, tax forms and other files, linked to a property, investor or community."""
import base64
import binascii
import os
import secrets

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import FileResponse

from .auth import current_user, investor_ids_for, require_role, visible_property_ids
from .db import DB_PATH, get_conn, insert, row, rows

router = APIRouter(prefix="/api")
owner_side = require_role("realtor", "investor")

VAULT_DIR = os.environ.get("IY_VAULT_DIR", os.path.join(os.path.dirname(os.path.abspath(DB_PATH)), "vault"))
MAX_BYTES = 15 * 1024 * 1024
CATEGORIES = ["lease", "deed", "closing", "insurance", "tax", "inspection", "hoa", "receipt", "invoice", "legal",
              "operating_agreement", "photo", "other"]

DOC_SQL = """SELECT d.*, p.name AS property_name, i.name AS investor_name, c.name AS community_name, u.name AS uploaded_by_name
             FROM documents d LEFT JOIN properties p ON p.id = d.property_id LEFT JOIN investors i ON i.id = d.investor_id
             LEFT JOIN communities c ON c.id = d.community_id LEFT JOIN users u ON u.id = d.uploaded_by"""


def _can_see(conn, user, d, cache) -> bool:
    if user["role"] == "realtor":
        return True
    if "props" not in cache:
        cache["props"] = set(visible_property_ids(conn, user) or [])
        cache["comms"] = {r[0] for r in conn.execute(
            f"SELECT DISTINCT community_id FROM properties WHERE id IN ({','.join('?' * len(cache['props'])) or 'NULL'})",
            list(cache["props"])) if r[0]}
        cache["invs"] = set(investor_ids_for(conn, user["id"])) if user["role"] == "investor" else set()
    if user["role"] == "renter":
        return bool(d["share_with_renters"]) and (d["property_id"] in cache["props"] or d["community_id"] in cache["comms"])
    if d["uploaded_by"] == user["id"]:
        return True
    return d["investor_id"] in cache["invs"] or d["property_id"] in cache["props"] or d["community_id"] in cache["comms"]


def _doc(conn, user, did):
    d = row(conn, DOC_SQL + " WHERE d.id = ?", (did,))
    if not d or not _can_see(conn, user, d, {}):
        raise HTTPException(404, "Document not found")
    return d


@router.get("/documents")
def list_documents(property_id: int | None = None, investor_id: int | None = None, community_id: int | None = None,
                   user=Depends(current_user)):
    with get_conn() as conn:
        cache = {}
        out = [d for d in rows(conn, DOC_SQL + " ORDER BY d.created_at DESC, d.id DESC") if _can_see(conn, user, d, cache)]
    if property_id:
        out = [d for d in out if d["property_id"] == property_id]
    if investor_id:
        out = [d for d in out if d["investor_id"] == investor_id]
    if community_id:
        out = [d for d in out if d["community_id"] == community_id]
    for d in out:
        d.pop("stored_name", None)
    return out


@router.post("/documents")
def upload_document(body: dict = Body(...), user=Depends(owner_side)):
    """Body: title, category, filename, content_type, data (base64), property_id / investor_id / community_id,
    share_with_renters, notes."""
    if not body.get("filename") or not body.get("data"):
        raise HTTPException(422, "Choose a file to upload")
    category = body.get("category") or "other"
    if category not in CATEGORIES:
        raise HTTPException(422, f"category must be one of {', '.join(CATEGORIES)}")
    try:
        raw = base64.b64decode(body["data"].split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "The file could not be read")
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, "Files can be up to 15 MB")
    link = {k: (int(body[k]) if body.get(k) else None) for k in ("property_id", "investor_id", "community_id")}
    with get_conn() as conn:
        if user["role"] == "investor":
            # Investors file documents against their own entity or properties only.
            props = set(visible_property_ids(conn, user) or [])
            invs = set(investor_ids_for(conn, user["id"]))
            if link["community_id"] or (link["property_id"] and link["property_id"] not in props) \
                    or (link["investor_id"] and link["investor_id"] not in invs):
                raise HTTPException(403, "You can add documents to your own entities and properties")
            if not link["property_id"] and not link["investor_id"]:
                if len(invs) != 1:
                    raise HTTPException(422, "Pick the entity or property this document belongs to")
                link["investor_id"] = next(iter(invs))
        os.makedirs(VAULT_DIR, exist_ok=True)
        stored = secrets.token_hex(16)
        with open(os.path.join(VAULT_DIR, stored), "wb") as f:
            f.write(raw)
        filename = os.path.basename(body["filename"])[:200]
        did = insert(conn, "documents", {
            "title": (body.get("title") or filename).strip()[:200], "category": category, "filename": filename,
            "content_type": body.get("content_type") or "application/octet-stream", "size": len(raw), "stored_name": stored,
            **link, "share_with_renters": 1 if body.get("share_with_renters") else 0, "notes": body.get("notes"),
            "uploaded_by": user["id"]})
        d = _doc(conn, user, did)
    d.pop("stored_name", None)
    return d


@router.get("/documents/{did}/download")
def download_document(did: int, user=Depends(current_user)):
    with get_conn() as conn:
        d = _doc(conn, user, did)
    path = os.path.join(VAULT_DIR, d["stored_name"])
    if not os.path.exists(path):
        raise HTTPException(410, "The file is missing from the vault")
    return FileResponse(path, media_type=d["content_type"] or "application/octet-stream", filename=d["filename"])


@router.delete("/documents/{did}")
def delete_document(did: int, user=Depends(owner_side)):
    with get_conn() as conn:
        d = _doc(conn, user, did)
        if user["role"] != "realtor" and d["uploaded_by"] != user["id"]:
            raise HTTPException(403, "Only the uploader or your realtor can delete this document")
        conn.execute("DELETE FROM documents WHERE id = ?", (did,))
    try:
        os.remove(os.path.join(VAULT_DIR, d["stored_name"]))
    except OSError:
        pass
    return {"ok": True}
