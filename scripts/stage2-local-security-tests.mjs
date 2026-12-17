import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const url = process.env.ZSS_LOCAL_SUPABASE_URL;
const anonKey = process.env.ZSS_LOCAL_SUPABASE_ANON_KEY;
const serviceKey = process.env.ZSS_LOCAL_SUPABASE_SERVICE_KEY;
const appUrl = process.env.ZSS_LOCAL_APP_URL;
const id = () => randomUUID();
const check = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const client = (key) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

test("Stage 1: local APIs and database enforce block-specific lineup visibility", { timeout: 180_000 }, async () => {
  assert.equal(process.env.ZSS_LOCAL_SYNTHETIC_ONLY, "true");
  for (const address of [url, appUrl]) assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(address).hostname), "Refusing non-local host");
  assert.ok(anonKey && serviceKey);
  const admin = client(serviceKey);
  const users = [];
  const channels = [];
  let browser;
  const ids = { season: id(), league: id(), group: id(), homeTeam: id(), awayTeam: id(), home: id(), away: id(), match: id(), game: id(), otherGame: id() };
  try {
    for (const role of ["home", "away", "outsider", "moderator", "admin"]) {
      const email = `security-${id()}@example.invalid`, password = `A-${id()}!`;
      const auth = check(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
      const user = { role, email, password, userId: auth.user.id, player: id(), client: client(anonKey) };
      users.push(user);
    }
    check(await admin.from("seasons").insert({ id: ids.season, name: `Synthetic ${id()}`, starts_on: "2026-01-01", ends_on: "2027-12-31", transfer_deadline_on: "2027-01-01" }));
    check(await admin.from("teams").insert([{ id: ids.homeTeam, name: `Home ${id()}`, slug: `home-${id()}` }, { id: ids.awayTeam, name: `Away ${id()}`, slug: `away-${id()}` }]));
    check(await admin.from("team_seasons").insert([{ id: ids.home, team_id: ids.homeTeam, season_id: ids.season }, { id: ids.away, team_id: ids.awayTeam, season_id: ids.season }]));
    check(await admin.from("players").insert(users.map((u) => ({ id: u.player, user_id: u.userId, display_name: `Synthetic ${u.role}`, role: ["moderator", "admin"].includes(u.role) ? u.role : "player" }))));
    check(await admin.from("team_memberships").insert(users.slice(0, 2).map((u, i) => ({ player_id: u.player, season_id: ids.season, team_season_id: i ? ids.away : ids.home, member_role: "captain" }))));
    check(await admin.from("team_memberships").insert({ player_id: users[3].player, season_id: ids.season, team_season_id: ids.home, member_role: "assistant_captain" }));
    check(await admin.from("leagues").insert({ id: ids.league, season_id: ids.season, name: "Synthetic league" }));
    check(await admin.from("league_groups").insert({ id: ids.group, league_id: ids.league, name: "Synthetic group" }));
    check(await admin.from("matches").insert({ id: ids.match, season_id: ids.season, league_id: ids.league, group_id: ids.group, home_team_id: ids.home, away_team_id: ids.away, scheduled_at: "2027-03-12T18:00:00Z" }));
    check(await admin.from("match_games").insert([{ id: ids.game, match_id: ids.match, game_type: "doubles", order_number: 9, home_legs: 0, away_legs: 0 }, { id: ids.otherGame, match_id: ids.match, game_type: "singles", order_number: 1, home_legs: 0, away_legs: 0 }]));
    check(await admin.from("match_game_players").insert([{ match_game_id: ids.game, side: "home", position: 1, slot_code: "1", player_id: users[0].player }, { match_game_id: ids.game, side: "away", position: 1, slot_code: "A", player_id: users[1].player }, { match_game_id: ids.otherGame, side: "away", position: 1, slot_code: "A", player_id: users[1].player }]));
    check(await admin.from("match_player_slots").insert([{ match_id: ids.match, side: "home", slot_code: "1", player_id: users[0].player }, { match_id: ids.match, side: "away", slot_code: "A", player_id: users[1].player }]));
    check(await admin.from("match_game_achievements").insert({ match_id: ids.match, match_game_id: ids.game, player_id: users[1].player, achievement_type: "score_95_plus", achievement_count: 1 }));
    check(await admin.from("match_sheet_audit_logs").insert({ match_id: ids.match, game_id: ids.game, entity_type: "match_game_player", field_name: "player:away:1", operation: "insert", new_value: { side: "away", player: { id: users[1].player, name: "Hidden player" } }, source: "captain_sheet", request_id: id() }));
    for (const u of users) { const result = check(await u.client.auth.signInWithPassword({ email: u.email, password: u.password })); u.token = result.session.access_token; }
    for (const who of [client(anonKey), ...users.map((u) => u.client)]) {
      for (const table of ["match_game_players", "match_player_slots", "match_game_achievements", "match_sheet_audit_logs"]) {
        const result = await who.from(table).select("id").limit(1);
        assert.ok(result.error, `${table} must reject direct client reads`);
      }
      const summary = await who.rpc("match_sheet_update_summary", { p_match_id: ids.match, p_confirmation_side_to_delete: null, p_preserve_confirmation_state: false, p_actor_user_id: null, p_actor_player_id: null, p_actor_role: null, p_actor_team_season_id: null, p_source: null, p_request_id: null });
      assert.ok(summary.error, "Direct client summary updates must be rejected");
    }
    const observed = [];
    const channel = users[0].client.channel(`security-${id()}`).on("postgres_changes", { event: "*", schema: "public", table: "match_player_slots", filter: `match_id=eq.${ids.match}` }, (event) => observed.push(event));
    channels.push([users[0].client, channel]);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Realtime subscription timeout")), 15_000);
      channel.subscribe((status, error) => {
        if (status === "SUBSCRIBED") { clearTimeout(timer); resolve(); }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") { clearTimeout(timer); reject(error ?? new Error(status)); }
      });
    });
    check(await admin.from("match_game_players").insert({ match_game_id: ids.game, side: "away", position: 2, slot_code: "B", player_id: users[2].player }));
    check(await admin.from("match_player_slots").update({ slot_code: "B" }).eq("match_id", ids.match).eq("side", "away"));
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.deepEqual(observed, [], "Realtime must not disclose a sensitive assignment");
    const request = async (path, user, options = {}) => {
      const response = await fetch(new URL(path, appUrl), { ...options, headers: { ...(user ? { authorization: `Bearer ${user.token}` } : {}), ...(options.headers ?? {}) } });
      return { status: response.status, body: await response.json() };
    };
    const path = `/api/admin/matches/${ids.match}/sheet`;
    assert.equal((await request(path, null)).status, 401);
    assert.equal((await request(path, users[2])).status, 403);
    const home = await request(`${path}?view=team&team_season_id=${ids.home}`, users[0]);
    const away = await request(`${path}?view=team&team_season_id=${ids.away}`, users[1]);
    const publicResult = await request(`/api/public/matches/${ids.match}`, null);
    const moderator = await request(path, users[3]);
    const administrator = await request(path, users[4]);
    assert.equal(home.status, 200); assert.equal(away.status, 200); assert.equal(publicResult.status, 200);
    assert.equal(moderator.status, 200); assert.equal(administrator.status, 200);
    const game = (result, order = 9) => result.body.games.find((row) => row.order_number === order);
    assert.deepEqual(game(home).away_slot_codes, []);
    assert.ok(!game(home).away_player_ids.includes(users[1].player));
    assert.ok(game(away).away_player_ids.includes(users[1].player));
    assert.ok(!game(publicResult).away_player_ids.includes(users[1].player));
    assert.ok(game(moderator).away_player_ids.includes(users[1].player));
    assert.ok(game(administrator).away_player_ids.includes(users[1].player));
    assert.ok(!home.body.achievements.some((item) => item.player_id === users[1].player));
    if (process.env.ZSS_LOCAL_BROWSER === "true") {
      const { chromium } = await import("@playwright/test");
      browser = await chromium.launch({ headless: true });
      const page = await browser.newPage();
      await page.goto(new URL("/prihlaseni", appUrl).href, { waitUntil: "networkidle" });
      await page.getByLabel("Email").fill(users[0].email);
      await page.getByLabel("Heslo").fill(users[0].password);
      await page.getByRole("button", { name: /Přihlásit se|Přihlašuji/ }).click();
      await page.waitForURL((address) => address.pathname !== "/prihlaseni", { timeout: 20_000 });
      let sheetRequests = 0;
      page.on("response", (response) => { if (response.request().method() === "GET" && new URL(response.url()).pathname === path && response.ok()) sheetRequests++; });
      await page.goto(new URL(`/muj-tym/zapasy/${ids.match}`, appUrl).href, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Zápis zápasu" }).waitFor({ state: "visible", timeout: 30_000 });
      // Initial subscription can itself cause a refresh. Then observe a complete
      // jittered interval to ensure polling is neither five seconds nor disabled.
      await page.waitForTimeout(8000);
      const beforePoll = sheetRequests;
      const start = Date.now();
      await page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === path && response.ok(), { timeout: 75000 });
      const elapsed = Date.now() - start;
      assert.ok(elapsed >= 30000, `Unexpected early sheet polling after ${elapsed} ms`);
      assert.equal(sheetRequests, beforePoll + 1, "One scheduled refresh should occur");
      const score = page.getByRole("textbox", { name: "Legy domácí hra 1", exact: true });
      await score.waitFor({ state: "visible" });
      // Make a change while the browser is offline; it cannot receive its event.
      await page.context().setOffline(true);
      check(await admin.from("match_games").update({ home_legs: 1 }).eq("id", ids.otherGame));
      assert.equal(await score.inputValue(), "0");
      const recovery = page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === path && response.ok(), { timeout: 4000 });
      await page.context().setOffline(false);
      await recovery;
      await page.waitForFunction(() => document.querySelector('[aria-label="Legy domácí hra 1"]')?.value === "1", null, { timeout: 4000 });
      // Realtime changes to a reveal and a confirmation refresh without polling.
      await page.waitForTimeout(1000);
      const refreshed = () => page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === path && response.ok(), { timeout: 5000 });
      let refresh = refreshed();
      check(await admin.from("match_block_lineup_reveals").insert({ match_id: ids.match, side: "home", block_number: 1, revealed_by_player_id: users[0].player }));
      await refresh;
      refresh = refreshed();
      const confirmation = check(await admin.from("match_confirmations").insert({ match_id: ids.match, side: "away", captain_player_id: users[1].player }).select("id").single());
      await refresh;
      check(await admin.from("match_confirmations").delete().eq("id", confirmation.id));
      await page.waitForTimeout(1000);
      await page.route(`**/api/admin/matches/${ids.match}/sheet**`, (route) => route.abort());
      check(await admin.from("match_games").update({ home_legs: 2 }).eq("id", ids.otherGame));
      await page.waitForFunction(() => document.querySelector('[aria-label="Legy domácí hra 1"]')?.value === "2", null, { timeout: 4000 });
      await score.focus();
      await score.fill("1");
      check(await admin.from("match_games").update({ home_legs: 3 }).eq("id", ids.otherGame));
      await page.waitForTimeout(1000);
      assert.equal(await score.inputValue(), "1", "A live score must not overwrite a focused draft");
    }
    // Independent edits made concurrently through the real authenticated API.
    const revision = game(await request(`${path}?view=team&team_season_id=${ids.home}`, users[0])).updated_at;
    const changes = await Promise.all([[users[0], ids.home, "home_legs"], [users[1], ids.away, "away_legs"]].map(([user, team, field]) =>
      request(`${path}?view=team&team_season_id=${team}`, user, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ cell: { type: "legs", order_number: 9, [field]: 1, expected_count: 0, expected_updated_at: revision, edited: true, request_id: id() } }) })
    ));
    for (const result of changes) assert.equal(result.status, 200, `concurrent save: ${JSON.stringify(result.body)}`);
    const afterConcurrent = game(await request(`${path}?view=team&team_season_id=${ids.home}`, users[0]));
    assert.equal(afterConcurrent.home_legs, 1); assert.equal(afterConcurrent.away_legs, 1);
    const historyPath = `/api/admin/matches/${ids.match}/sheet/history`;
    const homeHistory = await request(historyPath, users[0]);
    const staffHistory = await request(historyPath, users[4]);
    assert.equal(homeHistory.status, 403, "The existing middleware restricts history to administrators"); assert.equal(staffHistory.status, 200, `staff history: ${JSON.stringify(staffHistory.body)}`);
    assert.ok(!JSON.stringify(homeHistory.body).includes("Hidden player"));
    assert.ok(JSON.stringify(staffHistory.body).includes("Hidden player"));
    for (const playerId of [null, users[0].player]) {
      const save = await request(`${path}?view=team&team_season_id=${ids.home}`, users[0], { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ cell: { type: "player", order_number: 9, side: "home", position: 1, slot_code: "1", player_id: playerId } }) });
      assert.equal(save.status, 200, `own lineup save: ${JSON.stringify(save.body)}`);
    }
    assert.ok(game(await request(`${path}?view=team&team_season_id=${ids.home}`, users[0])).home_player_ids.includes(users[0].player));
    for (const side of ["home", "away"]) {
      const reveal = await request(path, side === "home" ? users[0] : users[1], { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ cell: { type: "lineup_reveal", side, block_number: 3 } }) });
      assert.equal(reveal.status, 200, JSON.stringify(reveal.body));
      if (side === "home") assert.ok(!game(await request(`${path}?view=team&team_season_id=${ids.home}`, users[0])).away_player_ids.includes(users[1].player));
    }
    for (const result of [await request(`${path}?view=team&team_season_id=${ids.home}`, users[0]), await request(`/api/public/matches/${ids.match}`, null)]) {
      assert.ok(game(result).away_player_ids.includes(users[1].player), "Both reveals must expose their block");
      assert.ok(!game(result, 1).away_player_ids.includes(users[1].player), "A different block must remain hidden");
    }
    check(await admin.from("matches").update({ status: "confirmed" }).eq("id", ids.match));
    const historical = await request(`/api/public/matches/${ids.match}`, null);
    assert.ok(game(historical, 1).away_player_ids.includes(users[1].player), "Confirmed historical matches must remain public");
  } finally {
    if (browser) await browser.close();
    await Promise.all(channels.map(([owner, channel]) => owner.removeChannel(channel)));
    await Promise.all(users.map((u) => u.client.realtime.disconnect()));
    await admin.realtime.disconnect();
  }
});
