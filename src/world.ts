// A career's world: every driver in F3, F2 and F1 with an age, a rating and a contract, and the
// year's turn: the other series' seasons run fast from ratings, drivers age, retire, step up or
// down a series and change team, as teams offer, extend or drop them on how they did. Yours is
// the one season you drive; its table comes in as `played`. Pure and seeded, so a year repeats.
import { LEVELS, POINTS, TIERS, listed } from "./race.ts";

export const SERIES = ["amateur", "intermediate", "pro"] as const;
export type Series = (typeof SERIES)[number];
const idx = (s: Series) => SERIES.indexOf(s);
// Rounds in a fast season.
const ROUNDS: Record<Series, number> = { amateur: 10, intermediate: 14, pro: 24 };
// The oldest a driver's allowed to be in a series before he's aged out of it.
const AGE_MAX: Record<Series, number> = { amateur: 22, intermediate: 26, pro: 99 };
// Rating points between series: a driver moving up loses this much of his rating's worth.
const STEP = 6;
// What a team's car's worth in rating points, best to worst; a round's luck, and its odds of a
// retirement. ponytail: tuned by eye in world.check.ts.
const CAR_PTS = 12;
const LUCK = 8;
const DNF = 0.07;
// A team keeps its driver over an equal one by this much.
const LOYAL = 7;
// A team re-signs its expiring driver unless he's this far below the series' average worth, or he
// walks (the odds of that). F1 teams are loyal: they drop only a driver who's very low, though the
// four with the best cars keep only one rated TOP_BAR above the average, so they get the better ones.
const STAY_BELOW: Record<Series, number> = { amateur: 0, intermediate: 0, pro: 12 };
const TOP_BAR = 2;
const WALK = 0.1;
// Where age starts to take a rating, and where a driver may retire: the odds grow each year over.
const PRIME = 35;
export const RETIRE_AT = 40;
// Big new F1 rules every four years from 2026's; years to the next (0: they've just arrived).
export const rulesIn = (year: number) => (((2026 - year) % 4) + 4) % 4;
// F1's teams by roster: the car each one's development comes back to. Mercedes, Ferrari, McLaren
// and Red Bull (1 to 4) are the strongest; a team not listed is at the back. ponytail: these and
// the figures in `develop` are tuned by eye in world.check.ts.
const HOME = [0.76, 0.94, 0.94, 0.94, 0.94, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3];
const BACK = 0.25;
// F1's four leading teams less than this ahead of the next three, on average, are an old save's
// bunched cars: a new career's are about 0.36 ahead.
const BUNCHED = 0.2;

export type Pilot = {
  id: number;
  code: string;
  name: string;
  age: number;
  pace: number;
  aware: number;
  aggression: number;
  potential: number;
  titles: number;
  // The most his rating grows to, on F1's scale; set the first time he's a year older.
  cap?: number;
  // Where he drives (team -1: a free agent, without a seat), and the last year his contract covers.
  series: Series;
  team: number;
  until: number;
  // The year he retired, or lost his seat for good.
  retired?: number;
  player?: true;
  // His last season: place, of how many.
  last?: { series: Series; rank: number; of: number };
};
export type World = {
  year: number;
  seed: number;
  nextId: number;
  pilots: Pilot[];
  // Each team's car, 0 to 1, by series and roster team.
  cars: Record<Series, number[]>;
  // Each F1 team's development strength, on the cars' scale. Missing in older saves.
  dev?: number[];
  // Its ratings are kept from inflating. Missing in older saves, which are corrected once.
  rated?: true;
  history: { year: number; series: Series; champion: number }[];
  // Your seasons: where you drove, your place and points, and your wins and podiums.
  log: Season[];
};
export type Season = {
  year: number;
  series: Series;
  team: number;
  rank: number;
  points: number;
  wins: number;
  podiums: number;
};
export type Offer = { series: Series; team: number; years: number; kind: "extension" | "new" };
export type Played = {
  series: Series;
  points: Record<number, number>;
  // The drivers' championship order with ties settled (countback), if it's not by points alone.
  order?: number[];
  // Your wins and podiums, which the fast seasons don't keep.
  wins?: number;
  podiums?: number;
};

