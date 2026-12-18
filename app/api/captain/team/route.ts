import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/appAuth";
import { homepageSettingKeys, publicSettingsFromRows, SettingRow } from "@/lib/homepageSettings";
import { calculateUsefulnessScore } from "@/lib/playerUsefulness";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { teamLogoUrl } from "@/lib/teamLogos";
import { matchVenue, teamVenues, type TeamVenueFields } from "@/lib/teamVenues";

type UpdateCaptainTeamBody = {
  public_description?: unknown;
  home_venue?: unknown;
  home_venues?: unknown;
  public_contact_email?: unknown;
  website_url?: unknown;
  action?: unknown;
  registration_note?: unknown;
  wants_major_tournament?: unknown;
  rules_accepted?: unknown;
  membership_id?: unknown;
};

type TeamMembership = {
  id: string;
  season_id: string;
  team_season_id: string;
  player_id: string;
  member_role: "player" | "captain" | "assistant_captain";
  joined_on: string | null;
  left_on: string | null;
};

type PlayerRow = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  is_active: boolean | null;
};

type AvailablePlayerRow = {
  id: string;
  display_name: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  residence: string | null;
  date_of_birth: string | null;
};

type ActivePlayerMembershipRow = {
  player_id: string;
  team_season_id: string;
};

type TeamSeasonNameRow = {
  id: string;
  team_id: string;
  display_name: string | null;
};

type TeamNameRow = {
  id: string;
  name: string;
};

type MatchRow = {
  venue_override?: string | null;
  id: string;
  season_id: string;
  round_number: number | null;
  home_team_id: string;
  away_team_id: string;
  scheduled_at: string;
  played_at: string | null;
  status: "scheduled" | "played" | "awaiting_confirmation" | "confirmed" | "cancelled";
};

type MatchResultRow = {
  match_id: string;
  home_points: number;
  away_points: number;
};

type MatchSide = "home" | "away";

type MatchGameRow = {
  id: string;
  match_id: string;
  game_type: "singles" | "doubles" | "cricket" | "tiebreak_701";
  home_legs: number;
  away_legs: number;
  winner_side: MatchSide | null;
};

type MatchGamePlayerRow = {
  match_game_id: string;
  side: MatchSide;
  player_id: string;
};

type MatchAchievementRow = {
  match_id: string;
  player_id: string;
  achievement_type: "score_95_plus" | "score_133_plus" | "score_171_plus" | "checkout_100_plus";
  achievement_count: number;
};

type MatchRescheduleRequestStatus = "opponent_pending" | "pending" | "approved" | "rejected" | "cancelled";

type MatchRescheduleRequestRow = {
  id: string;
  match_id: string;
  requested_by_side: MatchSide | null;
  current_scheduled_at: string;
  requested_scheduled_at: string;
  reason: string;
  status: MatchRescheduleRequestStatus;
  opponent_reviewed_at: string | null;
  opponent_review_note: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
};

type TeamSeasonRow = {
  home_venue: string | null;
  id: string;
  team_id: string;
  display_name: string | null;
};

type OwnTeamSeasonRow = {
  id: string;
  season_id: string;
  display_name: string | null;
};

type SeasonRow = {
  id: string;
  name: string;
  is_active: boolean;
  starts_on: string | null;
};

type CaptainTeamSeason = {
  id: string;
  team_id: string;
  season_id: string;
  display_name: string | null;
  home_venue: string | null;
  contact_email: string | null;
  registration_status: "draft" | "submitted" | "approved" | "returned" | "cancelled";
  registration_submitted_at: string | null;
  registration_reviewed_at: string | null;
  registration_note: string | null;
  registration_admin_note: string | null;
};

type RosterRequestRow = {
  id: string;
  requested_player_id: string | null;
  requested_player_name: string;
  requested_player_email: string | null;
  requested_player_phone: string | null;
  requested_player_residence: string | null;
  requested_player_date_of_birth: string | null;
  requested_player_note: string | null;
  status: string;
  admin_note: string | null;
  created_at: string;
};

const ROSTER_REQUEST_SELECT =
  "id, requested_player_id, requested_player_name, requested_player_email, requested_player_phone, requested_player_residence, requested_player_date_of_birth, requested_player_note, status, admin_note, created_at";

const ROSTER_REQUEST_FALLBACK_SELECT =
  "id, requested_player_name, requested_player_email, requested_player_note, status, admin_note, created_at";

