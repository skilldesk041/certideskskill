export default function SuWebsiteInquiriesLoading() {
  return (
    <div
      className="animate-pulse space-y-6"
      aria-busy="true"
      aria-label="Loading website inquiries"
    >
      <div className="space-y-2">
        <div className="bg-border/70 h-7 w-48 rounded-lg" />
        <div className="bg-border/50 h-4 w-80 max-w-full rounded-md" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="bg-border/50 h-10 w-80 max-w-full rounded-xl" />
        <div className="bg-border/50 h-8 w-24 rounded-lg" />
      </div>

      <div className="space-y-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="border-border bg-background space-y-3 rounded-xl border p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="bg-border/60 h-9 w-9 rounded-lg" />
                <div className="space-y-1.5">
                  <div className="bg-border/70 h-4 w-36 rounded" />
                  <div className="bg-border/50 h-3 w-52 max-w-[60vw] rounded" />
                </div>
              </div>
              <div className="bg-border/60 h-6 w-20 rounded-xl" />
            </div>
            <div className="bg-border/40 h-16 w-full rounded-xl" />
            <div className="flex justify-end gap-2">
              <div className="bg-border/50 h-8 w-32 rounded-md" />
              <div className="bg-border/50 h-8 w-28 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
