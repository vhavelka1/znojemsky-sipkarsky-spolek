/** Saves explicitly edited cells in order. A failure never removes later drafts. */
export async function saveSimpleSheetCells<T>(
  cells: readonly T[],
  save: (cell: T) => Promise<void>,
  onSaved: (cell: T) => void,
): Promise<{ saved: number; error: unknown | null }> {
  let saved = 0;
  for (const cell of cells) {
    try {
      await save(cell);
    } catch (error) {
      return { saved, error };
    }
    onSaved(cell);
    saved++;
  }
  return { saved, error: null };
}