function optionalString(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function roleLabel(role: TeamMembership["member_role"]) {
  if (role === "captain") return "Kapitán";
  if (role === "assistant_captain") return "Zástupce kapitána";
  return "Hráč";
}

function statusLabel(status: MatchRow["status"]) {
  if (status === "scheduled") return "naplánováno";
  if (status === "played") return "odehráno";
  if (status === "awaiting_confirmation") return "čeká na potvrzení";
  if (status === "confirmed") return "potvrzeno";
  return "zrušeno";
}

function optionalEmail(value: unknown) {
  const email = optionalString(value);
  if (!email) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "invalid";
}

function booleanValue(value: unknown) {
  return value === true;
}

function registrationNoteWithMajor(note: string | null, wantsMajorTournament: boolean) {
  const cleanNote = note?.trim() ?? "";
  const majorLine = `Zájem pořádat Major turnaj: ${wantsMajorTournament ? "ano" : "ne"}`;

  return cleanNote ? `${cleanNote}\n\n${majorLine}` : majorLine;
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function membershipEndDate(joinedOn: string | null) {
  const today = todayIsoDate();
  return joinedOn && joinedOn > today ? joinedOn : today;
}

function isMissingRosterRequestColumn(message: string | undefined) {
  return Boolean(
    message &&
      (message.includes("team_roster_requests") || message.includes("schema cache")) &&
      (message.includes("requested_player_id") ||
        message.includes("requested_player_phone") ||
        message.includes("requested_player_residence") ||
        message.includes("requested_player_date_of_birth")),
  );
}

function isMissingTeamSeasonRegistrationColumn(message: string | undefined) {
  return Boolean(
    message &&
      (message.includes("schema cache") || message.includes("Could not find")) &&
      (message.includes("registration_status") ||
        message.includes("registration_submitted_at") ||
        message.includes("registration_reviewed_at") ||
        message.includes("registration_note") ||
        message.includes("registration_admin_note")),
  );
}

function teamSeasonRegistrationDefaults<T extends {
  id: string;
  team_id: string;
  season_id: string;
  display_name: string | null;
  home_venue: string | null;
  contact_email: string | null;
}>(teamSeason: T): CaptainTeamSeason {
  return {
    ...teamSeason,
    registration_status: "draft",
    registration_submitted_at: null,
    registration_reviewed_at: null,
    registration_note: null,
    registration_admin_note: null,
  };
}

async function loadTargetSeason(supabase: ReturnType<typeof createSupabaseAdminClient>) {
  const { data, error } = await supabase
    .from("seasons")
    .select("id, name, is_active, starts_on")
    .is("deleted_at", null)
    .order("starts_on", { ascending: false })
    .returns<SeasonRow[]>();

  if (error) return { season: null, error };
  return { season: data?.find((season) => season.is_active) ?? data?.[0] ?? null, error: null };
}

async function loadCaptainTeamSeason(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  teamSeasonId: string,
) {
  const withRegistration = await supabase
    .from("team_seasons")
    .select(
      "id, team_id, season_id, display_name, home_venue, contact_email, registration_status, registration_submitted_at, registration_reviewed_at, registration_note, registration_admin_note",
    )
    .eq("id", teamSeasonId)
    .is("deleted_at", null)
    .single<CaptainTeamSeason>();

  if (!isMissingTeamSeasonRegistrationColumn(withRegistration.error?.message)) {
    return withRegistration;
  }

  const fallback = await supabase
    .from("team_seasons")
    .select("id, team_id, season_id, display_name, home_venue, contact_email")
    .eq("id", teamSeasonId)
    .is("deleted_at", null)
    .single<{
      id: string;
      team_id: string;
      season_id: string;
      display_name: string | null;
      home_venue: string | null;
      contact_email: string | null;
    }>();

  return {
    data: fallback.data ? teamSeasonRegistrationDefaults(fallback.data) : null,
    error: fallback.error,
  };
}

function withRosterRequestDefaults<T extends Partial<RosterRequestRow>>(row: T): T & Pick<
  RosterRequestRow,
  "requested_player_id" | "requested_player_phone" | "requested_player_residence" | "requested_player_date_of_birth"
> {
  return {
    ...row,
    requested_player_id: row.requested_player_id ?? null,
    requested_player_phone: row.requested_player_phone ?? null,
    requested_player_residence: row.requested_player_residence ?? null,
    requested_player_date_of_birth: row.requested_player_date_of_birth ?? null,
  };
}

async function loadRosterRequests(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  teamSeasonId: string,
) {
  const result = await supabase
    .from("team_roster_requests")
    .select(ROSTER_REQUEST_SELECT)
    .eq("team_season_id", teamSeasonId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .returns<RosterRequestRow[]>();

  if (!isMissingRosterRequestColumn(result.error?.message)) return result;

  const fallback = await supabase
    .from("team_roster_requests")
    .select(ROSTER_REQUEST_FALLBACK_SELECT)
    .eq("team_season_id", teamSeasonId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .returns<Array<Omit<RosterRequestRow, "requested_player_id" | "requested_player_phone" | "requested_player_residence" | "requested_player_date_of_birth">>>();

  return {
    data: fallback.data?.map(withRosterRequestDefaults) ?? null,
    error: fallback.error,
  };
}

async function getCaptainContext(request: Request) {
  const requester = await getCurrentUserProfile(request);
  if (!requester?.isActive) {
    return {
      response: NextResponse.json({ error: "Pro správu týmu se nejprve přihlaste." }, { status: 401 }),
      requester: null,
      supabase: null,
      captainMembership: null,
      teamSeason: null,
      team: null,
    };
  }

  const supabase = createSupabaseAdminClient();
  if (!requester.playerId) {
    return {
      response: NextResponse.json({ error: "Uživatel není propojený s hráčem." }, { status: 403 }),
      requester,
      supabase,
      captainMembership: null,
      teamSeason: null,
      team: null,
    };
  }

  const { season: targetSeason, error: seasonError } = await loadTargetSeason(supabase);
  if (seasonError || !targetSeason) {
    return {
      response: NextResponse.json({ error: "Aktuální sezónu se nepodařilo načíst." }, { status: 500 }),
      requester,
      supabase,
      captainMembership: null,
      teamSeason: null,
      team: null,
    };
  }

  const membershipQuery = supabase
    .from("team_memberships")
    .select("id, season_id, team_season_id, player_id, member_role, joined_on, left_on")
    .eq("player_id", requester.playerId)
    .eq("season_id", targetSeason.id)
    .in("member_role", ["captain", "assistant_captain"])
    .is("left_on", null)
    .is("deleted_at", null)
    .order("joined_on", { ascending: false })
    .limit(1)
    .returns<TeamMembership[]>();

  const { data: captainMemberships, error: membershipError } = await membershipQuery;

  const captainMembership = captainMemberships?.[0] ?? null;

  if (membershipError || !captainMembership) {
    return {
      response: NextResponse.json(
        {
          error:
            "Nejste vedený jako kapitán nebo zástupce kapitána týmu v aktuální sezóně. Nejprve je potřeba tým do sezóny zkopírovat nebo vytvořit registraci.",
        },
        { status: 403 },
      ),
      requester,
      supabase,
      captainMembership: null,
      teamSeason: null,
      team: null,
    };
  }

  const { data: teamSeason, error: teamSeasonError } = await loadCaptainTeamSeason(
    supabase,
    captainMembership.team_season_id,
  );

  if (teamSeasonError || !teamSeason) {
    return {
      response: NextResponse.json({ error: "Tým se nepodařilo načíst." }, { status: 500 }),
      requester,
      supabase,
      captainMembership,
      teamSeason: null,
      team: null,
    };
  }

  let teamResult = await supabase
    .from("teams")
    .select("*")
    .eq("id", teamSeason.team_id)
    .is("deleted_at", null)
    .single();

  if (
    teamResult.error?.message.includes("public_description") ||
    teamResult.error?.message.includes("public_contact_email") ||
    teamResult.error?.message.includes("website_url") ||
    teamResult.error?.message.includes("logo_url") ||
    teamResult.error?.message.includes("playing_venue_address")
  ) {
    teamResult = await supabase
      .from("teams")
      .select("id, name, slug")
      .eq("id", teamSeason.team_id)
      .is("deleted_at", null)
      .single();
  }

  if (teamResult.error || !teamResult.data) {
    return {
      response: NextResponse.json({ error: "Tým se nepodařilo načíst." }, { status: 500 }),
      requester,
      supabase,
      captainMembership,
      teamSeason,
      team: null,
    };
  }

  return {
    response: null,
    requester,
    supabase,
    captainMembership,
    teamSeason,
    team: {
      ...teamResult.data,
      logo_url: teamLogoUrl(teamResult.data.slug, teamResult.data.logo_url),
    },
  };
}

export async function GET(request: Request) {
  const context = await getCaptainContext(request);
  if (context.response) return context.response;

  const { supabase, captainMembership, teamSeason, team } = context;
  const [seasonResult, seasonsResult, requestsResult, membershipsResult, assignmentResult, ownTeamSeasonsResult, settingsResult] = await Promise.all([
    supabase
      .from("seasons")
      .select("id, name, is_active")
      .eq("id", captainMembership.season_id)
      .single(),
    supabase
      .from("seasons")
      .select("id, name, is_active, starts_on")
      .is("deleted_at", null)
      .order("starts_on", { ascending: false })
      .returns<SeasonRow[]>(),
    loadRosterRequests(supabase, teamSeason.id),
    supabase
      .from("team_memberships")
      .select("id, season_id, team_season_id, player_id, member_role, joined_on, left_on")
      .eq("team_season_id", teamSeason.id)
      .eq("season_id", captainMembership.season_id)
      .is("deleted_at", null)
      .order("member_role", { ascending: true })
      .returns<TeamMembership[]>(),
    supabase
      .from("league_group_teams")
      .select("league_group_id, team_season_id")
      .eq("team_season_id", teamSeason.id)
      .is("deleted_at", null)
      .maybeSingle<{ league_group_id: string; team_season_id: string }>(),
    supabase
      .from("team_seasons")
      .select("id, season_id, display_name")
      .eq("team_id", team.id)
      .is("deleted_at", null)
      .returns<OwnTeamSeasonRow[]>(),
    supabase
      .from("app_settings")
      .select("key, value")
      .in("key", Object.values(homepageSettingKeys))
      .is("deleted_at", null)
      .returns<SettingRow[]>(),
  ]);

  if (seasonResult.error) {
    return NextResponse.json({ error: "Sezónu se nepodařilo načíst." }, { status: 500 });
  }

  const memberships = membershipsResult.error ? [] : membershipsResult.data ?? [];
  const playerIds = memberships.map((membership) => membership.player_id);
  const ownTeamSeasons = ownTeamSeasonsResult.error || (ownTeamSeasonsResult.data ?? []).length === 0
    ? [{ id: teamSeason.id, season_id: captainMembership.season_id, display_name: teamSeason.display_name }]
    : ownTeamSeasonsResult.data ?? [];
  const ownTeamSeasonIds = ownTeamSeasons.map((item) => item.id);
  const ownTeamSeasonIdsSet = new Set(ownTeamSeasonIds);
  const matchResult = ownTeamSeasonIds.length > 0
    ? await supabase
        .from("matches")
        .select("*")
        .or(`home_team_id.in.(${ownTeamSeasonIds.join(",")}),away_team_id.in.(${ownTeamSeasonIds.join(",")})`)
        .is("deleted_at", null)
        .order("scheduled_at", { ascending: false })
        .returns<MatchRow[]>()
    : { data: [] as MatchRow[], error: null };
  if (matchResult.error) {
    return NextResponse.json({ error: "Zápasy se nepodařilo načíst." }, { status: 500 });
  }
  const matchRows = matchResult.data ?? [];
  const matchIds = matchRows.map((match) => match.id);
  const matchRescheduleRequestsResult = matchIds.length > 0
    ? await supabase
        .from("match_reschedule_requests")
        .select("id, match_id, requested_by_side, current_scheduled_at, requested_scheduled_at, reason, status, opponent_reviewed_at, opponent_review_note, reviewed_at, review_note, created_at")
        .in("match_id", matchIds)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .returns<MatchRescheduleRequestRow[]>()
    : { data: [] as MatchRescheduleRequestRow[], error: null };
  const matchTeamSeasonIds = Array.from(
    new Set(
      matchRows.flatMap((match) => [match.home_team_id, match.away_team_id]),
    ),
  );
  const [playersResult, groupResult, resultsResult, matchTeamSeasonsResult, seasonMembershipsResult, allPlayersResult, matchGamesResult, matchAchievementsResult] = await Promise.all([
    playerIds.length > 0
      ? supabase
          .from("players")
          .select("id, display_name, email, phone, is_active")
          .in("id", playerIds)
          .is("deleted_at", null)
          .returns<PlayerRow[]>()
      : Promise.resolve({ data: [] as PlayerRow[], error: null }),
    assignmentResult.data?.league_group_id
      ? supabase
          .from("league_groups")
          .select("id, name, league_id")
          .eq("id", assignmentResult.data.league_group_id)
          .is("deleted_at", null)
          .maybeSingle<{ id: string; name: string; league_id: string }>()
      : Promise.resolve({ data: null, error: null }),
    matchIds.length > 0
      ? supabase
          .from("match_results")
          .select("match_id, home_points, away_points")
          .in("match_id", matchIds)
          .is("deleted_at", null)
          .returns<MatchResultRow[]>()
      : Promise.resolve({ data: [] as MatchResultRow[], error: null }),
    matchTeamSeasonIds.length > 0
      ? supabase
          .from("team_seasons")
          .select("id, team_id, display_name, home_venue")
          .in("id", matchTeamSeasonIds)
          .is("deleted_at", null)
          .returns<TeamSeasonRow[]>()
      : Promise.resolve({ data: [] as TeamSeasonRow[], error: null }),
    supabase
      .from("team_memberships")
      .select("player_id, team_season_id")
      .eq("season_id", captainMembership.season_id)
      .is("left_on", null)
      .is("deleted_at", null)
      .returns<ActivePlayerMembershipRow[]>(),
    supabase
      .from("players")
      .select("id, display_name, first_name, last_name, email, phone, residence, date_of_birth")
      .is("deleted_at", null)
      .order("display_name", { ascending: true })
      .returns<AvailablePlayerRow[]>(),
    matchIds.length > 0
      ? supabase
          .from("match_games")
          .select("id, match_id, game_type, home_legs, away_legs, winner_side")
          .in("match_id", matchIds)
          .is("deleted_at", null)
          .returns<MatchGameRow[]>()
      : Promise.resolve({ data: [] as MatchGameRow[], error: null }),
    matchIds.length > 0
      ? supabase
          .from("match_game_achievements")
          .select("match_id, player_id, achievement_type, achievement_count")
          .in("match_id", matchIds)
          .is("deleted_at", null)
          .returns<MatchAchievementRow[]>()
      : Promise.resolve({ data: [] as MatchAchievementRow[], error: null }),
  ]);
  const matchGameIds = (matchGamesResult.data ?? []).map((game) => game.id);
  const matchGamePlayersResult = matchGameIds.length > 0
    ? await supabase
        .from("match_game_players")
        .select("match_game_id, side, player_id")
        .in("match_game_id", matchGameIds)
        .is("deleted_at", null)
        .returns<MatchGamePlayerRow[]>()
    : { data: [] as MatchGamePlayerRow[], error: null };
  const activeTeamSeasonIds = Array.from(new Set((seasonMembershipsResult.data ?? []).map((membership) => membership.team_season_id)));
  const activeTeamSeasonsResult = activeTeamSeasonIds.length > 0
    ? await supabase
        .from("team_seasons")
        .select("id, team_id, display_name")
        .in("id", activeTeamSeasonIds)
        .is("deleted_at", null)
        .returns<TeamSeasonNameRow[]>()
    : { data: [] as TeamSeasonNameRow[], error: null };
  const activeTeamIds = Array.from(new Set((activeTeamSeasonsResult.data ?? []).map((teamSeason) => teamSeason.team_id)));
  const matchTeamIds = Array.from(new Set((matchTeamSeasonsResult.data ?? []).map((teamSeason) => teamSeason.team_id)));
  const activeTeamsResult = activeTeamIds.length > 0
    ? await supabase
        .from("teams")
        .select("id, name")
        .in("id", activeTeamIds)
        .is("deleted_at", null)
        .returns<TeamNameRow[]>()
    : { data: [] as TeamNameRow[], error: null };
  const matchTeamsResult = matchTeamIds.length > 0
    ? await supabase
        .from("teams")
        .select("*")
        .in("id", matchTeamIds)
        .is("deleted_at", null)
        .returns<Array<TeamNameRow & TeamVenueFields>>()
    : { data: [] as Array<TeamNameRow & TeamVenueFields>, error: null };
  const leagueResult = groupResult.data?.league_id
    ? await supabase
        .from("leagues")
        .select("id, name")
        .eq("id", groupResult.data.league_id)
        .is("deleted_at", null)
        .maybeSingle<{ id: string; name: string }>()
    : { data: null, error: null };

  const playerById = new Map((playersResult.data ?? []).map((player) => [player.id, player]));
  const seasonById = new Map((seasonsResult.data ?? []).map((season) => [season.id, season]));
  const resultsByMatchId = new Map((resultsResult.data ?? []).map((result) => [result.match_id, result]));
  const matchTeamSeasonById = new Map((matchTeamSeasonsResult.data ?? []).map((teamSeason) => [teamSeason.id, teamSeason]));
  const activeMembershipByPlayerId = new Map((seasonMembershipsResult.data ?? []).map((membership) => [membership.player_id, membership]));
  const activeTeamSeasonById = new Map((activeTeamSeasonsResult.data ?? []).map((teamSeason) => [teamSeason.id, teamSeason]));
  const activeTeamById = new Map((activeTeamsResult.data ?? []).map((activeTeam) => [activeTeam.id, activeTeam]));
  const matchTeamById = new Map((matchTeamsResult.data ?? []).map((team) => [team.id, team]));
  if (matchTeamSeasonsResult.error || matchTeamsResult.error) {
    return NextResponse.json({ error: "Hrací místa soupeřů se nepodařilo načíst." }, { status: 500 });
  }
  const matchTeamName = (teamSeasonId: string, fallback: string) => {
    const teamSeason = matchTeamSeasonById.get(teamSeasonId);
    const team = teamSeason ? matchTeamById.get(teamSeason.team_id) : null;

    return teamSeason?.display_name || team?.name || fallback;
  };
  const availablePlayers = (allPlayersResult.data ?? [])
    .map((player) => ({
      id: player.id,
      displayName: player.display_name,
      firstName: player.first_name,
      lastName: player.last_name,
      email: player.email,
      phone: player.phone,
      residence: player.residence,
      dateOfBirth: player.date_of_birth,
      currentTeamName: (() => {
        const membership = activeMembershipByPlayerId.get(player.id);
        if (!membership) return null;
        const playerTeamSeason = activeTeamSeasonById.get(membership.team_season_id);
        return playerTeamSeason?.display_name || (playerTeamSeason ? activeTeamById.get(playerTeamSeason.team_id)?.name : null) || "Jiný tým";
      })(),
      isCurrentTeamPlayer: activeMembershipByPlayerId.get(player.id)?.team_season_id === teamSeason.id,
    }));
  const publicSettings = settingsResult.error ? publicSettingsFromRows(null) : publicSettingsFromRows(settingsResult.data);
  const roleOrder = { captain: 0, assistant_captain: 1, player: 2 };
  const roster = memberships
    .map((membership) => {
      const player = playerById.get(membership.player_id);
      return {
        id: membership.id,
        playerId: membership.player_id,
        displayName: player?.display_name ?? "Neznámý hráč",
        email: player?.email ?? null,
        phone: player?.phone ?? null,
        role: membership.member_role,
        roleLabel: roleLabel(membership.member_role),
        statusLabel: membership.left_on ? "Neaktivní" : player?.is_active === false ? "Neaktivní hráč" : "Aktivní",
        joinedOn: membership.joined_on,
        leftOn: membership.left_on,
      };
    })
    .sort((first, second) => roleOrder[first.role] - roleOrder[second.role] || first.displayName.localeCompare(second.displayName, "cs"));

  const matchGamesByMatchId = new Map<string, MatchGameRow[]>();
  (matchGamesResult.data ?? []).forEach((game) => {
    matchGamesByMatchId.set(game.match_id, [...(matchGamesByMatchId.get(game.match_id) ?? []), game]);
  });
  const matchGamePlayersByGameId = new Map<string, MatchGamePlayerRow[]>();
  (matchGamePlayersResult.data ?? []).forEach((gamePlayer) => {
    matchGamePlayersByGameId.set(gamePlayer.match_game_id, [
      ...(matchGamePlayersByGameId.get(gamePlayer.match_game_id) ?? []),
      gamePlayer,
    ]);
  });
  const achievementsByMatchAndPlayer = new Map<string, MatchAchievementRow[]>();
  (matchAchievementsResult.data ?? []).forEach((achievement) => {
    const key = `${achievement.match_id}:${achievement.player_id}`;
    achievementsByMatchAndPlayer.set(key, [...(achievementsByMatchAndPlayer.get(key) ?? []), achievement]);
  });
  const playerUsefulnessForMatch = (match: MatchRow, ownSide: MatchSide) => {
    const stats = new Map<string, {
      playerId: string;
      displayName: string;
      playedMatches: number;
      wonMatches: number;
      lostMatches: number;
      wonLegs: number;
      lostLegs: number;
      score95Plus: number;
      score133Plus: number;
      score171Plus: number;
      checkout100Plus: number;
    }>();

    (matchGamesByMatchId.get(match.id) ?? [])
      .filter((game) => game.game_type === "singles" && game.winner_side)
      .forEach((game) => {
        (matchGamePlayersByGameId.get(game.id) ?? [])
          .filter((gamePlayer) => gamePlayer.side === ownSide)
          .forEach((gamePlayer) => {
            const player = playerById.get(gamePlayer.player_id);
            const current = stats.get(gamePlayer.player_id) ?? {
              playerId: gamePlayer.player_id,
              displayName: player?.display_name ?? "Neznámý hráč",
              playedMatches: 0,
              wonMatches: 0,
              lostMatches: 0,
              wonLegs: 0,
              lostLegs: 0,
              score95Plus: 0,
              score133Plus: 0,
              score171Plus: 0,
              checkout100Plus: 0,
            };
            const wonLegs = gamePlayer.side === "home" ? game.home_legs : game.away_legs;
            const lostLegs = gamePlayer.side === "home" ? game.away_legs : game.home_legs;
            current.playedMatches += 1;
            current.wonLegs += wonLegs;
            current.lostLegs += lostLegs;
            if (game.winner_side === gamePlayer.side) current.wonMatches += 1;
            else current.lostMatches += 1;
            stats.set(gamePlayer.player_id, current);
          });
      });

    Array.from(stats.values()).forEach((stat) => {
      (achievementsByMatchAndPlayer.get(`${match.id}:${stat.playerId}`) ?? []).forEach((achievement) => {
        if (achievement.achievement_type === "score_95_plus") stat.score95Plus += achievement.achievement_count;
        if (achievement.achievement_type === "score_133_plus") stat.score133Plus += achievement.achievement_count;
        if (achievement.achievement_type === "score_171_plus") stat.score171Plus += achievement.achievement_count;
        if (achievement.achievement_type === "checkout_100_plus") stat.checkout100Plus += achievement.achievement_count;
      });
    });

    return Array.from(stats.values())
      .map((stat) => ({
        playerId: stat.playerId,
        displayName: stat.displayName,
        playedMatches: stat.playedMatches,
        wonMatches: stat.wonMatches,
        lostMatches: stat.lostMatches,
        usefulnessScore: calculateUsefulnessScore(stat, Math.max(4, stat.playedMatches)),
      }))
      .sort((first, second) => {
        const usefulnessDiff = second.usefulnessScore - first.usefulnessScore;
        if (usefulnessDiff !== 0) return usefulnessDiff;
        const winsDiff = second.wonMatches - first.wonMatches;
        if (winsDiff !== 0) return winsDiff;
        return first.displayName.localeCompare(second.displayName, "cs");
      });
  };

  const matches = matchRows.map((match) => {
    const homeSeason = matchTeamSeasonById.get(match.home_team_id);
    const homeTeam = homeSeason ? matchTeamById.get(homeSeason.team_id) : null;
    const venues = teamVenues(homeTeam, homeSeason?.home_venue);
    const result = resultsByMatchId.get(match.id) ?? null;
    const isHome = ownTeamSeasonIdsSet.has(match.home_team_id);
    const ownSide: MatchSide = isHome ? "home" : "away";
    const opponentId = isHome ? match.away_team_id : match.home_team_id;
    const matchSeason = seasonById.get(match.season_id);
    const homeTeamName = matchTeamName(match.home_team_id, "Domácí");
    const awayTeamName = matchTeamName(match.away_team_id, "Hosté");
    return {
      id: match.id,
      teamSeasonId: isHome ? match.home_team_id : match.away_team_id,
      seasonId: match.season_id,
      seasonName: matchSeason?.name ?? "Sezóna",
      roundNumber: match.round_number,
      scheduledAt: match.scheduled_at,
      playedAt: match.played_at,
      status: match.status,
      statusLabel: statusLabel(match.status),
      venue: matchVenue(match.venue_override, venues[0]),
      venueOverride: match.venue_override ?? null,
      availableVenues: venues,
      canChangeVenue: match.home_team_id === teamSeason.id && match.status === "scheduled",
      side: isHome ? "Domácí" : "Hosté",
      homeTeamName,
      awayTeamName,
      opponentName: matchTeamName(opponentId, "Soupeř"),
      result: result ? `${result.home_points}:${result.away_points}` : null,
      playerUsefulness: playerUsefulnessForMatch(match, ownSide),
    };
  });
  const matchById = new Map(matchRows.map((match) => [match.id, match]));
  const matchRescheduleRequests = matchRescheduleRequestsResult.error
    ? []
    : (matchRescheduleRequestsResult.data ?? []).map((rescheduleRequest) => {
        const match = matchById.get(rescheduleRequest.match_id) ?? null;
        const ownSide: MatchSide | null = match
          ? ownTeamSeasonIdsSet.has(match.home_team_id)
            ? "home"
            : ownTeamSeasonIdsSet.has(match.away_team_id)
              ? "away"
              : null
          : null;
        const homeTeamName = match ? matchTeamName(match.home_team_id, "Domácí") : "Domácí";
        const awayTeamName = match ? matchTeamName(match.away_team_id, "Hosté") : "Hosté";

        return {
          id: rescheduleRequest.id,
          matchId: rescheduleRequest.match_id,
          requestedBySide: rescheduleRequest.requested_by_side,
          currentScheduledAt: rescheduleRequest.current_scheduled_at,
          requestedScheduledAt: rescheduleRequest.requested_scheduled_at,
          reason: rescheduleRequest.reason,
          status: rescheduleRequest.status,
          opponentReviewedAt: rescheduleRequest.opponent_reviewed_at,
          opponentReviewNote: rescheduleRequest.opponent_review_note,
          reviewedAt: rescheduleRequest.reviewed_at,
          reviewNote: rescheduleRequest.review_note,
          createdAt: rescheduleRequest.created_at,
          canOpponentReview:
            rescheduleRequest.status === "opponent_pending" &&
            ownSide !== null &&
            rescheduleRequest.requested_by_side !== null &&
            ownSide !== rescheduleRequest.requested_by_side,
          isOwnRequest:
            ownSide !== null &&
            rescheduleRequest.requested_by_side !== null &&
            ownSide === rescheduleRequest.requested_by_side,
          match: match
            ? {
                roundNumber: match.round_number,
                homeTeamName,
                awayTeamName,
                seasonName: seasonById.get(match.season_id)?.name ?? "Sezóna",
              }
            : null,
        };
      });

  return NextResponse.json({
    seasons: (seasonsResult.data ?? [])
      .filter((season) => ownTeamSeasons.some((item) => item.season_id === season.id))
      .map((season) => ({
        id: season.id,
        name: season.name,
        isActive: season.is_active,
      })),
    activeSeasonId: captainMembership.season_id,
    team: {
      id: team.id,
      teamSeasonId: teamSeason.id,
      name: teamSeason.display_name || team.name,
      logoUrl: team.logo_url ?? null,
      publicDescription: team.public_description ?? "",
      homeVenue: team.playing_venue_address ?? teamSeason.home_venue ?? "",
      homeVenues: teamVenues(team, teamSeason.home_venue),
      publicContactEmail: team.public_contact_email ?? teamSeason.contact_email ?? "",
      websiteUrl: team.website_url ?? "",
      seasonName: seasonResult.data?.name ?? "Sezóna",
      registrationStatus: teamSeason.registration_status,
      registrationSubmittedAt: teamSeason.registration_submitted_at,
      registrationReviewedAt: teamSeason.registration_reviewed_at,
      registrationNote: teamSeason.registration_note ?? "",
      registrationAdminNote: teamSeason.registration_admin_note ?? "",
      publicDetailHref: `/tymy/${team.id}`,
      rosterHref: "/muj-tym/soupiska",
      competitionHref: groupResult.data ? `/tabulky?season_id=${captainMembership.season_id}&league_id=${groupResult.data.league_id}&group_id=${groupResult.data.id}` : "/tabulky",
    },
    competition: groupResult.data && leagueResult.data ? {
      seasonId: captainMembership.season_id,
      seasonName: seasonResult.data?.name ?? "Sezóna",
      leagueId: leagueResult.data.id,
      leagueName: leagueResult.data.name,
      groupId: groupResult.data.id,
      groupName: groupResult.data.name,
      href: `/tabulky?season_id=${captainMembership.season_id}&league_id=${leagueResult.data.id}&group_id=${groupResult.data.id}`,
    } : null,
    roster,
    matches,
    availablePlayers,
    requests: requestsResult.error ? [] : requestsResult.data ?? [],
    matchRescheduleRequests,
    competitionRulesFileName: publicSettings.competitionRulesFileName,
    competitionRulesFileUrl: publicSettings.competitionRulesFileUrl,
  });
}

export async function POST(request: Request) {
  const context = await getCaptainContext(request);
  if (context.response) return context.response;

  const body = (await request.json().catch(() => null)) as UpdateCaptainTeamBody | null;
  const action = optionalString(body?.action);

  if (action === "remove_roster_member") {
    const membershipId = optionalString(body?.membership_id);
    if (!membershipId) {
      return NextResponse.json({ error: "Vyberte hráče ze soupisky." }, { status: 400 });
    }

    const { supabase, captainMembership, teamSeason } = context;
    if (!["draft", "returned"].includes(teamSeason.registration_status)) {
      return NextResponse.json(
        { error: "Soupisku lze upravovat pouze před odesláním ke schválení." },
        { status: 400 },
      );
    }

    const { data: membership, error: membershipError } = await supabase
      .from("team_memberships")
      .select("id, team_season_id, season_id, player_id, member_role, joined_on, left_on")
      .eq("id", membershipId)
      .eq("team_season_id", teamSeason.id)
      .eq("season_id", captainMembership.season_id)
      .is("deleted_at", null)
      .maybeSingle<TeamMembership>();

    if (membershipError) {
      return NextResponse.json({ error: membershipError.message }, { status: 500 });
    }

    if (!membership) {
      return NextResponse.json({ error: "Hráč v soupisce nebyl nalezen." }, { status: 404 });
    }

    if (membership.left_on) {
      return NextResponse.json({ error: "Hráč už je v soupisce vedený jako neaktivní." }, { status: 400 });
    }

    if (membership.id === captainMembership.id || membership.member_role === "captain") {
      return NextResponse.json(
        { error: "Kapitána nelze vyřadit touto akcí. Nejdříve změňte kapitána v administraci týmu." },
        { status: 400 },
      );
    }

    const { error } = await supabase
      .from("team_memberships")
      .update({ left_on: membershipEndDate(membership.joined_on) })
      .eq("id", membership.id)
      .is("deleted_at", null);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  }

  if (action !== "submit_season_registration") {
    return NextResponse.json({ error: "Neznámá akce." }, { status: 400 });
  }

  const { supabase, teamSeason } = context;
  if (!["draft", "returned"].includes(teamSeason.registration_status)) {
    return NextResponse.json(
      { error: "Účast týmu v sezóně už byla odeslána nebo schválena." },
      { status: 400 },
    );
  }

  const note = optionalString(body?.registration_note);
  const rulesAccepted = booleanValue(body?.rules_accepted);
  const wantsMajorTournament = booleanValue(body?.wants_major_tournament);

  if (!rulesAccepted) {
    return NextResponse.json(
      { error: "Pro odeslání soupisky je potřeba souhlas s pravidly soutěže." },
      { status: 400 },
    );
  }

  const { error } = await supabase
    .from("team_seasons")
    .update({
      registration_status: "submitted",
      registration_submitted_at: new Date().toISOString(),
      registration_note: registrationNoteWithMajor(note, wantsMajorTournament),
      registration_admin_note: null,
    })
    .eq("id", teamSeason.id)
    .is("deleted_at", null);

  if (isMissingTeamSeasonRegistrationColumn(error?.message)) {
    return NextResponse.json(
      {
        error:
          "V databázi chybí sloupce pro potvrzení účasti. Spusťte SQL soubor supabase/apply_team_season_registration_status_in_dashboard.sql.",
      },
      { status: 500 },
    );
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request) {
  const context = await getCaptainContext(request);
  if (context.response) return context.response;

  const body = (await request.json().catch(() => null)) as UpdateCaptainTeamBody | null;
  const publicContactEmail = optionalEmail(body?.public_contact_email);
  if (publicContactEmail === "invalid") {
    return NextResponse.json({ error: "Zadejte platný veřejný kontaktní email." }, { status: 400 });
  }

  const { supabase, teamSeason, team } = context;
  const websiteUrl = optionalString(body?.website_url);
  if (body?.home_venues !== undefined && (
    !Array.isArray(body.home_venues) || body.home_venues.length > 20 ||
    body.home_venues.some((venue) => typeof venue !== "string" || venue.trim().length > 500)
  )) {
    return NextResponse.json({ error: "Zadejte nejvýše 20 hracích míst, každé do 500 znaků." }, { status: 400 });
  }
  const venues = body?.home_venues === undefined
    ? teamVenues({ playing_venue_address: optionalString(body?.home_venue), additional_playing_venues: team.additional_playing_venues })
    : [...new Set((body.home_venues as string[]).map((venue) => venue.trim()).filter(Boolean))];
  const homeVenue = venues[0] ?? null;
  const publicDescription = optionalString(body?.public_description);

  const { error: teamError } = await supabase
    .from("teams")
    .update({
      playing_venue_address: homeVenue,
      additional_playing_venues: venues.slice(1),
      public_description: publicDescription,
      public_contact_email: publicContactEmail,
      website_url: websiteUrl,
    })
    .eq("id", team.id)
    .is("deleted_at", null);

  if (teamError) {
    return NextResponse.json({ error: teamError.message }, { status: 500 });
  }

  const { error: teamSeasonError } = await supabase
    .from("team_seasons")
    .update({
      home_venue: homeVenue,
      contact_email: publicContactEmail,
    })
    .eq("id", teamSeason.id)
    .is("deleted_at", null);

  if (teamSeasonError) {
    return NextResponse.json({ error: teamSeasonError.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
