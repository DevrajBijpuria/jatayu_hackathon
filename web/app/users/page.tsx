"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Copy, KeyRound, Loader2, Search, UserPlus } from "lucide-react";
import PageHeader from "@/components/page-header";
import {
  createUser,
  getAdminAudit,
  listUsers,
  resetPassword,
  updateUser,
  type AdminAuditEntry,
  type PasswordIssued,
  type TGUser,
} from "@/lib/api";
import { ACCESS_GROUPS, levelOfGroup } from "@/lib/access";
import { formatDateTime } from "@/lib/format";
import { useUser } from "@/lib/user-context";

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, button")?.focus();
    return () => prev?.focus();
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-nav/50 px-4" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className="card w-full max-w-md space-y-4 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2 id="modal-title" className="text-lg font-semibold text-fg">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function PasswordReveal({ email, issued, onClose }: { email: string; issued: PasswordIssued; onClose: () => void }) {
  const t = useTranslations("users");
  const [copied, setCopied] = useState(false);
  return (
    <Modal title={issued.email_sent ? t("emailSentTitle") : t("tempTitle")} onClose={onClose}>
      {issued.email_sent ? (
        <p className="text-sm text-subtle">{t("emailSent", { email })}</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-subtle">{t("giveTo", { email })}</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 select-all rounded-lg border border-line bg-bg px-3 py-2 font-mono text-base text-fg">
              {issued.temporary_password}
            </code>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(issued.temporary_password ?? "");
                setCopied(true);
              }}
              className="btn-primary"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
          <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{t("shownOnce")}</p>
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="btn-secondary">{t("done")}</button>
      </div>
    </Modal>
  );
}