const rngOf = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const yearRng = (w: World) => rngOf(w.seed ^ Math.imul(w.year + 1, 2654435761));
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// F1's real ages, by eye, for the drivers who are known; the rest are dealt.
const AGES: Record<string, number> = {
  HAM: 41,
  ALO: 45,
  VER: 29,
  NOR: 27,
  LEC: 29,
  RUS: 28,
  ANT: 20,
  PIA: 25,
  SAI: 32,
  HUL: 39,
  GAS: 30,
  OCO: 30,
  ALB: 30,
  STR: 28,
  HAD: 22,
  LAW: 24,
  COL: 23,
  BEA: 21,
  BOR: 22,
  LIN: 19,
  PER: 36,
  BOT: 37,
};
const FIRST = [
  "Luca",
  "Marco",
  "Theo",
  "Oscar",
  "Jonas",
  "Kai",
  "Mateo",
  "Arvid",
  "Zane",
  "Leo",
  "Nico",
  "Felix",
  "Rafa",
  "Dario",
  "Emil",
  "Hugo",
  "Yuki",
  "Sacha",
  "Tom",
  "Ivan",
];
const LAST = [
  "Rossi",
  "Berg",
  "Hartmann",
  "Ferreira",
  "Lindqvist",
  "Okafor",
  "Moreau",
  "Nakamura",
  "Vidal",
  "Kovac",
  "Duarte",
  "Brandt",
  "Salazar",
  "Weber",
  "Costa",
  "Novak",
  "Haddad",
  "Ruiz",
  "Larsen",
  "Tanaka",
];

const rookie = (w: World, rand: () => number): Pilot => {
  const first = FIRST[Math.floor(rand() * FIRST.length)]!;
  const last = LAST[Math.floor(rand() * LAST.length)]!;
  return {
    id: w.nextId++,
    code: last.slice(0, 3).toUpperCase(),
    name: `${first} ${last}`,
    age: 16 + Math.floor(rand() * 3),
    pace: 72 + Math.floor(rand() * 22),
    aware: 72 + Math.floor(rand() * 22),
    aggression: 30 + Math.floor(rand() * 40),
    potential: 30 + Math.floor(rand() * 69),
    titles: 0,
    series: "amateur",
    team: 0,
    until: 0,
  };
};

const live = (w: World) => w.pilots.filter((p) => p.retired === undefined);
// The live drivers with a seat.
const racing = (w: World) => live(w).filter((p) => p.team >= 0);
export const playerOf = (w: World) => w.pilots.find((p) => p.player);
const avgPace = (w: World, s: Series) => {
  const ps = racing(w).filter((p) => p.series === s);
  return ps.reduce((n, p) => n + p.pace, 0) / Math.max(1, ps.length);
};
// The year the cars are built for: once a season's finished they're already next year's.
export const carYear = (w: World) => w.year + +w.history.some((h) => h.year === w.year);
// What a team makes of a driver in his own series: rating, how he did, a young one's promise, an
// old one's years.
export const value = (p: Pilot) =>
  p.pace +
  (p.last ? 12 * (1 - (p.last.rank - 1) / Math.max(1, p.last.of - 1)) : 0) +
  (p.age < 24 ? (p.potential - 50) / 10 : 0) -
  Math.max(0, p.age - 35) * 0.5 +
  // A free agent has no recent season; without this his last, poor one buries him for good.
  (p.team < 0 ? 6 : 0);
// How long a team signs him for: three years for one well above the series' average, one for one
// below it.
const yearsFor = (w: World, p: Pilot) => {
  const over = value(p) - avgPace(w, p.series) - 4;
  return over >= 10 ? 3 : over >= 2 ? 2 : 1;
};

