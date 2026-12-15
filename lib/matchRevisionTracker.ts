export type MatchRevisionEvent<T> = { revision: string; data: T };

/** Monotone per-audience sequence. Gaps must be filled before later data is applied. */
export function createMatchRevisionTracker<T>(initialRevision: string, apply: (data: T) => void, onGap: () => void) {
  let current = parseRevision(initialRevision);
  const pending = new Map<bigint, T>();
  let gapReported = false;

  function flush() {
    while (pending.has(current + BigInt(1))) {
      const next = current + BigInt(1);
      const data = pending.get(next)!;
      apply(data);
      pending.delete(next);
      current = next;
    }
    if (pending.size === 0) gapReported = false;
    else if (!gapReported) { gapReported = true; onGap(); }
  }

  return {
    accept(event: MatchRevisionEvent<T>) {
      const revision = parseRevision(event.revision);
      if (revision <= current || pending.has(revision)) return;
      // An unbounded buffer makes a bad stream a memory denial of service.
      if (pending.size >= 256) { pending.clear(); gapReported = true; onGap(); return; }
      pending.set(revision, event.data);
      flush();
    },
    revision() { return current.toString(); },
  };
}

function parseRevision(value: string): bigint {
  if (!/^(0|[1-9]\d{0,18})$/.test(value)) throw new Error("Invalid match revision");
  const revision = BigInt(value);
  if (revision > BigInt("9223372036854775807")) throw new Error("Invalid match revision");
  return revision;
}
