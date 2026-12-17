import { ReactNode } from "react";
import { AutosaveNumberField, type NumberFieldBaseline } from "./SimpleNumberField";
import { Card } from "@/components/ui/admin";
import { calculateUsefulnessScore } from "@/lib/playerUsefulness";

export type MatchStatus = "scheduled" | "played" | "awaiting_confirmation" | "confirmed" | "cancelled";
export type MatchGameType = "singles" | "doubles" | "cricket" | "tiebreak_701";
export type MatchSide = "home" | "away";
export type HomeSlotCode = "1" | "2" | "3" | "4";
export type AwaySlotCode = "A" | "B" | "C" | "D";
export type SlotCode = HomeSlotCode | AwaySlotCode;
export type AchievementType =
  | "score_95_plus"
  | "score_133_plus"
  | "score_171_plus"
  | "checkout_100_plus";

export type SheetGame = {
  id: string | null;
  updated_at: string | null;
  game_type: MatchGameType;
  order_number: number;
  home_legs: number;
  away_legs: number;
  winner_side: MatchSide | null;
  home_player_ids: string[];
  away_player_ids: string[];
  home_slot_codes: SlotCode[];
  away_slot_codes: SlotCode[];
};

export type SheetAchievement = {
  id?: string;
  match_game_id?: string | null;
  order_number?: number;
  player_id: string;
  achievement_type: AchievementType;
  achievement_count: number;
};

export type Player = { id: string; display_name: string };
export type Score = { home_points: number; away_points: number; home_legs: number; away_legs: number };

type Block = {
  blockNumber: number;
  title: string;
  subtitle: string;
  orders: number[];
  revealSegments?: Array<{ blockNumber: number; orders: number[] }>;
  highlighted?: boolean;
};

export type SheetDisagreement = { id: string; field_key: string; value: number; revision: string; home_confirmed_by: string | null; away_confirmed_by: string | null };

type MatchSheetProps = {
  achievements: SheetAchievement[];
  disagreements?: SheetDisagreement[];
  onConfirmDisagreement?: (entry: SheetDisagreement) => void;
  awayPlayers: Player[];
  awayTeamLogoUrl?: string | null;
  blockReveals?: Array<{ side: MatchSide; block_number: number; revealed_at: string }>;
  canManageBothSides?: boolean;
  games: SheetGame[];
  homePlayers: Player[];
  homeTeamLogoUrl?: string | null;
  isRevealSaving?: boolean;
  lineupRevealSchemaReady?: boolean;
  lineupsVisibleForAll?: boolean;
  lockedSides?: MatchSide[];
  onRevealLineup?: (side: MatchSide, blockNumber: number, orders: number[]) => void;
  onBlockSave?: (blockNumber: number, orders: number[]) => void;
  isBlockSaving?: boolean;
  playerLabel?: (player: Player) => string;
  readOnly?: boolean;
  error?: string | null;
  viewerSide?: MatchSide | null;
  onDraftChange?: (key: string, dirty: boolean) => void;
  onAchievementCommit?: (orderNumber: number, playerId: string, type: AchievementType, count: number, baseline: NumberFieldBaseline) => Promise<void>;
  onLegsCommit?: (game: SheetGame, side: "home_legs" | "away_legs", value: number, baseline: NumberFieldBaseline) => Promise<void>;
  onPlayerChange?: (game: SheetGame, side: MatchSide, index: number, playerId: string) => void;
  onPlayerBlur?: (game: SheetGame, side: MatchSide, index: number) => void;
  onPlayerFocus?: (game: SheetGame, side: MatchSide, index: number) => void;
  playerUsesDifferentSlot?: (side: MatchSide, slotCode: SlotCode, playerId: string) => boolean;
};

type MatchStatisticsProps = {
  achievements: SheetAchievement[];
  games?: SheetGame[];
  homePlayers: Player[];
  awayPlayers: Player[];
  statistics: Array<{
    player_id: string;
    played_matches: number;
    won_matches: number;
    lost_matches: number;
    played_legs: number;
    won_legs: number;
    lost_legs: number;
  }>;
  playerLabel?: (player: Player) => string;
};

type MatchStatistic = MatchStatisticsProps["statistics"][number];