// A new world: the 2026 grids, you in `team` of `series` (BMW is team 0) in the seat of that
// team's weaker driver, who goes to BMW, as in the season mode; everyone else's age and contract
// dealt from the seed.
export function create(seed: number, series: Series, team: number, year = 2026): World {
  const rand = rngOf(seed);
  const w: World = {
    year,
    seed,
    nextId: 0,
    pilots: [],
    cars: {} as World["cars"],
    history: [],
    log: [],
    rated: true,
  };
  const newFace = {} as Record<Series, number>;
  for (const s of SERIES) {
    const lv = LEVELS[s];
    const drivers = listed(s);
    // F1's cars start in the tiers' order, but with BMW's fifth, behind the four after it.
    const offs = TIERS.flat();
    offs.unshift(...offs.splice(4, 1));
    w.cars[s] = lv.teams.map((_, t) =>
      s === "pro" ? 1 - (offs[t] ?? offs.at(-1)!) : 0.4 + 0.2 * rand(),
    );
    drivers.forEach((d, k) => {
      const base = s === "pro" ? 20 : s === "intermediate" ? 18 : 16;
      const pilot: Pilot = {
        id: w.nextId++,
        code: d.code,
        name: d.name,
        age: AGES[d.code] ?? base + Math.floor(rand() * (s === "pro" ? 18 : 5)),
        pace: d.pace,
        aware: d.aware,
        aggression: d.aggression,
        potential: d.potential,
        titles: d.titles,
        series: s,
        team: k >> 1,
        until: year + Math.floor(rand() * 3),
      };
      if (k === 0) newFace[s] = pilot.id;
      // The slot BMW's "You" holds in each series is a new face's.
      w.pilots.push(
        k === 0
          ? { ...rookie(w, rand), id: pilot.id, series: s, team: 0, until: pilot.until }
          : pilot,
      );
    });
  }
  // BMW's new face makes way: with another team picked, its weaker driver goes to BMW and you
  // take his seat; with BMW picked, you take the new face's.
  const fresh = w.pilots.find((p) => p.id === newFace[series])!;
  const out = team
    ? w.pilots
        .filter((p) => p.series === series && p.team === team)
        .reduce((a, b) => (b.pace < a.pace ? b : a))
    : fresh;
  w.pilots.splice(w.pilots.indexOf(fresh), 1);
  const base = avgPace(w, series);
  if (team) out.team = 0;
  w.pilots.push({
    id: w.nextId++,
    code: "YOU",
    name: "You",
    age: { amateur: 17, intermediate: 19, pro: 22 }[series],
    pace: base,
    aware: base,
    aggression: 50,
    potential: 70,
    titles: 0,
    series,
    team,
    until: year + 1,
    player: true,
  });
  return w;
}

// A fast season of `s`: each driver's rating, his car and a round's luck, a retirement now and then,
// scored as F1's are. Most points first.
function sim(w: World, s: Series, rand: () => number) {
  const ps = racing(w).filter((p) => p.series === s);
  const pts = Object.fromEntries(ps.map((p) => [p.id, 0]));
  for (let r = 0; r < ROUNDS[s]; r++)
    ps.map((p) => ({
      p,
      score:
        rand() < DNF
          ? -Infinity
          : p.pace + CAR_PTS * w.cars[s][p.team]! + LUCK * (rand() + rand() + rand() - 1.5),
    }))
      .sort((a, b) => b.score - a.score)
      .forEach(({ score }, k, all) => {
        if (score > -Infinity) pts[all[k]!.p.id]! += POINTS[k] ?? 0;
      });
  return pts;
}

// The most a driver of this potential grows to, on F1's scale: few get near the top.
const ceiling = (potential: number) => 68 + 30 * clamp((potential - 30) / 69, 0, 1) ** 4;

// A driver a year on: the young come on as far as their potential takes them, the old decline. He
// gains no more past his ceiling, or what he's already at.
const evolve = (p: Pilot, rand: () => number) => {
  p.age++;
  const d =
    (p.age < 26 ? (26 - p.age) * 0.5 * (0.5 + p.potential / 99) : 0) -
    (p.age > PRIME ? (p.age - PRIME) * 0.9 : 0) +
    (rand() - 0.5) * 2;
  // A series down is STEP worth more rating, as in the market.
  const down = STEP * (idx("pro") - idx(p.series));
  p.cap ??= Math.max(ceiling(p.potential), p.pace - down);
  const gain = clamp(p.pace + d, 30, Math.max(p.pace, Math.min(99, p.cap + down))) - p.pace;
  p.pace += gain;
  p.aware = clamp(p.aware + gain, 30, 99);
};

