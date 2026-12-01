// TruthGuard's own mark: a shield of stacked circulars with a check. Not an EPFO or government emblem.
export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <path d="M16 2.5 4.5 6.8v8.4c0 7.2 4.9 12.4 11.5 14.3 6.6-1.9 11.5-7.1 11.5-14.3V6.8L16 2.5Z" fill="#162E5C" />
      <path d="M16 2.5 4.5 6.8v8.4c0 7.2 4.9 12.4 11.5 14.3 6.6-1.9 11.5-7.1 11.5-14.3V6.8L16 2.5Z"
        fill="none" stroke="#F08C1A" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M10 11h12M10 14.5h8" stroke="#A8B8D6" strokeWidth="1.6" strokeLinecap="round" />
      <path d="m11.5 19.2 3 3 6.2-6.6" fill="none" stroke="#F08C1A" strokeWidth="2.2"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      {!compact && (
        <span className="leading-tight">
          <span className="block text-base font-semibold tracking-tight">TruthGuard</span>
          <span className="block text-xs text-nav-dim">for EPFO</span>
        </span>
      )}
    </span>
  );
}