type StatisticRow = {
  player: Player;
  statistic: Omit<MatchStatistic, "player_id">;
  totals: number[];
  usefulnessScore: number;
};

export const statusLabels: Record<MatchStatus, string> = {
  scheduled: "naplánováno",
  played: "odehráno",
  awaiting_confirmation: "čeká na potvrzení",
  confirmed: "potvrzeno",
  cancelled: "zrušeno",
};

export const gameTypeLabels: Record<MatchGameType, string> = {
  singles: "Dvouhra",
  doubles: "Čtyřhra",
  cricket: "Kriket",
  tiebreak_701: "Rozstřel 701 DO",
};

export const achievementLabels: Record<AchievementType, string> = {
  score_95_plus: "95+",
  score_133_plus: "133+",
  score_171_plus: "171+",
  checkout_100_plus: "Zavření 100+",
};

export const achievementTypes = Object.keys(achievementLabels) as AchievementType[];
export const paperAchievementTypes: AchievementType[] = [
  "score_171_plus",
  "score_133_plus",
  "score_95_plus",
  "checkout_100_plus",
];
export const homeSlotCodes: HomeSlotCode[] = ["1", "2", "3", "4"];
export const awaySlotCodes: AwaySlotCode[] = ["A", "B", "C", "D"];
export const singlesSlotPairs = new Map<number, [HomeSlotCode, AwaySlotCode]>([
  [1, ["1", "A"]], [2, ["2", "B"]], [3, ["3", "C"]], [4, ["4", "D"]],
  [5, ["1", "B"]], [6, ["2", "C"]], [7, ["3", "D"]], [8, ["4", "A"]],
  [11, ["1", "C"]], [12, ["2", "D"]], [13, ["3", "A"]], [14, ["4", "B"]],
  [15, ["1", "D"]], [16, ["2", "A"]], [17, ["3", "B"]], [18, ["4", "C"]],
]);

const blocks: Block[] = [
  { blockNumber: 1, title: "Blok 1", subtitle: "První dvouhry", orders: [1, 2, 3, 4] },
  {
    blockNumber: 2,
    title: "Blok 2",
    subtitle: "Druhé dvouhry",
    orders: [5, 6, 7, 8],
    revealSegments: [
      { blockNumber: 2, orders: [5, 6] },
      { blockNumber: 8, orders: [7, 8] },
    ],
  },
  { blockNumber: 3, title: "Blok 3", subtitle: "Párové hry", orders: [9, 10], highlighted: true },
  {
    blockNumber: 4,
    title: "Blok 4",
    subtitle: "Třetí dvouhry",
    orders: [11, 12, 13, 14],
    revealSegments: [
      { blockNumber: 4, orders: [11, 12] },
      { blockNumber: 5, orders: [13, 14] },
    ],
  },
  {
    blockNumber: 6,
    title: "Blok 5",
    subtitle: "Čtvrté dvouhry",
    orders: [15, 16, 17, 18],
    revealSegments: [
      { blockNumber: 6, orders: [15, 16] },
      { blockNumber: 7, orders: [17, 18] },
    ],
  },
];

const tiebreakBlock: Block = {
  blockNumber: 8,
  title: "Povinně při stavu 9:9",
  subtitle: "Rozstřel 701 DO",
  orders: [19],
  highlighted: true,
};

const inputClass =
  "rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2 text-sm text-[var(--brand-navy)] outline-none focus:border-[var(--brand-blue)]";

export function playerLimitForGame(gameType: MatchGameType) {
  return gameType === "singles" ? 1 : 2;
}

export function normalizeGame(game: SheetGame): SheetGame {
  const limit = playerLimitForGame(game.game_type);

  return {
    ...game,
    home_player_ids: game.home_player_ids.slice(0, limit),
    away_player_ids: game.away_player_ids.slice(0, limit),
    home_slot_codes: game.home_slot_codes.slice(0, limit),
    away_slot_codes: game.away_slot_codes.slice(0, limit),
  };
}

export function getWinner(game: Pick<SheetGame, "game_type" | "home_legs" | "away_legs">) {
  const winningLegs = game.game_type === "tiebreak_701" ? 1 : 3;
  if (game.home_legs === winningLegs && game.away_legs < winningLegs) return "home";
  if (game.away_legs === winningLegs && game.home_legs < winningLegs) return "away";
  return null;
}

