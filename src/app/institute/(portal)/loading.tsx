export default function InstitutePortalLoading() {
  return (
    <div className="animate-pulse space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="bg-border/70 h-7 w-48 rounded-lg" />
        <div className="bg-border/70 h-9 w-28 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="bg-border/60 h-24 rounded-2xl" />
        ))}
      </div>
      <div className="bg-border/60 h-72 rounded-2xl" />
    </div>
  );
}
