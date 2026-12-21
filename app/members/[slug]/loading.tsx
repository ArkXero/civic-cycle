export default function MemberLoading() {
  return (
    <div className="mx-auto max-w-4xl px-5 py-10 md:px-6 md:py-14" aria-busy="true" aria-label="Loading voting record">
      <div className="mb-12 space-y-5">
        <div className="h-4 w-56 animate-pulse rounded bg-muted" />
        <div className="h-12 w-2/3 animate-pulse rounded bg-muted" />
        <div className="h-20 animate-pulse rounded bg-muted/60" />
      </div>
      <div className="border-t-2 border-rule">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse border-b border-border bg-muted/40" />
        ))}
      </div>
    </div>
  )
}
