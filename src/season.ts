// A career season's numbers from its rounds: points by round, head-to-heads, a driver's season,
// who can still win the title and, where this round can decide it, what each result does.
import { POINTS, REAL, SPRINT_POINTS, standings, type Level, type Round } from "./race.ts";

// F1's sprint weekends, in a new season at a distance longer than the sprint.
const SPRINT_ROUNDS = ["shanghai", "miami", "montreal", "silverstone", "zandvoort", "singapore"];
export const sprintRoundsOf = (series: Level, short: boolean, calendar: string[]) =>
  series === "pro" && !short ? calendar.filter((id) => SPRINT_ROUNDS.includes(id)) : [];
// Where a season's sprints stand after `done` rounds: the current weekend's saved result, whether
// its sprint is the next session, and how many sprints are still to be run.
export type Weekend = { pending?: Round; next?: boolean; ahead?: number };
export function weekendOf(
  sprintRounds: string[] = [],
  calendar: string[],
  done: number,
  pending?: Round,
): Weekend {
  const left = calendar.slice(done).filter((id) => sprintRounds.includes(id)).length;
  return {
    pending,
    next: !pending && sprintRounds.includes(calendar[done]!),
    ahead: left - (pending ? 1 : 0),
  };
}
export const sprintPoints = (s: Round | undefined, id: number) =>
  s && !s.none.includes(id) ? (SPRINT_POINTS[s.order.indexOf(id)] ?? 0) : 0;

export const pointsOf = (short: boolean) => (short ? SPRINT_POINTS : POINTS);
// Whether a season's lineup still seats the field at level `lv`: a finished one's doesn't for
// another series, whose roster may be shorter.
export const keepsSeats = (live: boolean, series: Level, lv: Level) => live || series === lv;
// The cars in a season, from its first round.
const fieldOf = (rounds: Round[], pending?: Round) =>
  (rounds[0] ?? pending)?.order.length ?? REAL.length;
// A driver's place in a round (0 for the winner), or null out of the race or disqualified.
export const placeIn = (r: Round, id: number) => (r.none.includes(id) ? null : r.order.indexOf(id));
// The slot it started from (0 for pole), where the round saved its classification.
export const gridIn = (r: Round, id: number) => {
  const g = r.table?.find((row) => row.id === id)?.grid;
  return g ? g - 1 : null;
};

