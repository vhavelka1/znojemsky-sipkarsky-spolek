import { NextResponse } from "next/server";
import { authorizeMatchAccess } from "@/lib/matchAccess";
import { hasAtLeastRole } from "@/lib/appAuth";
import { canSeeLineup, type LineupSide } from "@/lib/matchLineupVisibility";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type AuditRow = {
  id: string;
  match_id: string;
  game_id: string | null;
  entity_type: string;
  entity_id: string | null;
  field_name: string;
  operation: string;
  old_value: unknown;
  new_value: unknown;
  actor_user_id: string | null;
  actor_player_id: string | null;
  actor_role: string | null;
  actor_team_season_id: string | null;
  source: string;
  request_id: string;
  created_at: string;
};

type PlayerRow = {
  id: string;
  display_name: string;
};

type GameRow = {
  id: string;
  order_number: number;
};

export async function GET(request: Request, context: RouteContext) {
  const { id: matchId } = await context.params;
  const access = await authorizeMatchAccess(request, matchId, { globalMinimumRole: "moderator" });
  if (access.response) {
    return access.response;
  }

  const requestUrl = new URL(request.url);
  const gameId = requestUrl.searchParams.get("game_id");
  const fieldName = requestUrl.searchParams.get("field_name");
  const entityType = requestUrl.searchParams.get("entity_type");
  const actorPlayerId = requestUrl.searchParams.get("actor_player_id");
  const limit = Math.min(200, Math.max(1, Number(requestUrl.searchParams.get("limit") ?? 100) || 100));

  let query = access.supabase
    .from("match_sheet_audit_logs")
    .select("id, match_id, game_id, entity_type, entity_id, field_name, operation, old_value, new_value, actor_user_id, actor_player_id, actor_role, actor_team_season_id, source, request_id, created_at")
    .eq("match_id", matchId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (gameId) query = query.eq("game_id", gameId);
  if (fieldName) query = query.eq("field_name", fieldName);
  if (entityType) query = query.eq("entity_type", entityType);
  if (actorPlayerId) query = query.eq("actor_player_id", actorPlayerId);

  const { data: auditRows, error } = await query.returns<AuditRow[]>();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const gameIds = Array.from(new Set((auditRows ?? []).map((row) => row.game_id).filter((value): value is string => Boolean(value))));

  const [gamesResult, matchResult, revealsResult, membershipResult, assignmentsResult] = await Promise.all([
    gameIds.length > 0
      ? access.supabase.from("match_games").select("id, order_number").in("id", gameIds).returns<GameRow[]>()
      : { data: [] as GameRow[], error: null },
    access.supabase.from("matches").select("status,home_team_id,away_team_id").eq("id", matchId).is("deleted_at", null).single(),
    access.supabase.from("match_block_lineup_reveals").select("side,block_number").eq("match_id", matchId).is("deleted_at", null),
    access.requester?.playerId
      ? access.supabase.from("team_memberships").select("team_season_id").eq("player_id", access.requester.playerId).in("member_role", ["captain", "assistant_captain"]).is("left_on", null).is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
    gameIds.length
      ? access.supabase.from("match_game_players").select("match_game_id,player_id,side").in("match_game_id", gameIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const lookupError = gamesResult.error ?? matchResult.error ?? revealsResult.error ?? membershipResult.error ?? assignmentsResult.error;
  if (lookupError) {
    return NextResponse.json({ error: lookupError.message }, { status: 500 });
  }

  const gameById = new Map((gamesResult.data ?? []).map((game) => [game.id, game]));
  const match = matchResult.data;
  if (!match) return NextResponse.json({ error: "Zápas nebyl nalezen." }, { status: 404 });
  const memberships = membershipResult.data ?? [];
  const ownsHome = memberships.some((member) => member.team_season_id === match.home_team_id);
  const ownsAway = memberships.some((member) => member.team_season_id === match.away_team_id);
  const side: LineupSide | null = ownsHome !== ownsAway ? (ownsHome ? "home" : "away") : null;
  const viewer = { side, canManageBothSides: !access.requester || hasAtLeastRole(access.requester.role, "moderator") };
  const reveals = new Set((revealsResult.data ?? []).map((reveal) => `${reveal.side}:${reveal.block_number}`));
  const visibleRows = (auditRows ?? []).filter((row) => {
    if (viewer.canManageBothSides || match.status === "confirmed") return true;
    if (!["match_game_player", "match_game_achievement", "match_player_slot"].includes(row.entity_type)) return true;
    const game = row.game_id ? gameById.get(row.game_id) : undefined;
    const order = game?.order_number ?? 0;
    const explicitSide = row.field_name.match(/^player:(home|away):/)?.[1] as LineupSide | undefined;
    if (explicitSide) return canSeeLineup(viewer, false, reveals, explicitSide, order);
    if (row.entity_type === "match_player_slot") {
      const value = (row.new_value ?? row.old_value) as { side?: string } | null;
      return value?.side === viewer.side && viewer.side !== null;
    }
    const value = (row.new_value ?? row.old_value) as { player_id?: string } | null;
    const sides = (assignmentsResult.data ?? []).filter((assignment) => assignment.match_game_id === row.game_id && assignment.player_id === value?.player_id).map((assignment) => assignment.side as LineupSide);
    return sides.length > 0 && sides.every((assignmentSide) => canSeeLineup(viewer, false, reveals, assignmentSide, order));
  });
  const playerIds = Array.from(new Set(visibleRows.map((row) => row.actor_player_id).filter((value): value is string => Boolean(value))));
  const playersResult = playerIds.length > 0
    ? await access.supabase.from("players").select("id, display_name").in("id", playerIds).returns<PlayerRow[]>()
    : { data: [] as PlayerRow[], error: null };
  if (playersResult.error) return NextResponse.json({ error: playersResult.error.message }, { status: 500 });
  const playerById = new Map((playersResult.data ?? []).map((player) => [player.id, player]));

  return NextResponse.json({
    history: visibleRows.map((row) => ({
      ...row,
      actor_display_name: row.actor_player_id ? playerById.get(row.actor_player_id)?.display_name ?? null : null,
      game_order_number: row.game_id ? gameById.get(row.game_id)?.order_number ?? null : null,
    })),
  });
}
