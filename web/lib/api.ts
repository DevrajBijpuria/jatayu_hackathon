"use client";

export type AuthHeaders =
  | { Authorization: string }
  | { "X-User": string };

const SSO = process.env.NEXT_PUBLIC_ENABLE_SSO === "true";

export class ApiError extends Error {
  constructor(public status: number, public detail: string) {
    super(detail);
  }
}

async function failure(res: Response): Promise<never> {
  // Token rejected (expired, or an admin ended this session): sign in again.
  if (res.status === 401 && SSO) window.location.href = "/login?reason=expired";
  const text = await res.text().catch(() => "");
  let detail = text;
  try {
    detail = JSON.parse(text).detail ?? text;
  } catch {}
  throw new ApiError(res.status, detail);
}

async function apiFetch<T>(path: string, auth: AuthHeaders, opts: RequestInit = {}): Promise<T> {
  const isForm = opts.body instanceof FormData;
  const res = await fetch(`/api/tg${path}`, {
    ...opts,
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      ...auth,
      ...(opts.headers as Record<string, string> | undefined),
    },
  });
  if (!res.ok) return failure(res);
  return res.json() as Promise<T>;
}

// ── Ask ───────────────────────────────────────────────────────────────────────

export type VerdictStatus = "SUPPORTED" | "CONFLICT_RESOLVED" | "RESOLVED_BY_SCOPE" | "UNRESOLVED";

export interface Decision {
  winner: string | null;
  losers: string[];
  rule: string;
  explanation: string;
}

export interface Verdict {
  status: VerdictStatus;
  answer_text: string;
  applies: string[];
  shown_sources: string[];
  decisions: Decision[];
  review_item_ids: string[];
}

export interface Source {
  clause_id: string;
  source_text: string;
  text_en: string | null;
  doc_id: string;
  doc_title: string | null;
  effective_date: string | null;
  issuer: string | null;
  scope: string;
  value_text: string | null;
  role: "applies" | "superseded" | "source";
}

export interface LineageEntry {
  doc_id: string;
  title: string | null;
  date: string | null;
  value_text: string | null;
  status: "in_force" | "superseded" | "related";
}

export interface AskResponse {
  verdict: Verdict;
  shown_sources: Source[];
  lineage: LineageEntry[];
  concept_id: string | null;
  trace: Record<string, unknown> & {
    question: string;
    rewrites?: string[];
    retrieval?: { candidates: { clause: { clause_id: string } }[]; family: { clause: { clause_id: string } }[] } | null;
    draft?: { claims: { claim_id: string; text: string; clause_ids: string[] }[] } | null;
    findings?: { type: string; clause_ids: string[]; detail: string }[];
  };
}

export type Step = "retrieve" | "synthesize" | "critic" | "resolve";
export type StepEvent = { step: Step; state: "running" | "done" | "skipped"; summary?: Record<string, number | string> };

/** POST /ask/stream: calls onStep as each pipeline step really finishes, resolves with the answer. */
export async function askStream(
  question: string,
  asOf: string | null,
  auth: AuthHeaders,
  onStep: (e: StepEvent) => void,
): Promise<AskResponse> {
  const res = await fetch("/api/tg/ask/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({ question, as_of: asOf }),
  });
  if (!res.ok || !res.body) return failure(res);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "{}");
      if (event === "step") onStep(data as StepEvent);
      else if (event === "result") return data as AskResponse;
      else if (event === "error") throw new ApiError(500, data.detail);
    }
  }
  throw new ApiError(500, "The answer stream ended early.");
}

// ── Overview, circulars, topics ──────────────────────────────────────────────

export interface Overview {
  circulars: number;
  conflicts: number;
  review_open: number | null;
  answered_this_week: number;
  recently_superseded: { old_doc: string; old_title: string | null; new_doc: string; new_title: string | null; since: string | null }[];
  recent_questions: { log_id: string; question: string; status: VerdictStatus; asked_at: string | null }[];
}

export interface Circular {
  doc_id: string;
  title: string | null;
  issued_date: string | null;
  issuer: string | null;
  language: string | null;
  access_level: string;
  doc_type: string | null;
  origin: string | null;
  ingested_at: string | null;
  translation_of: string | null;
  clause_count: number;
  superseded_by: string[];
  supersedes: string[];
}

export interface Topic {
  concept_id: string;
  label: string;
  clauses: number;
}

export const getOverview = (auth: AuthHeaders) => apiFetch<Overview>("/overview", auth);
export const getCirculars = (auth: AuthHeaders) => apiFetch<Circular[]>("/circulars", auth);
export const getTopics = (auth: AuthHeaders) => apiFetch<Topic[]>("/topics", auth);

export async function getOriginal(docId: string, auth: AuthHeaders): Promise<Blob> {
  const res = await fetch(`/api/tg/documents/${encodeURIComponent(docId)}/original`, { headers: auth });
  if (!res.ok) return failure(res);
  return res.blob();
}

