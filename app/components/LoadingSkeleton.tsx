export function SkeletonCard() {
  return (
    <div className="card p-4 animate-shimmer">
      <div className="mb-2 flex gap-2">
        <div className="h-5 w-24 rounded-full bg-obsidian-600"></div>
        <div className="h-5 w-32 rounded-full bg-obsidian-600"></div>
      </div>
      <div className="mb-2 h-6 w-3/4 rounded bg-obsidian-600"></div>
      <div className="mb-3 h-4 w-full rounded bg-obsidian-700"></div>
      <div className="mb-3 h-4 w-5/6 rounded bg-obsidian-700"></div>
      <div className="mt-4 flex gap-2">
        <div className="h-9 w-20 rounded-md bg-obsidian-600"></div>
        <div className="h-9 w-20 rounded-md bg-obsidian-600"></div>
      </div>
    </div>
  );
}

export function SkeletonList({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

export function SkeletonPage() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 space-y-6">
      <div className="animate-shimmer">
        <div className="mb-2 h-4 w-24 rounded bg-obsidian-600"></div>
        <div className="mb-4 h-8 w-64 rounded bg-obsidian-600"></div>
        <div className="h-4 w-full max-w-96 rounded bg-obsidian-700"></div>
      </div>
      <SkeletonList count={4} />
    </div>
  );
}