export function calculateScore(games: SheetGame[]): Score {
  return games.reduce(
    (score, game) => {
      const winner = getWinner(game);
      if (winner === "home") score.home_points += 1;
      if (winner === "away") score.away_points += 1;
      score.home_legs += game.home_legs;
      score.away_legs += game.away_legs;
      return score;
    },
    { home_points: 0, away_points: 0, home_legs: 0, away_legs: 0 },
  );
}

export function sheetTiebreakNeeded(_games: SheetGame[]) {
  void _games;
  return false;
}

export function sheetTiebreakPlayed(games: SheetGame[]) {
  const tiebreak = games.find((game) => game.order_number === 19 || game.game_type === "tiebreak_701");
  return tiebreak ? getWinner(tiebreak) !== null : false;
}

function defaultPlayerLabel(player: Player) {
  return player.display_name;
}

function ReadOnlyValue({ children }: { children: ReactNode }) {
  return (
    <span className="block min-h-8 rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2 text-xs font-semibold text-[var(--brand-navy)]">
      {children || "-"}
    </span>
  );
}

function HiddenLineupValue() {
  return (
    <span className="block h-8 rounded-xl border border-dashed border-slate-300 bg-[repeating-linear-gradient(135deg,#e2e8f0_0,#e2e8f0_8px,#f8fafc_8px,#f8fafc_16px)] px-3 py-2">
      <span className="sr-only">Nasazení zatím není zobrazené.</span>
    </span>
  );
}

function TeamHeader({ label, logoUrl }: { label: string; logoUrl?: string | null }) {
  return (
    <span className="flex items-center justify-center gap-3">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" className="h-10 w-10 rounded-full border border-white bg-white object-contain p-1 shadow-sm" src={logoUrl} />
      ) : (
        <span className="h-10 w-10 rounded-full border border-white bg-white shadow-sm" />
      )}
      <span>{label}</span>
    </span>
  );
}

export function MatchInfo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold text-[var(--admin-muted)]">{label}</p>
      <p className="mt-1 font-semibold text-[var(--brand-navy)]">{children}</p>
    </div>
  );
}

