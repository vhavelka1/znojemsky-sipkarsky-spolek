import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createClient } from "@supabase/supabase-js";

const { ZSS_LOCAL_SUPABASE_URL: url, ZSS_LOCAL_SUPABASE_ANON_KEY: anon, ZSS_LOCAL_SUPABASE_SERVICE_KEY: key, ZSS_LOCAL_APP_URL: app, ZSS_LOCAL_DOCKER_DB: container } = process.env;
for (const value of [url, app]) assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(value).hostname));
assert.equal(process.env.ZSS_LOCAL_SYNTHETIC_ONLY, "true");
assert.match(container, /^supabase_db_zss-sync-local-[a-z0-9]+$/);
const make = (apiKey) => createClient(url, apiKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = make(key), id = () => randomUUID(), checked = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const ids = Object.fromEntries(["season", "league", "group", "team1", "team2", "home", "away", "match"].map((k) => [k, id()]));
const actors = [];

function stats() {
  const sql = "select pg_stat_force_next_flush(); select json_build_object('commits',xact_commit,'rollbacks',xact_rollback,'hit',blks_hit,'read',blks_read,'tuples_read',tup_returned,'tuples_written',tup_inserted+tup_updated+tup_deleted)::text from pg_stat_database where datname=current_database();";
  const out = execFileSync("docker", ["exec", container, "psql", "-U", "postgres", "-d", "postgres", "-qAt", "-c", sql], { encoding: "utf8" }).trim().split(/\r?\n/).filter(Boolean);
  return JSON.parse(out.at(-1));
}
const delta = (before, after) => Object.fromEntries(Object.keys(before).map((k) => [k, after[k] - before[k]]));

try {
  checked(await admin.from("seasons").insert({ id: ids.season, name: `Benchmark ${id()}`, starts_on: "2026-01-01", ends_on: "2027-12-31", transfer_deadline_on: "2027-01-01" }));
  checked(await admin.from("teams").insert([{ id: ids.team1, name: `Benchmark ${id()}`, slug: `b-${id()}` }, { id: ids.team2, name: `Benchmark ${id()}`, slug: `b-${id()}` }]));
  checked(await admin.from("team_seasons").insert([{ id: ids.home, team_id: ids.team1, season_id: ids.season }, { id: ids.away, team_id: ids.team2, season_id: ids.season }]));
  checked(await admin.from("leagues").insert({ id: ids.league, season_id: ids.season, name: "Benchmark" }));
  checked(await admin.from("league_groups").insert({ id: ids.group, league_id: ids.league, name: "Benchmark" }));
  checked(await admin.from("matches").insert({ id: ids.match, season_id: ids.season, league_id: ids.league, group_id: ids.group, home_team_id: ids.home, away_team_id: ids.away, scheduled_at: "2027-03-12T18:00:00Z" }));
  for (let i = 0; i < 100; i++) {
    const email = `benchmark-${id()}@example.invalid`, password = `A-${id()}!`;
    const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true })).user;
    actors.push({ email, password, uid: user.id, player: id(), client: make(anon) });
  }
  checked(await admin.from("players").insert(actors.map((u, i) => ({ id: u.player, user_id: u.uid, display_name: `Benchmark ${i}` }))));
  checked(await admin.from("team_memberships").insert(actors.map((u) => ({ player_id: u.player, season_id: ids.season, team_season_id: ids.home, member_role: "assistant_captain" }))));
  for (const actor of actors) actor.token = checked(await actor.client.auth.signInWithPassword({ email: actor.email, password: actor.password })).session.access_token;
  const path = new URL(`/api/admin/matches/${ids.match}/sheet?view=team`, app);
  const one = async (actor) => {
    const start = performance.now();
    const response = await fetch(path, { headers: { authorization: `Bearer ${actor.token}` } });
    if (!response.ok) throw new Error(`Local sheet failed: ${response.status}`);
    const body = await response.json();
    assert.equal(body.match.id, ids.match);
    return performance.now() - start;
  };
  await one(actors[0]);
  for (const n of [10, 25, 50, 100]) {
    const before = stats(), start = performance.now();
    const times = (await Promise.all(actors.slice(0, n).map(one))).sort((a, b) => a - b);
    const elapsed = performance.now() - start, after = stats();
    console.log(JSON.stringify({ architecture: "five-second-full-sheet", users: n, requests: n, elapsed_ms: Math.round(elapsed), p50_ms: Math.round(times[Math.floor(n * 0.5)]), p95_ms: Math.round(times[Math.min(n - 1, Math.floor(n * 0.95))]), database: delta(before, after), idle_requests_per_minute: n * 12 }));
  }
} finally {
  await Promise.all(actors.map((actor) => actor.client.realtime.disconnect()));
  await admin.realtime.disconnect();
}
