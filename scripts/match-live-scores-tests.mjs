import assert from "node:assert/strict";
import test from "node:test";
import { mergeLiveScore, preserveNewerLiveScore } from "../lib/matchLiveScores.ts";

const game = { id: "game", order_number: 1, updated_at: "2026-01-01T00:00:00Z", game_type: "singles", home_legs: 0, away_legs: 0, winner_side: null, player_ids: ["kept"] };
const row = { id: "game", order_number: 1, updated_at: "2026-01-01T00:01:00Z", deleted_at: null, home_legs: 3, away_legs: 1 };
test("applies only the newer public score and preserves unrelated fields", () => {
  const result = mergeLiveScore(game, row, new Set());
  assert.equal(result.home_legs, 3); assert.equal(result.away_legs, 1); assert.equal(result.winner_side, "home");
  assert.deepEqual(result.player_ids, ["kept"]);
});
test("preserves focused or unsaved scores and recalculates the winner", () => {
  const result = mergeLiveScore(game, row, new Set(["game:1:home_legs"]));
  assert.equal(result.home_legs, 0); assert.equal(result.away_legs, 1); assert.equal(result.winner_side, null);
});
test("ignores stale, malformed, deleted and unrelated updates", () => {
  for (const change of [{ updated_at: game.updated_at }, { home_legs: -1 }, { id: "other" }, { deleted_at: "now" }, { updated_at: "invalid" }]) {
    assert.equal(mergeLiveScore(game, { ...row, ...change }, new Set()), game);
  }
});

test("an older sheet snapshot cannot overwrite a newer live score", () => {
  const current = { ...game, updated_at: row.updated_at, home_legs: 3, away_legs: 1, winner_side: "home" };
  const result = preserveNewerLiveScore({ ...game, player_ids: ["from snapshot"] }, current);
  assert.equal(result.home_legs, 3);
  assert.equal(result.winner_side, "home");
  assert.deepEqual(result.player_ids, ["from snapshot"]);
  assert.equal(preserveNewerLiveScore(current, game), current);
});