export function MatchSheet({
  achievements,
  disagreements = [],
  onConfirmDisagreement,
  awayPlayers,
  awayTeamLogoUrl = null,
  blockReveals = [],
  canManageBothSides = true,
  games,
  homePlayers,
  homeTeamLogoUrl = null,
  isRevealSaving = false,
  lineupsVisibleForAll = false,
  lockedSides = [],
  onRevealLineup,
  onBlockSave,
  isBlockSaving = false,
  playerLabel = defaultPlayerLabel,
  readOnly = false,
  viewerSide = null,
  onDraftChange,
  onAchievementCommit,
  onLegsCommit,
  onPlayerChange,
  onPlayerBlur,
  onPlayerFocus,
  playerUsesDifferentSlot = () => false,
}: MatchSheetProps) {
  const tiebreakNeeded = sheetTiebreakNeeded(games);
  const showTiebreak = tiebreakNeeded && (!readOnly || sheetTiebreakPlayed(games));
  const visibleBlocks = showTiebreak ? [...blocks, tiebreakBlock] : blocks;
  const revealKeys = new Set(blockReveals.map((reveal) => `${reveal.side}:${reveal.block_number}`));
  const lockedSideSet = new Set(lockedSides);

  function isLineupRevealed(side: MatchSide, blockNumber: number) {
    return revealKeys.has(`${side}:${blockNumber}`);
  }

  function isBlockMutuallyRevealed(blockNumber: number) {
    return isLineupRevealed("home", blockNumber) && isLineupRevealed("away", blockNumber);
  }

  function canSeeLineup(side: MatchSide, blockNumber: number) {
    return lineupsVisibleForAll || canManageBothSides || viewerSide === side || isBlockMutuallyRevealed(blockNumber);
  }

  function canEditLineup(side: MatchSide) {
    return !readOnly && (canManageBothSides || (viewerSide !== null && !lockedSideSet.has(side)));
  }

  function canEditAchievements(side: MatchSide) {
    return !readOnly && (canManageBothSides || (viewerSide !== null && !lockedSideSet.has(side)));
  }

  function canEditLegs() {
    return !readOnly && (canManageBothSides || (viewerSide !== null && !lockedSideSet.has(viewerSide)));
  }

  function disagreementFor(key: string) {
    const entry = disagreements.find((item) => item.field_key === key);
    if (!entry) return undefined;
    return { value: entry.value, homeConfirmed: Boolean(entry.home_confirmed_by), awayConfirmed: Boolean(entry.away_confirmed_by),
      canConfirm: Boolean(viewerSide && onConfirmDisagreement && !(viewerSide === "home" ? entry.home_confirmed_by : entry.away_confirmed_by)),
      onConfirm: () => onConfirmDisagreement?.(entry) };
  }

  function achievementCount(orderNumber: number, playerId: string, type: AchievementType) {
    return achievements.filter(
      (achievement) =>
        achievement.order_number === orderNumber &&
        achievement.player_id === playerId &&
        achievement.achievement_type === type,
    ).reduce((sum, achievement) => sum + achievement.achievement_count, 0);
  }

  function renderAchievementCell(game: SheetGame, side: MatchSide, type: AchievementType, blockNumber: number) {
    if (game.game_type !== "singles") return <span className="block text-center text-[var(--admin-muted)]">-</span>;
    if (!canSeeLineup(side, blockNumber)) return <span className="block text-center text-[var(--admin-muted)]">-</span>;
    const playerId = (side === "home" ? game.home_player_ids : game.away_player_ids)[0] ?? "";
    const value = playerId ? achievementCount(game.order_number, playerId, type) : 0;

    if (readOnly || !canEditAchievements(side)) return <span className="block text-center text-xs font-bold text-[var(--brand-navy)]">{value || "-"}</span>;

    return (
      <AutosaveNumberField
        key={playerId || "empty"}
        label={`${achievementLabels[type]} ${side === "home" ? "domácí" : "hosté"} hra ${game.order_number}`}
        disagreement={disagreementFor(`achievement:${game.order_number}:${playerId}:${type}`)}
        disabled={!playerId || !onAchievementCommit}
        value={value}
        maximum={type === "checkout_100_plus" ? 3 : 2147483647}
        onDraftChange={onDraftChange}
        onCommit={(count, baseline) => onAchievementCommit!(game.order_number, playerId, type, count, baseline)}
      />
    );
  }

  function renderAssignedPlayer(game: SheetGame, side: MatchSide, slotCode: SlotCode, blockNumber: number) {
    const playerIds = side === "home" ? game.home_player_ids : game.away_player_ids;
    const players = side === "home" ? homePlayers : awayPlayers;
    const selectedPlayer = players.find((player) => player.id === playerIds[0]);
    const visible = canSeeLineup(side, blockNumber);
    const editable = canEditLineup(side);

    return (
      <div className="grid grid-cols-[22px_1fr] items-center gap-1">
        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[var(--admin-soft-blue)] px-1 text-[11px] font-bold text-[var(--brand-navy)]">
          {slotCode}
        </span>
        {!visible ? (
          <HiddenLineupValue />
        ) : readOnly || !editable ? (
          <ReadOnlyValue>{selectedPlayer ? playerLabel(selectedPlayer) : ""}</ReadOnlyValue>
        ) : (
          <select
            className={`${inputClass} min-w-0 px-2 py-1.5 text-xs ${!canManageBothSides && viewerSide !== side ? "!bg-slate-200 !text-slate-700" : ""}`}
            value={playerIds[0] ?? ""}
            onBlur={() => onPlayerBlur?.(game, side, 0)}
            onFocus={() => onPlayerFocus?.(game, side, 0)}
            onChange={(event) => onPlayerChange?.(game, side, 0, event.target.value)}
          >
            <option value="">Vyberte hráče</option>
            {players
              .filter((player) => player.id === playerIds[0] || !playerUsesDifferentSlot(side, slotCode, player.id))
              .map((player) => <option key={player.id} value={player.id}>{playerLabel(player)}</option>)}
          </select>
        )}
      </div>
    );
  }

  function renderPairSlots(game: SheetGame, side: MatchSide, blockNumber: number) {
    const playerIds = side === "home" ? game.home_player_ids : game.away_player_ids;
    const players = side === "home" ? homePlayers : awayPlayers;
    const visible = canSeeLineup(side, blockNumber);
    const editable = canEditLineup(side);

    return (
      <div className="grid gap-2">
        {[0, 1].map((index) => {
          const selectedPlayer = players.find((player) => player.id === playerIds[index]);

          if (!visible) {
            return (
              <div className="grid grid-cols-[18px_minmax(0,1fr)] items-center gap-1" key={index}>
                <span className="text-center text-[11px] font-bold text-[var(--admin-muted)]">{index + 1}.</span>
                <HiddenLineupValue />
              </div>
            );
          }

          if (readOnly || !editable) {
            return (
              <div className="grid grid-cols-[28px_minmax(0,1fr)] items-center gap-1" key={index}>
                <span className="text-center text-[11px] font-bold text-[var(--admin-muted)]">{index + 1}.</span>
                <ReadOnlyValue>{selectedPlayer ? playerLabel(selectedPlayer) : ""}</ReadOnlyValue>
              </div>
            );
          }

          return (
            <div className="grid grid-cols-[18px_minmax(0,1fr)] items-center gap-1" key={index}>
              <span className="text-center text-[11px] font-bold text-[var(--admin-muted)]">{index + 1}.</span>
              <select
                aria-label={`${side === "home" ? "Domácí" : "Hosté"} hráč ${index + 1}`}
                className={`${inputClass} min-w-0 px-1 py-1 text-[11px] ${!canManageBothSides && viewerSide !== side ? "!bg-slate-200 !text-slate-700" : ""}`}
                value={playerIds[index] ?? ""}
                onBlur={() => onPlayerBlur?.(game, side, index)}
                onFocus={() => onPlayerFocus?.(game, side, index)}
                onChange={(event) => onPlayerChange?.(game, side, index, event.target.value)}
              >
                <option value="">Vyberte hráče</option>
                {players
                  .filter((player) => player.id === playerIds[index] || !playerIds.includes(player.id))
                  .map((player) => <option key={player.id} value={player.id}>{playerLabel(player)}</option>)}
              </select>
            </div>
          );
        })}
      </div>
    );
  }

  function renderLegs(game: SheetGame) {
    if (!canEditLegs()) return <span className="block text-center text-sm font-black text-[var(--brand-navy)]">{game.home_legs}:{game.away_legs}</span>;

    const maximumLegs = game.game_type === "tiebreak_701" ? 1 : 3;
    return (
      <div className="flex items-start justify-center gap-1">
        {(["home_legs", "away_legs"] as const).map((side, index) => (
          <div key={side} className="flex items-start gap-1">
            {index === 1 ? <span className="pt-1">:</span> : null}
            <AutosaveNumberField
              label={`Legy ${side === "home_legs" ? "domácí" : "hosté"} hra ${game.order_number}`}
              disagreement={disagreementFor(`game:${game.order_number}:${side}`)}
              className={`${inputClass} h-8 w-11 px-1 py-0 text-center text-sm font-semibold`}
              value={game[side]}
              revision={game.updated_at}
              maximum={maximumLegs}
              disabled={!onLegsCommit}
              onDraftChange={onDraftChange}
              onCommit={(value, baseline) => onLegsCommit!(game, side, value, baseline)}
            />
          </div>
        ))}
      </div>
    );
  }

  function cumulativeScoreText(game: SheetGame) {
    const score = calculateScore(games.filter((item) => item.order_number <= game.order_number));
    return score.home_points > 0 || score.away_points > 0 ? `${score.home_points}:${score.away_points}` : "-";
  }

  function renderGame(game: SheetGame, blockNumber: number) {
    const pairGame = game.game_type !== "singles";
    const fixedPair = singlesSlotPairs.get(game.order_number);

    return (
      <tr className="border-t border-[var(--admin-border)]" key={game.order_number}>
        <td className="px-1 py-3 text-center text-xs font-bold text-[var(--brand-navy)]">
          {fixedPair ? `${game.order_number}.` : `${game.order_number}. ${gameTypeLabels[game.game_type]}`}
        </td>
        {paperAchievementTypes.map((type) => (
          <td className="px-0.5 py-2" key={`home:${type}`}>{renderAchievementCell(game, "home", type, blockNumber)}</td>
        ))}
        <td className="px-1 py-3">
          {pairGame ? renderPairSlots(game, "home", blockNumber) : fixedPair ? renderAssignedPlayer(game, "home", fixedPair[0], blockNumber) : null}
        </td>
        <td className="px-1 py-3 text-center text-[11px] font-bold text-[var(--brand-blue)]">
          {fixedPair ? `${fixedPair[0]}:${fixedPair[1]}` : gameTypeLabels[game.game_type]}
        </td>
        <td className="px-1 py-3">
          {pairGame ? renderPairSlots(game, "away", blockNumber) : fixedPair ? renderAssignedPlayer(game, "away", fixedPair[1], blockNumber) : null}
        </td>
        {paperAchievementTypes.map((type) => (
          <td className="px-0.5 py-2" key={`away:${type}`}>{renderAchievementCell(game, "away", type, blockNumber)}</td>
        ))}
        <td className="px-1 py-3">{renderLegs(game)}</td>
        <td className="px-1 py-3 text-center text-xs font-bold text-[var(--brand-navy)]">
          {cumulativeScoreText(game)}
        </td>
      </tr>
    );
  }

  function renderRevealControl(side: MatchSide, blockNumber: number, orders: number[]) {
    const revealed = isLineupRevealed(side, blockNumber);
    const mutuallyRevealed = isBlockMutuallyRevealed(blockNumber);
    const canReveal = !readOnly && (canManageBothSides || (viewerSide !== null && !lockedSideSet.has(side)));
    const isOwnSide = canManageBothSides || viewerSide === side;
    const buttonClass = isOwnSide
      ? "bg-[#EF233C] text-white hover:bg-[#C91D32]"
      : "border border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200";

    if ((lineupsVisibleForAll || mutuallyRevealed) && !canReveal) {
      return (
        <span className="inline-flex min-h-10 items-center rounded-full border border-emerald-200 bg-emerald-50 px-4 text-xs font-black text-emerald-700">
          {lineupsVisibleForAll ? "Nasazení zveřejněno" : "Nasazení potvrzeno oběma"}
        </span>
      );
    }

    if (revealed && !canReveal) {
      return (
        <span className="inline-flex min-h-10 items-center rounded-full border border-amber-200 bg-amber-50 px-4 text-xs font-black text-amber-700">
          Nasazení potvrzeno, čeká na soupeře
        </span>
      );
    }

    if (canReveal) {
      return (
        <button
          className={`inline-flex min-h-10 items-center justify-center rounded-full px-4 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-60 ${buttonClass}`}
          disabled={isRevealSaving || isBlockSaving}
          onClick={() => onRevealLineup?.(side, blockNumber, orders)}
          type="button"
        >
          Uložit a potvrdit sestavu
        </button>
      );
    }

    return (
      <span className="inline-flex min-h-10 items-center rounded-full border border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-500">
        Čeká na potvrzení
      </span>
    );
  }

  function renderRevealControls(blockNumber: number, orders: number[]) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <button type="button" disabled={isBlockSaving} onClick={() => onBlockSave?.(blockNumber, orders)}>Uložit výsledky bloku</button>
        <div className="flex justify-start">{renderRevealControl("home", blockNumber, orders)}</div>
        <div className="flex justify-end">{renderRevealControl("away", blockNumber, orders)}</div>
      </div>
    );
  }

  function renderRevealControlsRow(blockNumber: number, orders: number[]) {
    return (
      <tr className="border-t border-[var(--admin-border)] bg-white" key={`reveal:${blockNumber}`}>
        <td className="px-5 py-4" colSpan={14}>
          {renderRevealControls(blockNumber, orders)}
        </td>
      </tr>
    );
  }

  function renderBlock(block: Block) {
    const blockGames = games.filter((game) => block.orders.includes(game.order_number));
    const score = calculateScore(games.filter((game) => game.order_number <= Math.max(...block.orders)));
    const revealSegments = block.revealSegments ?? [{ blockNumber: block.blockNumber, orders: block.orders }];
    const bottomRevealBlockNumber = revealSegments[revealSegments.length - 1]?.blockNumber ?? block.blockNumber;

    return (
      <Card className={`overflow-hidden p-0 ${block.highlighted ? "border-[#E2C57A] bg-[#fffdf7]" : ""}`}>
        <div className={`flex flex-col gap-3 border-b border-[var(--admin-border)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${block.highlighted ? "bg-[#fbf6e8]" : "bg-white"}`}>
          <div>
            <p className="text-xs font-bold text-[var(--brand-blue)]">{block.title}</p>
            <h3 className="mt-1 text-lg font-bold text-[var(--brand-navy)]">{block.subtitle}</h3>
          </div>
          <div className="flex flex-wrap gap-5 text-sm">
            <span><strong>Průběžný stav:</strong> {score.home_points}:{score.away_points}</span>
            <span><strong>Legy:</strong> {score.home_legs}:{score.away_legs}</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] table-fixed text-left text-xs">
            <thead className="bg-[var(--admin-soft-blue)] text-[var(--admin-muted)]">
              <tr>
                <th className="w-14 px-1 py-2 text-center">Zápas</th>
                {paperAchievementTypes.map((type) => <th className="w-9 px-0.5 py-2 text-center text-[10px]" key={`home:${type}`}><span className="inline-block [writing-mode:vertical-rl] rotate-180">{achievementLabels[type]}</span></th>)}
                <th className="w-56 px-1 py-2 text-center"><TeamHeader label="Domácí" logoUrl={homeTeamLogoUrl} /></th>
                <th className="w-12 px-1 py-2 text-center">Pozice</th>
                <th className="w-56 px-1 py-2 text-center"><TeamHeader label="Hosté" logoUrl={awayTeamLogoUrl} /></th>
                {paperAchievementTypes.map((type) => <th className="w-9 px-0.5 py-2 text-center text-[10px]" key={`away:${type}`}><span className="inline-block [writing-mode:vertical-rl] rotate-180">{achievementLabels[type]}</span></th>)}
                <th className="w-28 px-1 py-2 text-center">Legy</th>
                <th className="w-12 px-1 py-2 text-center">Body</th>
              </tr>
            </thead>
            <tbody>
              {revealSegments.flatMap((segment, index) => {
                const segmentRows = blockGames
                  .filter((game) => segment.orders.includes(game.order_number))
                  .map((game) => renderGame(game, segment.blockNumber));

                if (!readOnly && index < revealSegments.length - 1) {
                  return [...segmentRows, renderRevealControlsRow(segment.blockNumber, segment.orders)];
                }

                return segmentRows;
              })}
            </tbody>
          </table>
        </div>
        {!readOnly ? (
          <div className="grid gap-3 border-t border-[var(--admin-border)] bg-white px-5 py-4 sm:grid-cols-3">
            <button type="button" disabled={isBlockSaving} onClick={() => onBlockSave?.(bottomRevealBlockNumber, revealSegments[revealSegments.length - 1].orders)}>Uložit výsledky bloku</button>
            <div className="flex justify-start">{renderRevealControl("home", bottomRevealBlockNumber, revealSegments[revealSegments.length - 1].orders)}</div>
            <div className="flex justify-end">{renderRevealControl("away", bottomRevealBlockNumber, revealSegments[revealSegments.length - 1].orders)}</div>
          </div>
        ) : null}
      </Card>
    );
  }

  return <div className="flex flex-col gap-6">{visibleBlocks.map((block) => <div key={`${block.title}:${block.orders.join("-")}`}>{renderBlock(block)}</div>)}</div>;
}