// A save from before ratings were held: once, each series' ratings come down to its listed
// drivers', in the same order, none going up, yours by the same scale as the rest; and bunched
// cars spread out to a new career's, your team keeping its place in the order if that's better.
function rerate(w: World) {
  if (w.rated) return;
  w.rated = true;
  for (const s of SERIES)
    for (const k of ["pace", "aware"] as const) {
      const to = listed(s)
        .slice(1)
        .map((d) => d[k])
        .sort((a, b) => a - b);
      live(w)
        .filter((p) => p.series === s)
        .sort((a, b) => a[k] - b[k])
        .forEach((p, i, all) => {
          p[k] = Math.min(p[k], to[Math.round((i * (to.length - 1)) / (all.length - 1))]!);
          delete p.cap;
        });
    }
  const me = playerOf(w);
  if (me) me.aware = me.pace;
  const cars = w.cars.pro;
  const mean = (from: number, to: number) =>
    cars.slice(from, to).reduce((a, b) => a + b, 0) / (to - from);
  if (mean(1, 5) - mean(5, 8) >= BUNCHED) return;
  const fresh = create(w.seed, "pro", 0).cars.pro;
  if (me?.series === "pro") {
    const better = cars.filter((c) => c > cars[me.team]!).length;
    fresh[me.team] = Math.max(fresh[me.team]!, [...fresh].sort((a, b) => b - a)[better]!);
  }
  w.cars.pro = fresh;
  w.dev = [...fresh];
}

// F1's cars for next year. Each team's development carries over, drifting back to its own level,
// and the car follows it. Your results against what your car should manage develop your team's.
// New rules shake the cars up, and now and then hand a lower team a leading one.
function develop(w: World, rand: () => number) {
  const cars = w.cars.pro;
  const dev = (w.dev ??= [...cars]);
  const me = playerOf(w);
  const rules = rulesIn(w.year + 1) === 0;
  let gain = 0;
  if (me && me.retired === undefined && me.series === "pro") {
    const better = cars.filter((c) => c > cars[me.team]!).length;
    gain = 0.07 * clamp((2 * better + 1.5 - me.last!.rank) / 8, -1, 1);
  }
  cars.forEach((c, t) => {
    const home = HOME[t] ?? BACK;
    let d = dev[t] ?? c;
    d += 0.1 * (home - d) + 0.04 * (rand() - 0.5) + (t === me?.team ? gain : 0);
    if (rules && home < 0.9 && rand() < 0.05) d = 0.95;
    dev[t] = d = clamp(d, 0, 1);
    cars[t] = clamp(
      rules ? d + 0.3 * (rand() - 0.5) : c + 0.5 * (d - c) + 0.06 * (rand() - 0.5),
      0,
      1,
    );
  });
}

// Cadillac's F1's twelfth team: a world from before it gets its car and drivers for the next year.
function addTeams(w: World) {
  const car = 1 - TIERS.flat().at(-1)!;
  for (let t = w.cars.pro.length; t < LEVELS.pro.teams.length; t++) {
    w.cars.pro.push(car);
    w.dev?.push(car);
    for (const d of listed("pro").slice(2 * t, 2 * t + 2))
      w.pilots.push({
        id: w.nextId++,
        code: d.code,
        name: d.name,
        // AGES are 2026's, and he joins the year after this one.
        age: AGES[d.code]! + w.year - 2025,
        pace: d.pace,
        aware: d.aware,
        aggression: d.aggression,
        potential: d.potential,
        titles: d.titles,
        series: "pro",
        team: t,
        until: w.year + 1,
      });
  }
}

