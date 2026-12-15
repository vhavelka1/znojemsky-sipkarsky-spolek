export type LineupSide = "home" | "away";
export type LineupViewer = { side: LineupSide | null; canManageBothSides: boolean };

export function lineupBlockForOrder(order: number): number | null {
  if (order >= 1 && order <= 4) return 1;
  if (order >= 5 && order <= 8) return 2;
  if (order >= 9 && order <= 10) return 3;
  if (order >= 11 && order <= 12) return 4;
  if (order >= 13 && order <= 14) return 5;
  if (order >= 15 && order <= 16) return 6;
  if (order >= 17 && order <= 18) return 7;
  return order === 19 ? 8 : null;
}

export function canSeeLineup(viewer: LineupViewer, confirmed: boolean, reveals: ReadonlySet<string>, side: LineupSide, order: number): boolean {
  if (confirmed || viewer.canManageBothSides || viewer.side === side) return true;
  const block = lineupBlockForOrder(order);
  return block !== null && reveals.has(`home:${block}`) && reveals.has(`away:${block}`);
}