export const getClausePage = (clauseId: string, auth: AuthHeaders) =>
  apiFetch<{ page: number | null; text: string }>(`/clauses/${encodeURIComponent(clauseId)}/page`, auth);

export const deleteDocument = (docId: string, auth: AuthHeaders) =>
  apiFetch<{ status: string; doc_id: string }>(`/documents/${encodeURIComponent(docId)}`, auth, { method: "DELETE" });

// ── Conflicts ─────────────────────────────────────────────────────────────────

export interface ConflictSide {
  clause_id: string;
  doc_id: string;
  doc_title: string | null;
  source_text: string;
  value_text: string | null;
  value_num: number | null;
  value_unit: string | null;
  scope: string;
  effective_date: string | null;
  issuer: string | null;
}

export interface Conflict {
  conflict_id: string;
  kind: "value_mismatch" | "nli_contradiction" | string;
  score: number;
  concept_id: string | null;
  topic: string | null;
  a: ConflictSide;
  b: ConflictSide;
  resolution: { status: "resolved" | "by_scope" | "unresolved"; rule: string; winner: string | null; explanation?: string };
}

export const getConflicts = (auth: AuthHeaders) => apiFetch<Conflict[]>("/conflicts", auth);

// ── Review queue ──────────────────────────────────────────────────────────────

export interface ReviewItem {
  item_id: string;
  clause_id: string | null;
  reason: string;
  missing_fields: string | null;
  created_at: string | null;
  clause_text: string | null;
  doc_id: string | null;
  doc_title: string | null;
  concept: { concept_id: string; label: string; clauses: number } | null;
  blocks_conflict: boolean;
}

export const getReviewQueue = (auth: AuthHeaders) => apiFetch<ReviewItem[]>("/review", auth);

export const resolveReviewItem = (itemId: string, body: Record<string, unknown>, auth: AuthHeaders) =>
  apiFetch<{ status: string }>(`/review/${encodeURIComponent(itemId)}`, auth, {
    method: "POST",
    body: JSON.stringify(body),
  });

export const bulkTopics = (
  body: { action: "approve" | "merge"; concept_ids: string[]; target?: string },
  auth: AuthHeaders,
) => apiFetch<{ status: string }>("/review/topics/bulk", auth, { method: "POST", body: JSON.stringify(body) });

// ── Connectors & ingest ──────────────────────────────────────────────────────

export interface ConnectorCard {
  connector: "sharepoint" | "email" | "folder";
  enabled: boolean;
  connected: boolean;
  location: string | null;
  last_run_at: string | null;
  last_status: string | null;
}

export interface IngestFileSummary {
  doc_id: string;
  title: string | null;
  clauses: number;
  conflicts: number;
  needs_review: number;
}

export const getConnectors = (auth: AuthHeaders) => apiFetch<ConnectorCard[]>("/connectors", auth);

export const syncConnector = (name: string, auth: AuthHeaders) =>
  apiFetch<{ status: string; files: IngestFileSummary[] }>(`/connectors/${name}/sync`, auth, { method: "POST" });

export const ingestFiles = (files: File[], accessLevel: string, force: boolean, auth: AuthHeaders) => {
  const form = new FormData();
  files.forEach((f) => form.append("files", f));
  return apiFetch<{ doc_ids: string[]; files: IngestFileSummary[] }>(
    `/ingest?access_level=${accessLevel}&force=${force}`,
    auth,
    { method: "POST", body: form },
  );
};

// ── Users (admin only) ────────────────────────────────────────────────────────

export interface TGUser {
  id: string;
  email: string;
  name: string;
  access_group: string | null;
  is_admin: boolean;
  enabled: boolean;
  created_at: number | null;
}

// temporary_password is present only in the create/reset response, exactly once.
export interface PasswordIssued {
  temporary_password: string | null;
  email_sent: boolean;
}

export interface AdminAuditEntry {
  audit_id: string;
  acted_at: string;
  actor_id: string;
  actor_name: string | null;
  target_id: string;
  target_email: string | null;
  action: string;
  detail: Record<string, unknown>;
  ends_sessions: boolean;
}

export const listUsers = (search: string, auth: AuthHeaders) =>
  apiFetch<TGUser[]>(`/users?search=${encodeURIComponent(search)}`, auth);

export const createUser = (body: { name: string; email: string; access_group: string }, auth: AuthHeaders) =>
  apiFetch<PasswordIssued & { user: TGUser }>("/users", auth, { method: "POST", body: JSON.stringify(body) });

export const updateUser = (
  id: string,
  body: { access_group?: string; is_admin?: boolean; enabled?: boolean },
  auth: AuthHeaders,
) => apiFetch<TGUser>(`/users/${id}`, auth, { method: "PATCH", body: JSON.stringify(body) });

export const resetPassword = (id: string, auth: AuthHeaders) =>
  apiFetch<PasswordIssued>(`/users/${id}/reset-password`, auth, { method: "POST" });

export const getAdminAudit = (auth: AuthHeaders) => apiFetch<AdminAuditEntry[]>("/admin-audit?limit=50", auth);