// Worlds from before Cadillac have a Câmara in F2 as well as BMW's in F1: the F2 one (made first, so
// the lower id) retires, and the market fills his seat.
function oneCamara(w: World) {
  const twins = live(w).filter((p) => p.name === "Rafael Câmara");
  twins.sort((a, b) => a.id - b.id);
  for (const p of twins.slice(0, -1)) p.retired = w.year;
}

// The season's over: the other series' run, `played` standing in for yours. Drivers' ages and
// ratings turn, titles go, and the old retire. Contracts run out in the market after this.
export function finish(w0: World, played?: Played) {
  const w = structuredClone(w0);
  const rand = yearRng(w);
  const tables = {} as Record<Series, { id: number; points: number }[]>;
  for (const s of SERIES) {
    const pts =
      played?.series === s
        ? Object.fromEntries(
            racing(w)
              .filter((p) => p.series === s)
              .map((p) => [p.id, played.points[p.id] ?? 0]),
          )
        : sim(w, s, rand);
    const at = (id: number) => (played?.series === s ? (played.order?.indexOf(id) ?? 0) : 0);
    const rows = Object.entries(pts)
      .map(([id, points]) => ({ id: +id, points }))
      .sort((a, b) => b.points - a.points || at(a.id) - at(b.id));
    tables[s] = rows;
    rows.forEach((r, k) => {
      w.pilots.find((p) => p.id === r.id)!.last = { series: s, rank: k + 1, of: rows.length };
    });
    w.pilots.find((p) => p.id === rows[0]!.id)!.titles++;
    w.history.push({ year: w.year, series: s, champion: rows[0]!.id });
  }
  const me = playerOf(w);
  if (me && me.retired === undefined) {
    (w.log ??= []).push({
      year: w.year,
      series: me.series,
      team: me.team,
      rank: me.last!.rank,
      points: tables[me.series].find((r) => r.id === me.id)!.points,
      wins: played?.wins ?? 0,
      podiums: played?.podiums ?? 0,
    });
  }
  for (const p of live(w)) {
    // Your own rating follows how you did, towards the rating of whoever finished where you did.
    if (p.player) {
      const field = racing(w)
        .filter((q) => q.series === p.series && !q.player)
        .map((q) => q.pace)
        .sort((a, b) => b - a);
      p.pace = 0.5 * p.pace + 0.5 * (field[Math.min(field.length - 1, p.last!.rank - 1)] ?? p.pace);
      p.aware = p.pace;
      p.age++;
      continue;
    }
    evolve(p, rand);
    const over = p.age - RETIRE_AT + 1;
    if (over > 0 && rand() < Math.min(1, over * 0.15)) p.retired = w.year;
  }
  develop(w, rand);
  // F2's and F3's near-spec cars drift towards the middle, with a year's progress of their own.
  for (const s of SERIES)
    if (s !== "pro")
      w.cars[s] = w.cars[s].map((c) => clamp(0.9 * c + 0.05 + 0.1 * (rand() - 0.5), 0.3, 0.7));
  addTeams(w);
  oneCamara(w);
  rerate(w);
  return { world: w, tables };
}

type Signing = { s: Series; t: number; id: number; score: number };
// What a team makes of a candidate for its seat in `s`: his worth in that series, and a loyal team's
// bonus for its own driver.
const scoreFor = (p: Pilot, s: Series, t: number) =>
  value(p) - STEP * (idx(s) - idx(p.series)) + (p.series === s && p.team === t ? LOYAL : 0);

