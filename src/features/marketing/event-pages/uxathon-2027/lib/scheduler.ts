import { spring, type SpringOptions } from "./spring";

/** Timers + springs owned by one effect, all cancelled together on cleanup. */
export function scheduler() {
  const timers = new Set<number>();
  const stops = new Set<() => void>();
  let dead = false;
  return {
    after(ms: number, fn: () => void) {
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!dead) fn();
      }, ms);
      timers.add(id);
    },
    spring(from: number, to: number, f: (x: number) => void, opts?: SpringOptions) {
      if (dead) return () => {};
      const stop = spring(from, to, f, opts);
      stops.add(stop);
      return stop;
    },
    dispose() {
      dead = true;
      timers.forEach(clearTimeout);
      stops.forEach((s) => s());
    },
  };
}
