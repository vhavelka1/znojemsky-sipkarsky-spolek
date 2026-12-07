import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("cancelled requests cannot change the match and free the active request slot", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create type public.match_reschedule_request_status as enum ('opponent_pending', 'pending', 'approved', 'rejected', 'cancelled');
      create table public.matches (id uuid primary key, scheduled_at timestamptz not null, deleted_at timestamptz);
      create table public.match_reschedule_requests (id uuid primary key, match_id uuid not null, requested_scheduled_at timestamptz not null, status public.match_reschedule_request_status not null, deleted_at timestamptz, reviewed_by_user_id uuid, reviewed_at timestamptz, review_note text);
      create unique index active_request on public.match_reschedule_requests (match_id) where status in ('opponent_pending', 'pending') and deleted_at is null;
      insert into public.matches values ('00000000-0000-0000-0000-000000000001', '2026-01-01', null);
      insert into public.match_reschedule_requests (id, match_id, requested_scheduled_at, status) values ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', '2026-02-01', 'pending');
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261207120000_atomic_reschedule_review.sql", import.meta.url), "utf8"));
    await db.exec("update public.match_reschedule_requests set status = 'cancelled' where id = '00000000-0000-0000-0000-000000000002' and status = 'pending'");
    const result = await db.query("select public.review_match_reschedule_request('00000000-0000-0000-0000-000000000002', true, null, null) as reviewed");
    assert.equal(result.rows[0].reviewed, false);
    assert.equal((await db.query("select scheduled_at::date::text as date from public.matches")).rows[0].date, "2026-01-01");
    await db.exec("insert into public.match_reschedule_requests (id, match_id, requested_scheduled_at, status) values ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', '2026-03-01', 'pending')");
    await db.query("select public.review_match_reschedule_request('00000000-0000-0000-0000-000000000003', true, null, null)");
    assert.equal((await db.query("select scheduled_at::date::text as date from public.matches")).rows[0].date, "2026-03-01");
    assert.equal((await db.query("select status from public.match_reschedule_requests where id = '00000000-0000-0000-0000-000000000002'")).rows[0].status, "cancelled");
  } finally {
    await db.close();
  }
});
