// The wheel's live delta: your time through this lap against your best one at the same place.
const CELLS = 200;

// Fed the distance covered, the clock and your best lap (ms) each frame; gives the gap in ms,
// negative when you're quicker, or null until there's a lap to compare against.
export function deltaTimer(length: number) {
  let lap = NaN;
  let from: number | null = null;
  let was = -Infinity;
  let cells: number[] = [];
  let ref: number[] | null = null;
  return (dist: number, t: number, best: number): number | null => {
    // A restart: the clock's gone back.
    if (t < was) [lap, from, ref] = [NaN, null, null];
    was = t;
    const now = Math.floor(dist / length);
    if (now !== lap) {
      // A lap that just ended on your best time is the one to beat.
      if (now === lap + 1 && from !== null && Math.abs(t - from - best) < 100) ref = cells;
      from = now === lap + 1 ? t : null;
      [lap, cells] = [now, []];
    }
    if (from === null) return null;
    const k = Math.floor((dist / length - now) * CELLS);
    while (cells.length <= k) cells.push(t - from);
    return ref?.[k] === undefined ? null : t - from - ref[k]!;
  };
}