// Each driver's points after each round: [id][k] after k + 1 rounds, a pending sprint making a
// last entry of its own.
export function progression(rounds: Round[], short: boolean, pending?: Round) {
  const pts = pointsOf(short);
  const cars = fieldOf(rounds, pending);
  return [...Array(cars).keys()].map((id) => {
    let sum = 0;
    const by = rounds.map(
      (r) => (sum += (pts[placeIn(r, id) ?? cars] ?? 0) + sprintPoints(r.sprint, id)),
    );
    if (pending) by.push(sum + sprintPoints(pending, id));
    return by;
  });
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// A driver's season: starts, wins, podiums, poles, fastest laps, retirements, points, and the
// average grid slot and finish (1 for first; classified finishes only).
export function season(rounds: Round[], id: number, short: boolean, pending?: Round) {
  const places = rounds.map((r) => placeIn(r, id));
  const finished = places.filter((p): p is number => p !== null);
  const grids = rounds.map((r) => gridIn(r, id)).filter((g): g is number => g !== null);
  const pts = pointsOf(short);
  const sprinted = [...rounds.map((r) => r.sprint), pending];
  return {
    starts: rounds.length,
    wins: finished.filter((p) => p === 0).length,
    podiums: finished.filter((p) => p < 3).length,
    poles: grids.filter((g) => g === 0).length,
    fastest: rounds.filter((r) => r.fastest === id).length,
    dnfs: places.length - finished.length,
    points:
      finished.reduce((s, p) => s + (pts[p] ?? 0), 0) +
      sprinted.reduce((sum, s) => sum + sprintPoints(s, id), 0),
    best: finished.length ? Math.min(...finished) + 1 : null,
    grid: grids.length ? mean(grids)! + 1 : null,
    finish: finished.length ? mean(finished)! + 1 : null,
  };
}

// Two drivers head to head: qualifying (where saved), the race (the better place, a retirement
// behind any finish; both out counts for neither) and each one's season.
export function h2h(rounds: Round[], a: number, b: number, short: boolean, pending?: Round) {
  const quali = [0, 0];
  const race = [0, 0];
  for (const r of rounds) {
    const [ga, gb] = [gridIn(r, a), gridIn(r, b)];
    if (ga !== null && gb !== null) quali[ga < gb ? 0 : 1]!++;
    const [pa, pb] = [placeIn(r, a) ?? Infinity, placeIn(r, b) ?? Infinity];
    if (pa !== pb) race[pa < pb ? 0 : 1]!++;
  }
  const of = (id: number) => season(rounds, id, short, pending);
  return { quali, race, a: of(a), b: of(b) };
}

// The title with `left` rounds to go: each driver's points, the most they can reach, whether that
// still catches the leader, and where they'd finish at their points a round so far.
export function outlook(
  rounds: Round[],
  short: boolean,
  left: number,
  cars?: number,
  { pending, ahead = 0 }: Weekend = {},
) {
  const { drivers } = standings(rounds, short, cars ?? fieldOf(rounds, pending), pending);
  const most = left * pointsOf(short)[0]! + ahead * SPRINT_POINTS[0]!;
  const lead = drivers[0]!.points;
  const rate = (p: number) => (rounds.length ? p / rounds.length : 0);
  return drivers.map(({ k, points }) => ({
    k,
    points,
    max: points + most,
    alive: points + most >= lead,
    projected: Math.round(points + rate(points) * left),
  }));
}

// The most a win in the next session scores, and the most still to come once it's run.
const stakes = (short: boolean, left: number, { next, ahead = 0 }: Weekend) => {
  const top = pointsOf(short)[0]!;
  const sprint = SPRINT_POINTS[0]!;
  return next
    ? { gain: sprint, after: left * top + (ahead - 1) * sprint }
    : { gain: top, after: (left - 1) * top + ahead * sprint };
};

// Whether the next session (with `left` rounds to go, this one included) can settle the title:
// the season's last always does, and before it, if the leader winning with the next driver
// scoring nothing would put him out of reach.
export function decidable(rounds: Round[], short: boolean, left: number, weekend: Weekend = {}) {
  if (left <= 0) return false;
  const { gain, after } = stakes(short, left, weekend);
  if (!after) return true;
  const { pending } = weekend;
  const [a, b] = standings(rounds, short, fieldOf(rounds, pending), pending).drivers;
  return a!.points + gain - b!.points > after;
}

// The champion if the next session ends as `round` with `left` rounds to go, this one included,
// or null if it's still open. Before the season's last session a lead has to be out of reach (a
// tie could still go either way); at the last, countback settles a tie.
export function champion(
  rounds: Round[],
  round: Round,
  short: boolean,
  left: number,
  weekend: Weekend = {},
) {
  const cars = fieldOf(rounds, round);
  const [a, b] = (
    weekend.next
      ? standings(rounds, short, cars, round)
      : standings([...rounds, { ...round, sprint: weekend.pending }], short, cars)
  ).drivers;
  const { after } = stakes(short, left, weekend);
  return !after || a!.points - b!.points > after ? a!.k : null;
}

// What `me` needs this round: for each place that scores, the rivals that'd still beat them and
// the best each can finish without doing so (`below`, 0 for P1). One rival at a time, the rest
// scoring nothing, as the scenarios on TV are told. A place it can't be won from has `can: false`.
export type Need = { rival: number; below: number };
export function scenarios(
  rounds: Round[],
  me: number,
  short: boolean,
  left: number,
  cars?: number,
  weekend: Weekend = {},
) {
  const pts = weekend.next ? SPRINT_POINTS : pointsOf(short);
  const n = cars ?? fieldOf(rounds, weekend.pending);
  const out: { place: number; can: boolean; needs: Need[] }[] = [];
  // A round where `me` is at `p`, `rival` at `q` and nobody else scores.
  const wins = (p: number, rival: number, q: number) => {
    const order = [...Array(n).keys()].filter((id) => id !== me && id !== rival);
    const [first, second] =
      p < q
        ? [
            [p, me],
            [q, rival],
          ]
        : [
            [q, rival],
            [p, me],
          ];
    order.splice(first![0]!, 0, first![1]!);
    order.splice(second![0]!, 0, second![1]!);
    const none = order.filter((id) => id !== me && id !== rival);
    return champion(rounds, { order, none }, short, left, weekend) === me;
  };
  for (let p = 0; p < pts.length; p++) {
    let can = true;
    const needs: Need[] = [];
    for (let rival = 0; rival < n && can; rival++) {
      if (rival === me) continue;
      // The best place the rival can take with `me` still champion.
      let q = 0;
      while (q < n && (q === p || !wins(p, rival, q))) q++;
      if (q === n) can = false;
      else if (q > (p === 0 ? 1 : 0)) needs.push({ rival, below: q });
    }
    out.push({ place: p, can, needs: can ? needs : [] });
  }
  return out;
}