// The market: from F1 down, the best teams first, each fills its open seats, from those whose
// contracts have run out (its own driver with a loyal team's bonus) and, a series up, the top three
// of the series below, bought out. Whoever's left unseated after it retires, bar an F1 driver
// under retirement age, who stays on as a free agent. F3's short of drivers
// are new faces. Everyone signed is in `done`.
function market(w: World, rand: () => number) {
  const done: Signing[] = [];
  const seated = (s: Series, t: number) =>
    live(w).filter((p) => p.series === s && p.team === t && p.until > w.year).length;
  const free = new Set(
    live(w)
      .filter((p) => p.until <= w.year)
      .map((p) => p.id),
  );
  // First each team re-signs its own expiring drivers who are still up to it, bar the odd one who
  // walks: most stay put, as in life. The market below fills what's left.
  // The better first, and never past a team's two seats (yours, if you've signed there, is one).
  // F1's four best cars ask more of a driver than the rest do, so they get the better ones.
  const best = w.cars.pro
    .map((_, t) => t)
    .sort((a, b) => w.cars.pro[b]! - w.cars.pro[a]!)
    .slice(0, 4);
  // There it's his rating alone that counts: a quick car flatters his season.
  const keeps = (p: Pilot) =>
    p.series === "pro" && best.includes(p.team)
      ? p.pace >= avgPace(w, p.series) + TOP_BAR
      : value(p) >= avgPace(w, p.series) - STAY_BELOW[p.series];
  for (const p of live(w).sort((a, b) => value(b) - value(a))) {
    if (!free.has(p.id) || p.player || p.team < 0 || p.age > AGE_MAX[p.series]) continue;
    if (!keeps(p) || rand() < WALK) continue;
    if (seated(p.series, p.team) >= 2) continue;
    p.until = w.year + yearsFor(w, p);
    free.delete(p.id);
    done.push({ s: p.series, t: p.team, id: p.id, score: scoreFor(p, p.series, p.team) });
  }
  for (const s of [...SERIES].reverse()) {
    const teams = LEVELS[s].teams.map((_, t) => t).sort((a, b) => w.cars[s][b]! - w.cars[s][a]!);
    for (const t of teams)
      for (let n = seated(s, t); n < 2; n++) {
        const pool = live(w).filter(
          (p) =>
            p.age <= AGE_MAX[s] &&
            idx(p.series) >= idx(s) - 1 &&
            !p.player &&
            (free.has(p.id) ||
              (idx(p.series) === idx(s) - 1 && p.until > w.year && (p.last?.rank ?? 99) <= 4)),
        );
        let best = pool
          .map((p) => ({ p, score: scoreFor(p, s, t) + rand() * 1.5 }))
          .sort((a, b) => b.score - a.score)[0];
        // Out of candidates: any young enough driver from the series below is bought out; that seat
        // is filled when its series' turn comes.
        if (!best && s !== "amateur")
          best = live(w)
            .filter((p) => idx(p.series) === idx(s) - 1 && p.age <= AGE_MAX[s] && !p.player)
            .map((p) => ({ p, score: scoreFor(p, s, t) }))
            .sort((a, b) => b.score - a.score)[0];
        if (!best && s === "amateur") {
          const p = rookie(w, rand);
          w.pilots.push(p);
          best = { p, score: value(p) };
        }
        if (!best) continue;
        const { p, score } = best;
        // A rating's worth is series by series: a step up costs STEP of it, a step down gives it back.
        const shift = STEP * (idx(s) - idx(p.series));
        p.pace = clamp(p.pace - shift, 30, 99);
        p.aware = clamp(p.aware - shift, 30, 99);
        [p.series, p.team, p.until] = [s, t, w.year + yearsFor(w, p)];
        free.delete(p.id);
        done.push({ s, t, id: p.id, score });
      }
  }
  for (const p of live(w))
    if (p.until <= w.year && !p.player) {
      if (p.series === "pro" && p.age < RETIRE_AT) p.team = -1;
      else p.retired = w.year;
    }
  return done;
}

