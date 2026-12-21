export default function MembersLoading() {
  return (
    <div className="mx-auto max-w-[1200px] px-5 py-10 md:px-6 md:py-14" aria-busy="true" aria-label="Loading board members">
      <div className="mb-10 space-y-5">
        <div className="h-4 w-48 animate-pulse rounded bg-muted" />
        <div className="h-12 w-64 animate-pulse rounded bg-muted" />
        <div className="h-5 w-full max-w-xl animate-pulse rounded bg-muted" />
      </div>
      <div className="border-t-2 border-rule">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-16 animate-pulse border-b border-border bg-muted/40" />
        ))}
      </div>
    </div>
  )
}
