"""Read models for the web app, plus the streaming /ask.

Everything here respects the user's access levels: a clause or document the user may
not see is never returned (AGENTS.md hard rule 4).
"""
from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from datetime import date
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from truthguard.contracts import TGState, User
from truthguard.db.conn import get_conn

log = logging.getLogger("truthguard.api")

STEPS = ["retrieve", "synthesize", "critic", "resolve"]


class AskRequest(BaseModel):
    question: str
    as_of: date | None = None


def _levels(user: User) -> list[str]:
    # A placeholder that matches nothing keeps "IN (...)" valid for users without access.
    return user.access_levels or ["__none__"]


def _ph(values: list[Any]) -> str:
    return ",".join("?" * len(values))


def _iso(d: Any) -> str | None:
    return d.isoformat() if d else None


def superseded_pairs(cur: Any, levels: list[str]) -> list[dict[str, Any]]:
    """(older circular, newer circular) pairs linked by an explicit supersedes reference."""
    rows = cur.execute(
        f"""SELECT o.doc_id, od.title, n.doc_id, nd.title, max(coalesce(n.effective_date, nd.issued_date))
            FROM clauses n
            JOIN clauses o ON n.supersedes = o.clause_id
            JOIN documents od ON od.doc_id = o.doc_id
            JOIN documents nd ON nd.doc_id = n.doc_id
            WHERE o.doc_id <> n.doc_id
              AND o.access_level IN ({_ph(levels)}) AND n.access_level IN ({_ph(levels)})
            GROUP BY o.doc_id, od.title, n.doc_id, nd.title
            ORDER BY 5 DESC NULLS LAST""",
        levels + levels,
    ).fetchall()
    return [
        {"old_doc": r[0], "old_title": r[1], "new_doc": r[2], "new_title": r[3], "since": _iso(r[4])}
        for r in rows
    ]


def visible_conflict_count(cur: Any, levels: list[str]) -> int:
    return cur.execute(
        f"""SELECT count(*) FROM conflicts cf
            JOIN clauses a ON a.clause_id = cf.clause_a
            JOIN clauses b ON b.clause_id = cf.clause_b
            WHERE a.status = 'active' AND b.status = 'active'
              AND a.access_level IN ({_ph(levels)}) AND b.access_level IN ({_ph(levels)})""",
        levels + levels,
    ).fetchone()[0]


def ask_response(final: TGState) -> dict[str, Any]:
    """Verdict plus everything the answer view shows: sources, lineage and the full trace."""
    verdict = final.verdict
    assert verdict is not None
    cur = get_conn().cursor()
    family = final.retrieval.family if final.retrieval else []
    candidates = final.retrieval.candidates if final.retrieval else []
    known = {rc.clause.clause_id: rc.clause for rc in family + candidates}

    winners = set(verdict.applies)
    losers = {cid for d in verdict.decisions for cid in d.losers} - winners
    doc_ids = {c.doc_id for c in known.values()}
    titles = (
        dict(cur.execute(f"SELECT doc_id, title FROM documents WHERE doc_id IN ({_ph(list(doc_ids))})",
                         list(doc_ids)).fetchall())
        if doc_ids else {}
    )

    sources = []
    for cid in verdict.shown_sources:
        c = known.get(cid)
        if c is None:  # shown sources always come from retrieval, which is permission-filtered
            continue
        sources.append({
            "clause_id": cid, "source_text": c.source_text, "text_en": c.text_en, "doc_id": c.doc_id,
            "doc_title": titles.get(c.doc_id), "effective_date": _iso(c.effective_date),
            "issuer": c.issuer, "scope": c.scope, "value_text": c.value_text,
            "role": "applies" if cid in winners else "superseded" if cid in losers else "source",
        })

    # Lineage: one entry per circular in the rule's family, oldest first.
    by_doc: dict[str, dict[str, Any]] = {}
    for c in family:
        entry = by_doc.setdefault(c.clause.doc_id, {
            "doc_id": c.clause.doc_id, "title": titles.get(c.clause.doc_id), "date": None,
            "value_text": None, "status": "related",
        })
        d = c.clause.effective_date
        if d and (entry["date"] is None or d.isoformat() < entry["date"]):
            entry["date"] = d.isoformat()
        cid = c.clause.clause_id
        if cid in winners:
            entry["status"] = "in_force"
            entry["value_text"] = c.clause.value_text
        elif cid in losers and entry["status"] != "in_force":
            entry["status"] = "superseded"
            entry["value_text"] = entry["value_text"] or c.clause.value_text
    lineage = sorted(by_doc.values(), key=lambda e: e["date"] or "9999")

    return {
        "verdict": verdict.model_dump(mode="json"),
        "shown_sources": sources,
        "lineage": lineage,
        "concept_id": final.retrieval.concept_id if final.retrieval else None,
        "trace": final.model_dump(mode="json", exclude={"user"}),
    }


