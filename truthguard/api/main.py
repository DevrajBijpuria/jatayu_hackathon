"""FastAPI application — see §5.4 of AGENTS.md.

ENABLE_SSO=false mode: X-User header with 'employee' or 'admin'.
"""
from __future__ import annotations

import os
from datetime import datetime
from typing import Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from truthguard import config
from truthguard.api.users import build_router as build_users_router
from truthguard.api.views import build_router as build_views_router
from truthguard.auth.keycloak_admin import KeycloakError
from truthguard.contracts import Clause, User
from truthguard.db.conn import get_conn

app = FastAPI(title="TruthGuard API", version="0.1.0")

# ── Auth ─────────────────────────────────────────────────────────────────────

_FAKE_USERS: dict[str, User] = {
    "employee": User(
        user_id="u-employee",
        name="Demo Employee",
        role="employee",
        access_levels=["all"],
    ),
    "admin": User(
        user_id="u-admin",
        name="Demo Admin",
        role="admin",
        access_levels=["all", "compliance"],
    ),
}


def get_current_user(
    authorization: str | None = Header(default=None),
    x_user: str | None = Header(default=None),
) -> User:
    if config.ENABLE_SSO:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Bearer token required.")
        token = authorization.removeprefix("Bearer ").strip()
        import jwt

        from truthguard.auth.token import verify_token
        try:
            return verify_token(token)
        except jwt.PyJWTError as exc:  # other failures are server errors, not bad tokens
            raise HTTPException(status_code=401, detail=f"Invalid token: {exc}") from exc

    if os.getenv("ENV") == "production":
        raise HTTPException(
            status_code=500,
            detail="ENABLE_SSO=false is not allowed in production.",
        )

    key = (x_user or "employee").lower()
    if key not in _FAKE_USERS:
        raise HTTPException(status_code=401, detail="Unknown X-User value. Use 'employee' or 'admin'.")
    return _FAKE_USERS[key]


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    return user


app.include_router(build_users_router(require_admin))
app.include_router(build_views_router(get_current_user))


@app.exception_handler(KeycloakError)
def _keycloak_error(_request: Request, exc: KeycloakError) -> JSONResponse:
    return JSONResponse(status_code=exc.status, content={"detail": exc.message})


# ── Helpers ───────────────────────────────────────────────────────────────────

_CLAUSE_COLS = (
    "c.clause_id, c.doc_id, c.source_text, c.language, c.text_en, c.concept_id, c.subject, "
    "c.clause_type, c.value_num, c.value_unit, c.value_text, c.condition_text, c.scope, c.issuer, "
    "c.authority_rank, c.effective_date, c.supersedes, c.access_level, c.extract_conf, c.status, d.title"
)


def _clause_rows(cur: Any, clause_ids: list[str]) -> dict[str, tuple[Clause, str | None]]:
    """clause_id -> (Clause, document title)."""
    if not clause_ids:
        return {}
    rows = cur.execute(
        f"SELECT {_CLAUSE_COLS} FROM clauses c JOIN documents d ON d.doc_id = c.doc_id "
        f"WHERE c.clause_id IN ({','.join('?' * len(clause_ids))})",
        clause_ids,
    ).fetchall()
    out = {}
    for r in rows:
        out[r[0]] = (Clause(
            clause_id=r[0], doc_id=r[1], source_text=r[2], language=r[3], text_en=r[4],
            concept_id=r[5], subject=r[6], clause_type=r[7],
            value_num=float(r[8]) if r[8] is not None else None, value_unit=r[9], value_text=r[10],
            condition_text=r[11], scope=r[12] or "*", issuer=r[13],
            authority_rank=int(r[14]) if r[14] is not None else None, effective_date=r[15],
            supersedes=r[16], access_level=r[17] or "all",
            extract_conf=float(r[18]) if r[18] is not None else None, status=r[19] or "active",
        ), r[20])
    return out


