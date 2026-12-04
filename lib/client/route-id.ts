// Browser only. When a cached service-worker shell for another lesson is served, useParams() can be
// empty or stale. The address bar is the source of truth, so prefer its [id] segment on mismatch.

export function resolveRouteId(section: "lesson" | "tutor" | "flashcards", paramId: string | undefined): string | undefined {
  let fromPath: string | undefined;
  if (typeof window !== "undefined") {
    const m = window.location.pathname.match(new RegExp(`^/${section}/([^/]+)/?$`));
    if (m) {
      try {
        fromPath = decodeURIComponent(m[1]);
      } catch {
        fromPath = m[1];
      }
    }
  }
  let fromParam: string | undefined;
  if (paramId) {
    try {
      fromParam = decodeURIComponent(paramId);
    } catch {
      fromParam = paramId;
    }
  }
  if (!fromParam) return fromPath;
  if (fromPath && fromPath !== fromParam) return fromPath;
  return fromParam;
}
