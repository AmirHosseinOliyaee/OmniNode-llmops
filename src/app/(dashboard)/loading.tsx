/**
 * Dashboard route-group loading boundary. Mirrors the Precision Canvas shell
 * frame so navigation between routes never flashes a blank canvas.
 */
export default function DashboardLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading dashboard route">
      <div className="h-7 w-56 rounded bg-surface-subtle" />
      <div className="grid gap-px overflow-hidden rounded-lg border border-hairline bg-hairline sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-[132px] bg-surface" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="h-[420px] rounded-lg border border-hairline bg-surface xl:col-span-8" />
        <div className="h-[420px] rounded-lg border border-hairline bg-surface xl:col-span-4" />
        <div className="h-64 rounded-lg border border-hairline bg-surface xl:col-span-12" />
      </div>
    </div>
  );
}
