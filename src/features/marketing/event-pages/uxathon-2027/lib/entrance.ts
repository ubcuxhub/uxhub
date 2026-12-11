// The nav's entrance is timed from the hero's, as in the prototype (nav starts 500ms after the hero).
let startedAt: number | null = null;
const waiting = new Set<(startedAt: number) => void>();

/** Called by the hero entrance when it starts. */
export function markHeroEntrance() {
  startedAt = performance.now();
  waiting.forEach((f) => f(startedAt!));
  waiting.clear();
}

/** Runs `f` with the hero's start time, now or once the hero starts. Returns an unsubscribe. */
export function onHeroEntrance(f: (startedAt: number) => void) {
  if (startedAt !== null) {
    f(startedAt);
    return () => {};
  }
  waiting.add(f);
  return () => {
    waiting.delete(f);
  };
}
