import assert from "node:assert/strict";
import test from "node:test";
import { createMatchRevisionTracker } from "../lib/matchRevisionTracker.ts";

test("duplicates and out-of-order events cannot replace later values", () => {
  const values = []; let gaps = 0;
  const tracker = createMatchRevisionTracker("0", (value) => values.push(value), () => gaps++);
  tracker.accept({ revision: "2", data: "two" });
  tracker.accept({ revision: "2", data: "duplicate" });
  assert.deepEqual(values, []); assert.equal(gaps, 1);
  tracker.accept({ revision: "1", data: "one" });
  tracker.accept({ revision: "1", data: "stale" });
  assert.deepEqual(values, ["one", "two"]); assert.equal(tracker.revision(), "2");
});

test("large revisions remain exact and malformed revisions fail closed", () => {
  const values = [];
  const tracker = createMatchRevisionTracker("9007199254740992", (value) => values.push(value), () => {});
  tracker.accept({ revision: "9007199254740993", data: "next" });
  assert.deepEqual(values, ["next"]);
  for (const invalid of ["-1", "01", "2.5", "9223372036854775808"]) {
    assert.throws(() => tracker.accept({ revision: invalid, data: "bad" }));
  }
});
