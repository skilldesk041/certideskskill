/**
 * Visible PREVIEW ENVIRONMENT indicator rendered strictly on Vercel Preview deployments.
 * Invisible on production and local development.
 */
export function PreviewBanner() {
  const vercelEnv = process.env.VERCEL_ENV || process.env.NEXT_PUBLIC_VERCEL_ENV || "";
  if (vercelEnv !== "preview") return null;

  const branch = process.env.VERCEL_GIT_COMMIT_REF || "preview";
  return (
    <div
      role="status"
      aria-label="Preview environment notice"
      className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-2 border-b border-amber-500/40 bg-amber-500 px-3 py-1 text-center text-xs font-semibold text-slate-950"
    >
      <span>PREVIEW ENVIRONMENT</span>
      <span className="font-mono text-[11px] opacity-85">({branch})</span>
      <span className="font-normal opacity-90">
        — Testing build only. Real calls &amp; live payments disabled.
      </span>
    </div>
  );
}
