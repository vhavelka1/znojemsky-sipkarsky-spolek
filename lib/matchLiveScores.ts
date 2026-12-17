type ScoreGame = {
  id: string | null;
  order_number: number;
  updated_at: string | null;
  game_type: string;
  home_legs: number;
  away_legs: number;
  winner_side: "home" | "away" | null;
};

/** Apply only public score fields; never overwrite a local draft or a newer row. */
export function mergeLiveScore<T extends ScoreGame>(game: T, row: Record<string, unknown>, protectedFields: ReadonlySet<string>): T {
  if (!game.id || row.id !== game.id || row.order_number !== game.order_number || row.deleted_at !== null) return game;
  if (typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))) return game;
  if (game.updated_at && Date.parse(row.updated_at) <= Date.parse(game.updated_at)) return game;
  if (!Number.isInteger(row.home_legs) || !Number.isInteger(row.away_legs) ||
      Number(row.home_legs) < 0 || Number(row.home_legs) > 3 || Number(row.away_legs) < 0 || Number(row.away_legs) > 3) return game;
  const home = protectedFields.has(`game:${game.order_number}:home_legs`) ? game.home_legs : Number(row.home_legs);
  const away = protectedFields.has(`game:${game.order_number}:away_legs`) ? game.away_legs : Number(row.away_legs);
  const winningLegs = game.game_type === "tiebreak_701" ? 1 : 3;
  const winner = home === winningLegs && away < winningLegs ? "home" : away === winningLegs && home < winningLegs ? "away" : null;
  return { ...game, updated_at: row.updated_at, home_legs: home, away_legs: away, winner_side: winner };
}

/** Keep a live score delivered after a snapshot request began. */
export function preserveNewerLiveScore<T extends ScoreGame>(snapshot: T, current: T): T {
  return mergeLiveScore(snapshot, { ...current, deleted_at: null }, new Set());
}
