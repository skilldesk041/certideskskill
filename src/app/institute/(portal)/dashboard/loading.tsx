export default function DashboardLoading() {
  return (
    <div aria-busy="true" className="space-y-4">
      <p role="status" className="text-muted text-sm">
        Loading institute dashboard…
      </p>
      <div aria-hidden="true" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="bg-surface border-border h-28 animate-pulse rounded-2xl border motion-reduce:animate-none"
          />
        ))}
      </div>
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <div
            key={index}
            className="bg-surface border-border h-56 animate-pulse rounded-2xl border motion-reduce:animate-none"
          />
        ))}
      </div>
    </div>
  );
}