// What teams would sign you for: any seat in your series or one either side that the market gave to
// someone worth less than you; your own team's counts as an extension. With your contract still
// running there's none, bar an early extension in its last year.
export function offers(w0: World): Offer[] {
  const me = playerOf(w0);
  if (!me || me.retired !== undefined) return [];
  if (me.until > w0.year)
    return me.until === w0.year + 1 && value(me) >= avgPace(w0, me.series)
      ? [{ series: me.series, team: me.team, years: yearsFor(w0, me), kind: "extension" }]
      : [];
  const w = structuredClone(w0);
  const you = playerOf(w)!;
  you.retired = w.year;
  const done = market(w, yearRng(w));
  const years = yearsFor(w0, me);
  return (
    done
      .filter(
        (d) => Math.abs(idx(d.s) - idx(me.series)) <= 1 && scoreFor(me, d.s, d.t) > d.score + 1,
      )
      .sort((a, b) => w.cars[b.s][b.t]! - w.cars[a.s][a.t]! + 10 * (idx(b.s) - idx(a.s)))
      // A team with both seats open is still one offer.
      .filter((d, k, all) => all.findIndex((e) => e.s === d.s && e.t === d.t) === k)
      .slice(0, 5)
      .map((d) => ({
        series: d.s,
        team: d.t,
        years,
        kind: d.s === me.series && d.t === me.team ? "extension" : "new",
      }))
  );
}

// The market with your choice made, and the new year begun: sign an offer, extend early, or `retire`
// (or, with no offer and your contract up, you're out).
export function next(w0: World, choice?: Offer | "retire"): World {
  const w = structuredClone(w0);
  const you = playerOf(w);
  if (you && you.retired === undefined) {
    if (choice && choice !== "retire") {
      [you.series, you.team, you.until] = [choice.series, choice.team, w.year + choice.years];
      // The offer's trial market may have moved a contracted driver on where this one won't: if
      // both are staying, the weaker makes way and is back on the market.
      const out = racing(w)
        .filter(
          (p) => !p.player && p.series === you.series && p.team === you.team && p.until > w.year,
        )
        .sort((a, b) => value(b) - value(a))[1];
      if (out) out.until = w.year;
    } else if (choice === "retire" || you.until <= w.year) you.retired = w.year;
  }
  market(w, yearRng(w));
  w.year++;
  return w;
}

// The player's series as the race engine takes it: the roster (index 0 is you), and the lineup
// over it, each car's roster index with your team's number last (see `team` in race.ts), as well
// as each car's pilot. Your team's pair is cars 0 and 1; BMW's drivers sit in the place it left.
export function lineupOf(w: World) {
  const me = playerOf(w)!;
  const s = me.series;
  const of = (t: number) => live(w).filter((p) => p.series === s && p.team === t && !p.player);
  const pilots: Pilot[] = [me];
  const seats: number[] = [];
  const ids: number[] = [];
  const put = (p: Pilot) => {
    if (!p.player) pilots.push(p);
    seats.push(p.player ? 0 : pilots.length - 1);
    ids.push(p.id);
  };
  for (let pair = 0; pair < w.cars[s].length; pair++) {
    const t = pair === 0 ? me.team : pair === me.team ? 0 : pair;
    // The player's pair puts you first; the rest by rating.
    (pair === 0 ? [me, ...of(t)] : of(t).sort((a, b) => b.pace - a.pace)).forEach(put);
  }
  const drivers = pilots.map((p) =>
    p.player
      ? {
          code: "HAR",
          name: "You",
          pace: p.pace,
          aware: p.aware,
          titles: p.titles,
          aggression: 50,
          potential: 50,
        }
      : {
          code: p.code,
          name: p.name,
          pace: Math.round(p.pace),
          aware: Math.round(p.aware),
          titles: p.titles,
          aggression: p.aggression,
          potential: p.potential,
        },
  );
  return { series: s, drivers, seats: [...seats, me.team], ids };
}

// Your career in numbers, for its end: seasons, titles, wins, podiums, best finish, and the series
// and the teams you drove for.
export function summary(w: World) {
  const me = playerOf(w)!;
  const sum = (k: "wins" | "podiums") => w.log.reduce((n, r) => n + r[k], 0);
  return {
    seasons: w.log.length,
    titles: w.history.filter((h) => h.champion === me.id).length,
    wins: sum("wins"),
    podiums: sum("podiums"),
    points: w.log.reduce((n, r) => n + r.points, 0),
    best: w.log.length ? Math.min(...w.log.map((r) => r.rank)) : 0,
    age: me.age,
    log: w.log,
  };
}
