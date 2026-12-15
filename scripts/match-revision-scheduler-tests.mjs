import assert from "node:assert/strict";
import test from "node:test";
import { createMatchRevisionScheduler } from "../lib/matchRevisionScheduler.ts";

const flush = () => new Promise((resolve) => setImmediate(resolve));
function clock() {
  let next = 0;
  const timers = new Map();
  return {
    timers,
    setTimer(fn, delay) { const id = ++next; timers.set(id, { fn, delay }); return id; },
    clearTimer(id) { timers.delete(id); },
    fire() { const [id, entry] = timers.entries().next().value; timers.delete(id); entry.fn(); },
  };
}

test("visible pages verify immediately, then after a jittered minute; hidden pages stop", async () => {
  const c = clock(); let checks = 0;
  const s = createMatchRevisionScheduler({ ...c, random: () => 0.5, verify: async () => { checks++; } });
  s.setVisible(true); await flush();
  assert.equal(checks, 1); assert.equal([...c.timers.values()][0].delay, 60_000);
  s.setVisible(false); assert.equal(c.timers.size, 0);
  s.reconnect(); await flush(); assert.equal(checks, 1);
  s.setVisible(true); await flush(); assert.equal(checks, 2);
  s.stop(); assert.equal(c.timers.size, 0);
});

test("failures back off with jitter, reconnect checks are serialized", async () => {
  const c = clock(); let calls = 0; let finish;
  const s = createMatchRevisionScheduler({ ...c, random: () => 0.5, verify: () => {
    calls++;
    if (calls <= 2) return Promise.reject(new Error("offline"));
    return new Promise((resolve) => { finish = resolve; });
  } });
  s.setVisible(true); await flush(); assert.equal([...c.timers.values()][0].delay, 1000);
  s.reconnect(); s.reconnect(); await flush(); assert.equal(calls, 1);
  c.fire(); await flush(); assert.equal([...c.timers.values()][0].delay, 2000);
  c.fire(); await flush(); s.reconnect(); s.reconnect();
  assert.equal(calls, 3); finish(); await flush(); assert.equal(calls, 4);
  s.stop(); finish(); await flush(); assert.equal(c.timers.size, 0);
});