function NewUserDialog({ onCancel, onCreated }: { onCancel: () => void; onCreated: (u: TGUser, issued: PasswordIssued) => void }) {
  const t = useTranslations("users");
  const ta = useTranslations("access");
  const { authHeaders } = useUser();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [group, setGroup] = useState("tg-employees");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await createUser({ name, email, access_group: group }, authHeaders());
      onCreated(res.user, res);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : t("createFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={t("newUser")} onClose={onCancel}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="nu-name" className="label">{t("fullName")}</label>
          <input id="nu-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="nu-email" className="label">{t("email")}</label>
          <input id="nu-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <fieldset className="space-y-2">
          <legend className="label">{t("accessLevel")}</legend>
          {ACCESS_GROUPS.map((a) => (
            <label key={a.group} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 ${group === a.group ? "border-accent bg-accent-soft" : "border-line"}`}>
              <input type="radio" name="access" className="mt-1 accent-[rgb(var(--accent))]" checked={group === a.group} onChange={() => setGroup(a.group)} />
              <span>
                <span className="block text-sm font-medium text-fg">{ta(a.level)}</span>
                <span className="block text-xs text-subtle">{t(`canSee.${a.level}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-secondary">{t("cancel")}</button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {t("create")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function UsersPage() {
  const t = useTranslations("users");
  const tp = useTranslations("pages");
  const ta = useTranslations("access");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { authHeaders, isAdmin, me, ready } = useUser();
  const [users, setUsers] = useState<TGUser[] | null>(null);
  const [audit, setAudit] = useState<AdminAuditEntry[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{ email: string; issued: PasswordIssued } | null>(null);

  function reload(q = search) {
    Promise.all([listUsers(q, authHeaders()), getAdminAudit(authHeaders())])
      .then(([u, a]) => {
        setUsers(u);
        setAudit(a);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : tc("loadError")));
  }

  useEffect(() => {
    if (!ready || !isAdmin) return;
    const timer = setTimeout(() => reload(search), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, ready, isAdmin]);

  if (ready && !isAdmin) return <p className="card p-6 text-sm text-subtle">{tc("adminOnly")}</p>;

  async function change(u: TGUser, body: Parameters<typeof updateUser>[1], confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(u.id);
    setError(null);
    try {
      await updateUser(u.id, body, authHeaders());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("changeFailed"));
    } finally {
      setBusy(null);
      reload();
    }
  }

  function onAccessChange(u: TGUser, group: string) {
    const from = levelOfGroup(u.access_group);
    const to = levelOfGroup(group);
    const rank = (g: string | null) => ACCESS_GROUPS.findIndex((a) => a.group === g);
    const reduced = rank(group) < rank(u.access_group);
    // Every access change is confirmed; reductions also sign the person out everywhere.
    const msg = t("confirmAccess", { email: u.email, from: from ? ta(from) : ta("none"), to: to ? ta(to) : ta("none") });
    change(u, { access_group: group }, reduced ? `${msg}\n\n${t("signedOutNote")}` : msg);
  }

  async function reset(u: TGUser) {
    if (!window.confirm(t("confirmReset", { email: u.email }))) return;
    setBusy(u.id);
    setError(null);
    try {
      setRevealed({ email: u.email, issued: await resetPassword(u.id, authHeaders()) });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("changeFailed"));
    } finally {
      setBusy(null);
      reload();
    }
  }

  return (
    <>
      <PageHeader
        title={tp("users.title")}
        description={tp("users.description")}
        actions={
          <button type="button" onClick={() => setCreating(true)} className="btn-primary">
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {t("newUser")}
          </button>
        }
      />

      <div className="card mb-6 p-4">
        <label htmlFor="user-search" className="label">{tc("search")}</label>
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
          <input id="user-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("searchPlaceholder")} className="input pl-9" />
        </div>
      </div>

      {error && <p role="alert" className="card mb-4 border-bad/40 bg-bad-soft p-4 text-sm text-bad">{error}</p>}
      {!users && !error && <p className="text-sm text-subtle">{tc("loading")}</p>}

      {users && (
        <div className="card mb-8 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem]">
              <caption className="sr-only">{tp("users.title")}</caption>
              <thead className="border-b border-line bg-muted/60">
                <tr>
                  <th scope="col" className="th">{t("person")}</th>
                  <th scope="col" className="th">{t("accessLevel")}</th>
                  <th scope="col" className="th">{t("admin")}</th>
                  <th scope="col" className="th">{t("status")}</th>
                  <th scope="col" className="th"><span className="sr-only">{t("actionsCol")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {users.length === 0 && (
                  <tr><td colSpan={5} className="td text-center text-subtle">{t("none")}</td></tr>
                )}
                {users.map((u) => {
                  const self = u.id === me?.user_id;
                  const level = levelOfGroup(u.access_group);
                  return (
                    <tr key={u.id} className={u.enabled ? "" : "bg-muted/40"}>
                      <td className="td">
                        <p className="font-medium text-fg">
                          {u.name} {self && <span className="text-xs font-normal text-subtle">({t("you")})</span>}
                        </p>
                        <p className="text-xs text-subtle">{u.email}</p>
                      </td>
                      <td className="td">
                        <select
                          value={u.access_group ?? ""}
                          disabled={busy === u.id}
                          onChange={(e) => onAccessChange(u, e.target.value)}
                          className="input w-auto py-1"
                          aria-label={t("accessFor", { name: u.name })}
                        >
                          {!u.access_group && <option value="">{ta("none")}</option>}
                          {ACCESS_GROUPS.map((a) => <option key={a.group} value={a.group}>{ta(a.level)}</option>)}
                        </select>
                        <p className="mt-1 text-xs text-subtle">{level ? t(`canSee.${level}`) : t("canSee.none")}</p>
                      </td>
                      <td className="td">
                        <label className="inline-flex items-center gap-2 text-sm text-fg" title={self ? t("cannotSelfAdmin") : undefined}>
                          <input
                            type="checkbox"
                            checked={u.is_admin}
                            disabled={busy === u.id || (self && u.is_admin)}
                            onChange={(e) => change(u, { is_admin: e.target.checked }, e.target.checked ? undefined : t("confirmRemoveAdmin", { email: u.email }))}
                            className="h-4 w-4 accent-[rgb(var(--accent))]"
                          />
                          {t("admin")}
                        </label>
                      </td>
                      <td className="td">
                        <button
                          type="button"
                          disabled={busy === u.id || self}
                          title={self ? t("cannotSelfDisable") : undefined}
                          onClick={() => change(u, { enabled: !u.enabled }, u.enabled ? t("confirmDisable", { email: u.email }) : undefined)}
                          className={`badge disabled:cursor-not-allowed ${u.enabled ? "bg-ok-soft text-ok" : "bg-muted text-subtle"}`}
                          aria-label={t(u.enabled ? "disableFor" : "enableFor", { name: u.name })}
                        >
                          {u.enabled ? t("enabled") : t("disabled")}
                        </button>
                      </td>
                      <td className="td text-right">
                        <button
                          type="button"
                          onClick={() => reset(u)}
                          disabled={busy === u.id || !u.enabled}
                          title={!u.enabled ? t("resetDisabledHint") : undefined}
                          className="btn-ghost text-sm"
                        >
                          <KeyRound className="h-4 w-4" aria-hidden="true" />
                          {t("resetPassword")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <section aria-labelledby="activity-title">
        <h2 id="activity-title" className="mb-3 text-lg font-semibold text-fg">{t("activity")}</h2>
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem]">
              <thead className="border-b border-line bg-muted/60">
                <tr>
                  <th scope="col" className="th">{t("when")}</th>
                  <th scope="col" className="th">{t("who")}</th>
                  <th scope="col" className="th">{t("action")}</th>
                  <th scope="col" className="th">{t("user")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {audit.length === 0 && <tr><td colSpan={4} className="td text-center text-subtle">{t("noActivity")}</td></tr>}
                {audit.map((e) => (
                  <tr key={e.audit_id}>
                    <td className="td whitespace-nowrap text-subtle">{formatDateTime(e.acted_at, locale)}</td>
                    <td className="td">{e.actor_name ?? e.actor_id}</td>
                    <td className="td font-medium">
                      {t(`actions.${e.action}`)}
                      {e.ends_sessions && <span className="ml-2 text-xs font-normal text-warn">· {t("sessionsEnded")}</span>}
                    </td>
                    <td className="td text-subtle">{e.target_email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {creating && (
        <NewUserDialog
          onCancel={() => setCreating(false)}
          onCreated={(u, issued) => {
            setCreating(false);
            setRevealed({ email: u.email, issued });
            reload();
          }}
        />
      )}
      {revealed && <PasswordReveal email={revealed.email} issued={revealed.issued} onClose={() => setRevealed(null)} />}
    </>
  );
}