def _step_summary(step: str, state: dict[str, Any]) -> dict[str, Any]:
    if step == "retrieve":
        r = state.get("retrieval") or {}
        return {"passages": len(r.get("candidates") or []), "versions": len(r.get("family") or [])}
    if step == "synthesize":
        return {"claims": len((state.get("draft") or {}).get("claims") or [])}
    if step == "critic":
        return {"findings": len(state.get("findings") or [])}
    return {"status": (state.get("verdict") or {}).get("status")}


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def build_router(get_current_user: Any) -> APIRouter:
    router = APIRouter()

    @router.post("/ask")
    def ask(body: AskRequest, user: User = Depends(get_current_user)) -> dict[str, Any]:
        if not user.access_levels:
            raise HTTPException(status_code=403, detail="Your account has no document access level. Ask an admin.")
        from truthguard.config import ensure_dirs
        from truthguard.pipeline.graph import get_graph

        ensure_dirs()
        state = TGState(question=body.question, user=user, as_of=body.as_of).model_dump()
        return ask_response(TGState.model_validate(get_graph().invoke(state)))

    @router.post("/ask/stream")
    def ask_stream(body: AskRequest, user: User = Depends(get_current_user)) -> StreamingResponse:
        """Server-sent events: one 'step' event as each pipeline node really finishes, then 'result'."""
        if not user.access_levels:
            raise HTTPException(status_code=403, detail="Your account has no document access level. Ask an admin.")
        from truthguard.config import ensure_dirs
        from truthguard.pipeline.graph import get_graph

        ensure_dirs()

        def events() -> Iterator[str]:
            state = TGState(question=body.question, user=user, as_of=body.as_of).model_dump()
            yield _sse("step", {"step": "retrieve", "state": "running"})
            try:
                for update in get_graph().stream(state, stream_mode="updates"):
                    for node, new_state in update.items():
                        state = new_state
                        yield _sse("step", {"step": node, "state": "done", "summary": _step_summary(node, state)})
                        if node == "retrieve" and not (state.get("retrieval") or {}).get("family"):
                            # The graph skips drafting and the Critic when nothing was found.
                            for skipped in ("synthesize", "critic"):
                                yield _sse("step", {"step": skipped, "state": "skipped"})
                            yield _sse("step", {"step": "resolve", "state": "running"})
                        elif node != "resolve":
                            yield _sse("step", {"step": STEPS[STEPS.index(node) + 1], "state": "running"})
                yield _sse("result", ask_response(TGState.model_validate(state)))
            except Exception:
                log.exception("ask/stream failed")
                yield _sse("error", {"detail": "The answer could not be completed. Please try again."})

        return StreamingResponse(
            events(), media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @router.get("/overview")
    def overview(user: User = Depends(get_current_user)) -> dict[str, Any]:
        cur = get_conn().cursor()
        lv = _levels(user)
        recent = cur.execute(
            "SELECT log_id, question, status, asked_at FROM audit_log WHERE user_id = ? "
            "ORDER BY asked_at DESC LIMIT 8",
            [user.user_id],
        ).fetchall()
        return {
            "circulars": cur.execute(
                f"SELECT count(*) FROM documents WHERE NOT coalesce(injection_flag, FALSE) "
                f"AND access_level IN ({_ph(lv)})", lv,
            ).fetchone()[0],
            "conflicts": visible_conflict_count(cur, lv),
            "review_open": cur.execute(
                "SELECT count(*) FROM review_queue WHERE resolved_at IS NULL"
            ).fetchone()[0] if user.role == "admin" else None,
            "answered_this_week": cur.execute(
                "SELECT count(*) FROM audit_log WHERE asked_at >= current_timestamp - INTERVAL 7 DAY"
            ).fetchone()[0],
            "recently_superseded": superseded_pairs(cur, lv)[:6],
            "recent_questions": [
                {"log_id": r[0], "question": r[1], "status": r[2], "asked_at": _iso(r[3])} for r in recent
            ],
        }

    @router.get("/circulars")
    def circulars(user: User = Depends(get_current_user)) -> list[dict[str, Any]]:
        cur = get_conn().cursor()
        lv = _levels(user)
        rows = cur.execute(
            f"""SELECT d.doc_id, d.title, d.issued_date, d.issuer, d.language, d.access_level,
                       d.doc_type, d.origin, d.ingested_at, d.translation_of, count(c.clause_id)
                FROM documents d LEFT JOIN clauses c ON c.doc_id = d.doc_id
                WHERE NOT coalesce(d.injection_flag, FALSE) AND d.access_level IN ({_ph(lv)})
                GROUP BY ALL ORDER BY d.issued_date DESC NULLS LAST, d.doc_id""",
            lv,
        ).fetchall()
        pairs = superseded_pairs(cur, lv)
        return [
            {
                "doc_id": r[0], "title": r[1], "issued_date": _iso(r[2]), "issuer": r[3],
                "language": r[4], "access_level": r[5], "doc_type": r[6], "origin": r[7],
                "ingested_at": _iso(r[8]), "translation_of": r[9], "clause_count": r[10],
                "superseded_by": [p["new_doc"] for p in pairs if p["old_doc"] == r[0]],
                "supersedes": [p["old_doc"] for p in pairs if p["new_doc"] == r[0]],
            }
            for r in rows
        ]

    @router.get("/topics")
    def topics(user: User = Depends(get_current_user)) -> list[dict[str, Any]]:
        lv = _levels(user)
        rows = get_conn().cursor().execute(
            f"""SELECT k.concept_id, k.label, count(*) FROM clauses c JOIN concepts k ON k.concept_id = c.concept_id
                WHERE c.status = 'active' AND c.access_level IN ({_ph(lv)})
                GROUP BY ALL ORDER BY 3 DESC""",
            lv,
        ).fetchall()
        return [{"concept_id": r[0], "label": r[1], "clauses": r[2]} for r in rows]

    @router.get("/documents/{doc_id}/original")
    def original(doc_id: str, user: User = Depends(get_current_user)) -> FileResponse:
        row = get_conn().cursor().execute(
            "SELECT source_path, access_level FROM documents WHERE doc_id = ?", [doc_id]
        ).fetchone()
        if not row or row[1] not in user.access_levels:
            raise HTTPException(status_code=404, detail="Circular not found.")
        path = Path(row[0] or "")
        if not path.is_file():
            raise HTTPException(status_code=410, detail="The original file is no longer stored on the server.")
        media = {".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8"}.get(path.suffix.lower())
        return FileResponse(path, media_type=media or "application/octet-stream")

    @router.get("/clauses/{clause_id:path}/page")
    def clause_page(clause_id: str, user: User = Depends(get_current_user)) -> dict[str, Any]:
        """The clause text, and the page of the original PDF where it starts (None for text files)."""
        row = get_conn().cursor().execute(
            "SELECT c.source_text, c.access_level, d.source_path FROM clauses c "
            "JOIN documents d ON d.doc_id = c.doc_id WHERE c.clause_id = ?",
            [clause_id],
        ).fetchone()
        if not row or row[1] not in user.access_levels:
            raise HTTPException(status_code=404, detail="Clause not found.")
        path = Path(row[2] or "")
        if path.suffix.lower() != ".pdf" or not path.is_file():
            return {"page": None, "text": row[0]}
        import pdfplumber  # type: ignore

        needle = " ".join(row[0].split())[:60]
        with pdfplumber.open(path) as pdf:
            for i, page in enumerate(pdf.pages, start=1):
                if needle in " ".join((page.extract_text() or "").split()):
                    return {"page": i, "text": row[0]}
        return {"page": None, "text": row[0]}

    return router