def _doc_summary(cur: Any, doc_id: str) -> dict[str, Any]:
    """What one ingested circular produced: clauses, conflicts involving it, open review items."""
    clauses = cur.execute("SELECT count(*) FROM clauses WHERE doc_id = ?", [doc_id]).fetchone()[0]
    conflicts = cur.execute(
        "SELECT count(*) FROM conflicts cf JOIN clauses a ON a.clause_id = cf.clause_a "
        "JOIN clauses b ON b.clause_id = cf.clause_b WHERE a.doc_id = ? OR b.doc_id = ?",
        [doc_id, doc_id],
    ).fetchone()[0]
    review = cur.execute(
        "SELECT count(*) FROM review_queue r LEFT JOIN clauses c ON c.clause_id = r.clause_id "
        "WHERE r.resolved_at IS NULL AND (c.doc_id = ? OR r.item_id IN (?, ?, ?))",
        [doc_id, f"md-{doc_id}", f"mi-{doc_id}", f"inj-{doc_id}"],
    ).fetchone()[0]
    title = cur.execute("SELECT title FROM documents WHERE doc_id = ?", [doc_id]).fetchone()
    return {"doc_id": doc_id, "title": title[0] if title else None,
            "clauses": clauses, "conflicts": conflicts, "needs_review": review}


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.get("/me")
def me(user: User = Depends(get_current_user)) -> User:
    return user


@app.post("/ingest")
def ingest(
    files: list[UploadFile],
    access_level: str = "all",
    force: bool = False,
    user: User = Depends(require_admin),
) -> dict[str, Any]:
    import tempfile
    from pathlib import Path

    import truthguard.ingest as ingest_phase

    paths: list[str] = []
    tmp_dir = tempfile.mkdtemp()
    for f in files:
        dest = Path(tmp_dir) / (f.filename or "upload")
        dest.write_bytes(f.file.read())
        paths.append(str(dest))

    doc_ids = ingest_phase.run(paths, access_level, force=force)
    cur = get_conn().cursor()
    return {"doc_ids": doc_ids, "files": [_doc_summary(cur, d) for d in doc_ids]}


