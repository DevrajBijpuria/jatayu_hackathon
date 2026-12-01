export function formatDate(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatDateTime(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** Wrap every case-insensitive occurrence of `needle` in `text` with <mark>. */
export function splitHighlight(text: string, needle: string | null | undefined): { part: string; hit: boolean }[] {
  if (!needle || needle.length < 2) return [{ part: text, hit: false }];
  const lower = text.toLowerCase();
  const n = needle.toLowerCase();
  const out: { part: string; hit: boolean }[] = [];
  let i = 0;
  for (let at = lower.indexOf(n); at >= 0; at = lower.indexOf(n, i)) {
    if (at > i) out.push({ part: text.slice(i, at), hit: false });
    out.push({ part: text.slice(at, at + n.length), hit: true });
    i = at + n.length;
  }
  if (i < text.length) out.push({ part: text.slice(i), hit: false });
  return out;
}