export function MatchStatisticsSection({
  achievements,
  awayPlayers,
  games = [],
  homePlayers,
  playerLabel = defaultPlayerLabel,
  statistics,
}: MatchStatisticsProps) {
  const playedPlayerIds = new Set(
    games.flatMap((game) => [...game.home_player_ids, ...game.away_player_ids]).filter(Boolean),
  );
  const statisticsPlayerIds = new Set(
    statistics
      .filter((statistic) => statistic.played_matches > 0 || statistic.played_legs > 0)
      .map((statistic) => statistic.player_id),
  );

  function visiblePlayers(players: Player[]) {
    const visibleIds = playedPlayerIds.size > 0 ? playedPlayerIds : statisticsPlayerIds;
    return players.filter((player) => visibleIds.has(player.id));
  }

  function formatDecimal(value: number) {
    return new Intl.NumberFormat("cs-CZ", {
      maximumFractionDigits: 1,
      minimumFractionDigits: 1,
    }).format(value);
  }

  function buildStatisticRows(players: Player[]): StatisticRow[] {
    return visiblePlayers(players)
      .map((player) => {
        const statistic = statistics.find((item) => item.player_id === player.id) ?? { played_matches: 0, won_matches: 0, lost_matches: 0, played_legs: 0, won_legs: 0, lost_legs: 0 };
        const totals = achievementTypes.map((type) => achievements.filter((item) => item.player_id === player.id && item.achievement_type === type).reduce((sum, item) => sum + item.achievement_count, 0));
        const usefulnessScore = calculateUsefulnessScore(
          {
            playedMatches: statistic.played_matches,
            wonMatches: statistic.won_matches,
            wonLegs: statistic.won_legs,
            lostLegs: statistic.lost_legs,
            score95Plus: totals[achievementTypes.indexOf("score_95_plus")] ?? 0,
            score133Plus: totals[achievementTypes.indexOf("score_133_plus")] ?? 0,
            score171Plus: totals[achievementTypes.indexOf("score_171_plus")] ?? 0,
            checkout100Plus: totals[achievementTypes.indexOf("checkout_100_plus")] ?? 0,
          },
          Math.max(4, statistic.played_matches),
        );

        return { player, statistic, totals, usefulnessScore };
      })
      .sort((first, second) => {
        const usefulnessDiff = second.usefulnessScore - first.usefulnessScore;
        if (usefulnessDiff !== 0) return usefulnessDiff;

        const winsDiff = second.statistic.won_matches - first.statistic.won_matches;
        if (winsDiff !== 0) return winsDiff;

        const legDiff =
          second.statistic.won_legs -
          second.statistic.lost_legs -
          (first.statistic.won_legs - first.statistic.lost_legs);
        if (legDiff !== 0) return legDiff;

        return playerLabel(first.player).localeCompare(playerLabel(second.player), "cs");
      });
  }

  function statisticRows(players: Player[]) {
    return buildStatisticRows(players).map(({ player, statistic, totals, usefulnessScore }) => {
      return (
        <tr className="border-t border-[var(--admin-border)]" key={player.id}>
          <td className="px-3 py-3 font-medium">{playerLabel(player)}</td>
          <td className="px-3 py-3 text-right font-black text-[#EF233C]">{formatDecimal(usefulnessScore)}</td>
          <td className="px-3 py-3 text-right">{statistic.played_matches}</td>
          <td className="px-3 py-3 text-right">{statistic.won_matches}</td>
          <td className="px-3 py-3 text-right">{statistic.lost_matches}</td>
          <td className="px-3 py-3 text-right">{statistic.played_legs}</td>
          <td className="px-3 py-3 text-right">{statistic.won_legs}</td>
          <td className="px-3 py-3 text-right">{statistic.lost_legs}</td>
          {totals.map((total, index) => <td className="px-3 py-3 text-right" key={achievementTypes[index]}>{total}</td>)}
        </tr>
      );
    });
  }

  function statisticsTable(title: string, players: Player[]) {
    const rows = statisticRows(players);

    return (
      <div className="min-w-0">
        <h4 className="font-bold text-[var(--brand-navy)]">{title}</h4>
        <div className="mt-3 max-w-full overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]">
          <table className="min-w-[980px] text-left text-sm">
            <thead className="bg-[var(--admin-soft-blue)] text-[var(--admin-muted)]">
              <tr>
                <th className="px-3 py-3">Hráč</th>
                {["Užitečnost", "OZ", "VZ", "PZ", "OL", "VL", "PL", "95+", "133+", "171+", "Zavření 100+"].map((label) => <th className="px-3 py-3 text-right" key={label}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.length > 0 ? rows : (
                <tr className="border-t border-[var(--admin-border)]">
                  <td className="px-3 py-3 text-sm font-semibold text-[var(--admin-muted)]" colSpan={12}>
                    V této části nejsou žádní nasazení hráči.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return <div className="mt-5 grid min-w-0 gap-7">{statisticsTable("Domácí hráči", homePlayers)}{statisticsTable("Hostující hráči", awayPlayers)}</div>;
}
