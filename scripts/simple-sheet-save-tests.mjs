import { test } from "node:test";
import assert from "node:assert/strict";
import { saveSimpleSheetCells } from "../lib/simpleSheetSave.ts";

test("saves in order and removes drafts only after each success", async () => {
  const pending = new Set([1, 2, 3]);
  const calls = [];
  const result = await saveSimpleSheetCells([...pending], async (value) => { calls.push(value); }, (value) => pending.delete(value));
  assert.deepEqual(calls, [1, 2, 3]);
  assert.deepEqual([...pending], []);
  assert.deepEqual(result, { saved: 3, error: null });
});

test("stops on failure and retains the failed and later drafts for retry", async () => {
  const pending = new Set([1, 2, 3]);
  const calls = [];
  const failure = new Error("offline");
  const result = await saveSimpleSheetCells([...pending], async (value) => { calls.push(value); if (value === 2) throw failure; }, (value) => pending.delete(value));
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual([...pending], [2, 3]);
  assert.equal(result.saved, 1);
  assert.equal(result.error, failure);
});