@app.get("/conflicts")
def list_conflicts(
    concept_id: str | None = None,
    user: User = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """Pre-computed conflicts the user may fully see, with both clauses and how the rules settle them."""
    if not user.access_levels:
        return []
    from truthguard.resolve.impl import decide

    cur = get_conn().cursor()
    p = ",".join("?" * len(user.access_levels))
    query = f"""
        SELECT cf.conflict_id, cf.kind, cf.score, cf.clause_a, cf.clause_b, a.concept_id, k.label
        FROM conflicts cf
        JOIN clauses a ON a.clause_id = cf.clause_a
        JOIN clauses b ON b.clause_id = cf.clause_b
        LEFT JOIN concepts k ON k.concept_id = a.concept_id
        WHERE a.status = 'active' AND b.status = 'active'
          AND a.access_level IN ({p}) AND b.access_level IN ({p})
    """
    params: list[Any] = user.access_levels + user.access_levels
    if concept_id:
        query += " AND a.concept_id = ?"
        params.append(concept_id)
    rows = cur.execute(query + " ORDER BY k.label, cf.conflict_id", params).fetchall()
    clauses = _clause_rows(cur, sorted({r[3] for r in rows} | {r[4] for r in rows}))

    def side(cid: str) -> dict[str, Any]:
        c, title = clauses[cid]
        return {"clause_id": cid, "doc_id": c.doc_id, "doc_title": title, "source_text": c.source_text,
                "value_text": c.value_text, "value_num": c.value_num, "value_unit": c.value_unit,
                "scope": c.scope, "effective_date": c.effective_date.isoformat() if c.effective_date else None,
                "issuer": c.issuer}

    out = []
    for r in rows:
        a, b = clauses[r[3]][0], clauses[r[4]][0]
        if a.scope != b.scope:
            resolution = {"status": "by_scope", "rule": "scope", "winner": None}
        else:
            d = decide(a, b, None)
            resolution = {"status": "resolved" if d.winner else "unresolved", "rule": d.rule,
                          "winner": d.winner, "explanation": d.explanation}
        out.append({"conflict_id": r[0], "kind": r[1], "score": r[2], "concept_id": r[5],
                    "topic": r[6] or r[5], "a": side(r[3]), "b": side(r[4]), "resolution": resolution})
    return out


@app.get("/review")
def review_queue(user: User = Depends(require_admin)) -> list[dict[str, Any]]:
    """Open review items with the circular, clause text and whether they block a real conflict."""
    cur = get_conn().cursor()
    rows = cur.execute(
        "SELECT r.item_id, r.clause_id, r.reason, r.missing_fields, r.created_at, c.source_text, c.doc_id "
        "FROM review_queue r LEFT JOIN clauses c ON c.clause_id = r.clause_id WHERE r.resolved_at IS NULL"
    ).fetchall()
    conflict_clauses = {cid for pair in cur.execute("SELECT clause_a, clause_b FROM conflicts").fetchall()
                        for cid in pair}
    conflict_docs = {r[0] for r in cur.execute(
        "SELECT DISTINCT c.doc_id FROM clauses c JOIN conflicts cf ON c.clause_id IN (cf.clause_a, cf.clause_b)"
    ).fetchall()}
    titles = dict(cur.execute("SELECT doc_id, title FROM documents").fetchall())

    items = []
    for item_id, clause_id, reason, missing, created, text, doc_id in rows:
        concept = None
        if reason == "new_concept" and item_id.startswith("concept-"):
            cid = item_id.removeprefix("concept-")
            k = cur.execute(
                "SELECT k.label, count(c.clause_id), any_value(c.source_text), any_value(c.doc_id) "
                "FROM concepts k LEFT JOIN clauses c ON c.concept_id = k.concept_id "
                "WHERE k.concept_id = ? GROUP BY k.label", [cid],
            ).fetchone()
            concept = {"concept_id": cid, "label": k[0] if k else cid, "clauses": k[1] if k else 0}
            text, doc_id = (k[2], k[3]) if k else (None, None)
        elif doc_id is None and item_id[:3] in ("md-", "mi-"):
            doc_id = item_id[3:]
        elif doc_id is None and item_id.startswith("inj-"):
            doc_id = item_id[4:]
        blocks = clause_id in conflict_clauses or (clause_id is None and doc_id in conflict_docs
                                                   and reason in ("missing_date", "missing_issuer"))
        items.append({
            "item_id": item_id, "clause_id": clause_id, "reason": reason, "missing_fields": missing,
            "created_at": created.isoformat() if created else None, "clause_text": text,
            "doc_id": doc_id, "doc_title": titles.get(doc_id), "concept": concept, "blocks_conflict": blocks,
        })
    items.sort(key=lambda i: (not i["blocks_conflict"], i["created_at"] or ""))
    return items


_REVIEW_ALLOWED_FIELDS = frozenset({
    "effective_date", "authority_rank", "issuer", "value_num", "value_text", "value_unit",
})


def _close_review(cur: Any, item_ids: list[str], user: User) -> None:
    cur.execute(
        f"UPDATE review_queue SET resolved_at = ?, resolved_by = ? "
        f"WHERE item_id IN ({','.join('?' * len(item_ids))}) AND resolved_at IS NULL",
        [datetime.utcnow(), user.user_id, *item_ids],
    )


@app.post("/review/{item_id}")
def resolve_review_item(
    item_id: str,
    body: dict[str, Any],
    user: User = Depends(require_admin),
) -> dict[str, Any]:
    from truthguard.resolve.impl import _recompute_conflicts

    conn = get_conn()
    row = conn.execute(
        "SELECT clause_id FROM review_queue WHERE item_id = ? AND resolved_at IS NULL",
        [item_id],
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Review item not found or already resolved.")
    clause_id: str | None = row[0]
    updates = {k: v for k, v in body.items() if k in _REVIEW_ALLOWED_FIELDS}

    if clause_id is None:
        # Document-level item (missing date / issuer): fix the circular and every clause in it.
        doc_id = item_id[3:] if item_id[:3] in ("md-", "mi-") else None
        if doc_id and updates.get("effective_date"):
            conn.execute("UPDATE documents SET issued_date = ? WHERE doc_id = ?", [updates["effective_date"], doc_id])
            conn.execute("UPDATE clauses SET effective_date = ? WHERE doc_id = ? AND effective_date IS NULL",
                         [updates["effective_date"], doc_id])
        if doc_id and updates.get("issuer"):
            rank = updates.get("authority_rank") or (conn.execute(
                "SELECT authority_rank FROM authority_config WHERE issuer = ?", [updates["issuer"]]
            ).fetchone() or [None])[0]
            conn.execute("UPDATE documents SET issuer = ? WHERE doc_id = ?", [updates["issuer"], doc_id])
            conn.execute("UPDATE clauses SET issuer = ?, authority_rank = ? WHERE doc_id = ?",
                         [updates["issuer"], rank, doc_id])
        if doc_id:
            for (concept,) in conn.execute(
                "SELECT DISTINCT concept_id FROM clauses WHERE doc_id = ? AND concept_id IS NOT NULL", [doc_id]
            ).fetchall():
                _recompute_conflicts(conn, concept)
        _close_review(conn, [item_id], user)
        return {"status": "resolved", "clause_id": None, "doc_id": doc_id}

    if updates:
        set_sql = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(
            f"UPDATE clauses SET {set_sql} WHERE clause_id = ?",
            list(updates.values()) + [clause_id],
        )

    # Grounding check if value changed
    if "value_num" in updates:
        from truthguard.lang import grounding_check
        src = conn.execute("SELECT source_text FROM clauses WHERE clause_id = ?", [clause_id]).fetchone()
        if src:
            try:
                val = float(updates["value_num"])
                if not grounding_check(val, src[0]):
                    conn.execute("UPDATE clauses SET status = 'needs_review' WHERE clause_id = ?", [clause_id])
                    raise HTTPException(
                        status_code=422,
                        detail=f"Value {val} not found in source text. Clause flagged for review.",
                    )
            except HTTPException:
                raise
            except Exception:
                pass

    concept_row = conn.execute("SELECT concept_id FROM clauses WHERE clause_id = ?", [clause_id]).fetchone()
    if concept_row and concept_row[0]:
        _recompute_conflicts(conn, concept_row[0])

    _close_review(conn, [item_id], user)
    return {"status": "resolved", "clause_id": clause_id}


class TopicAction(BaseModel):
    action: Literal["approve", "merge"]
    concept_ids: list[str]
    target: str | None = None


@app.post("/review/topics/bulk")
def review_topics(body: TopicAction, user: User = Depends(require_admin)) -> dict[str, Any]:
    """New topics: approve them as they are, or merge them into an existing topic."""
    from truthguard.resolve.impl import _recompute_conflicts

    if not body.concept_ids:
        raise HTTPException(status_code=422, detail="Choose at least one topic.")
    conn = get_conn()
    ids = body.concept_ids
    ph = ",".join("?" * len(ids))
    if body.action == "merge":
        if not body.target or body.target in ids:
            raise HTTPException(status_code=422, detail="Choose a different topic to merge into.")
        target = conn.execute("SELECT synonyms FROM concepts WHERE concept_id = ?", [body.target]).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Topic to merge into was not found.")
        labels = [r[0] for r in conn.execute(f"SELECT label FROM concepts WHERE concept_id IN ({ph})", ids).fetchall()]
        synonyms = ";".join(s for s in [target[0] or "", *(lb.lower() for lb in labels)] if s)
        conn.execute("UPDATE concepts SET synonyms = ? WHERE concept_id = ?", [synonyms, body.target])
        conn.execute(f"UPDATE clauses SET concept_id = ? WHERE concept_id IN ({ph})", [body.target, *ids])
        conn.execute(f"DELETE FROM concepts WHERE concept_id IN ({ph})", ids)
        _recompute_conflicts(conn, body.target)
    _close_review(conn, [f"concept-{i}" for i in ids], user)
    return {"status": "done", "action": body.action, "topics": len(ids)}


@app.get("/audit/{log_id}")
def audit_entry(log_id: str, user: User = Depends(get_current_user)) -> dict[str, Any]:
    conn = get_conn()
    row = conn.execute(
        "SELECT log_id, user_id, question, as_of, status, answer, trace_json, asked_at FROM audit_log WHERE log_id = ?",
        [log_id],
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Log entry not found.")
    if user.role != "admin" and row[1] != user.user_id:
        raise HTTPException(status_code=403, detail="Access denied.")
    return {
        "log_id": row[0],
        "user_id": row[1],
        "question": row[2],
        "as_of": str(row[3]),
        "status": row[4],
        "answer": row[5],
        "asked_at": str(row[7]),
    }


@app.get("/documents")
def list_documents(user: User = Depends(require_admin)) -> list[dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute("""
        SELECT d.doc_id, d.title, d.doc_type, d.language, d.access_level,
               d.ingested_at, d.issuer, d.issued_date, d.origin, d.source_path,
               COUNT(c.clause_id) AS clause_count
        FROM documents d
        LEFT JOIN clauses c ON c.doc_id = d.doc_id AND c.status != 'deleted'
        GROUP BY d.doc_id, d.title, d.doc_type, d.language, d.access_level,
                 d.ingested_at, d.issuer, d.issued_date, d.origin, d.source_path
        ORDER BY d.ingested_at DESC
    """).fetchall()
    return [
        {
            "doc_id": r[0],
            "title": r[1] or r[9] or r[0],
            "doc_type": r[2],
            "language": r[3],
            "access_level": r[4],
            "ingested_at": str(r[5]) if r[5] else None,
            "issuer": r[6],
            "issued_date": str(r[7]) if r[7] else None,
            "origin": r[8],
            "source_path": r[9],
            "clause_count": int(r[10]),
        }
        for r in rows
    ]


@app.delete("/documents/{doc_id}")
def delete_document(doc_id: str, user: User = Depends(require_admin)) -> dict[str, str]:
    conn = get_conn()
    row = conn.execute("SELECT doc_id FROM documents WHERE doc_id = ?", [doc_id]).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found.")
    conn.execute("DELETE FROM clauses WHERE doc_id = ?", [doc_id])
    conn.execute("DELETE FROM documents WHERE doc_id = ?", [doc_id])
    return {"status": "deleted", "doc_id": doc_id}


@app.get("/debug/clauses")
def debug_clauses(doc_id: str, user: User = Depends(require_admin)) -> list[dict]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT clause_id, concept_id, subject, clause_type, source_text[:60] FROM clauses WHERE doc_id = ? ORDER BY clause_id",
        [doc_id],
    ).fetchall()
    return [{"clause_id": r[0], "concept_id": r[1], "subject": r[2], "clause_type": r[3], "text": r[4]} for r in rows]


@app.get("/debug/clause/{clause_id:path}")
def debug_clause_full(clause_id: str, user: User = Depends(require_admin)) -> dict:
    conn = get_conn()
    row = conn.execute(
        "SELECT clause_id, concept_id, source_text FROM clauses WHERE clause_id = ?",
        [clause_id],
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Clause not found.")
    return {"clause_id": row[0], "concept_id": row[1], "source_text": row[2]}


@app.post("/connectors/{name}/sync")
def connector_sync(name: str, user: User = Depends(require_admin)) -> dict[str, Any]:
    from truthguard.connectors.sync import build_connectors

    if not config.ENABLE_CONNECTORS:
        raise HTTPException(status_code=409, detail="Connectors are switched off on this server.")
    connector = build_connectors().get(name)
    if connector is None:
        raise HTTPException(status_code=409, detail="This connector is not connected yet.")
    conn = get_conn()
    doc_ids = connector.sync(conn)
    cur = conn.cursor()
    return {"status": "ok", "doc_ids": doc_ids, "files": [_doc_summary(cur, d) for d in doc_ids]}


@app.get("/connectors")
def connector_status(user: User = Depends(require_admin)) -> list[dict[str, Any]]:
    """Folder, SharePoint and Email cards: switched on, connected, and the last sync result."""
    from truthguard.connectors.sync import build_connectors

    connected = build_connectors() if config.ENABLE_CONNECTORS else {}
    state = {r[0]: r for r in get_conn().cursor().execute(
        "SELECT connector, cursor, last_run_at, last_status FROM connector_state"
    ).fetchall()}
    return [
        {
            "connector": name,
            "enabled": config.ENABLE_CONNECTORS,
            "connected": name in connected,
            "location": config.INBOX_DIR if name == "folder" else None,
            "last_run_at": str(state[name][2]) if name in state and state[name][2] else None,
            "last_status": state[name][3] if name in state else None,
        }
        for name in ("sharepoint", "email", "folder")
    ]
