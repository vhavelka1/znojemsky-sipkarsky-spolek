export type RevisionSchedulerOptions = {
  verify: () => Promise<void>;
  random?: () => number;
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
};

/** Schedules lightweight reconciliation, never overlapping checks. */
export function createMatchRevisionScheduler(options: RevisionSchedulerOptions) {
  const random = options.random ?? Math.random;
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;
  let visible = false;
  let stopped = false;
  let inFlight = false;
  let pending = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clear() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  function schedule() {
    clear();
    if (stopped || !visible) return;
    const base = failures === 0 ? 60_000 : Math.min(300_000, 1_000 * 2 ** Math.min(failures - 1, 9));
    const delay = Math.round(base * (0.8 + random() * 0.4));
    timer = setTimer(() => { timer = null; void check(); }, delay);
  }

  async function check() {
    if (stopped || !visible) return;
    clear();
    if (inFlight) { pending = true; return; }
    inFlight = true;
    try {
      await options.verify();
      failures = 0;
    } catch {
      failures++;
    } finally {
      inFlight = false;
      if (stopped || !visible) return;
      if (pending && failures === 0) { pending = false; void check(); }
      else { pending = false; schedule(); }
    }
  }

  return {
    setVisible(value: boolean) {
      if (stopped || value === visible) return;
      visible = value;
      if (value) void check();
      else { pending = false; clear(); }
    },
    reconnect() {
      if (!visible || stopped) return;
      // Repeated reconnect notifications must not bypass a failed request's backoff.
      if (failures > 0 && timer !== null) return;
      void check();
    },
    stop() { stopped = true; pending = false; clear(); },
  };
}
