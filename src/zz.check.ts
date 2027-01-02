// Self-check for the race: grid, tyres, pit lane, contact, wrong way and whole races run
// headless. Run: node src/race.check.ts
import assert from "node:assert/strict";
import {
  bump,
  fmt,
  step,
  CAR_HALF_LENGTH,
  CAR_HALF_WIDTH,
  TOP,
  type Car,
  type Track,
} from "./track.ts";
import { TRACKS, getTrack } from "./tracks.ts";
import {
  REAL,
  deal,
  driver,
  withMate,
  withTeam,
  team,
  identity,
  TIERS,
  dealt,
  realOf,
  carsOf,
  drawCars,
  DISTANCES,
  SPRINT,
  lapsOf,
  LEVELS,
  PIT_V,
  carGrip,
  COLD_T,
  HEAT_ON,
  HIGH_T,
  LOW_T,
  heatTyres,
  tempGrip,
  edgeOf,
  gap,
  grip,
  order,
  STOP,
  stintLaps,
  strategies,
  gridSlot,
  teamPlan,
  GRID as START,
  gridOf,
  aiInput,
  newQuali,
  newRace,
  qualiDelta,
  qualiOrder,
  results,
  teamDriving,
  tick,
  tickSession,
  newSession,
  handingBack,
  toggleTeam,
  CAP,
  choosePlan,
  editSlot,
  evalPlan,
  fitNext,
  gridPlans,
  planLoss,
  planOptions,
  reply,
  deployKw,
  nextSegment,
  sessionGrid,
  goOut,
  inGarage,
  cutsOf,
  RUBBER,
  bestSet,
  standings,
  simInput,
  type Session,
  toggleAuto,
  toggleBox,
  trend,
  WINGS,
  wrongWay,
  type Level,
  type Msg,
  type Race,
  type Tyre,
} from "./race.ts";
import { BRAKE, GO, SOON, assist, guide } from "./assist.ts";

// The checks below race the shortest distance, the one the paces are tuned on, at Monza, the
// track they're tuned at. The pit lane and whole races then run on every track.
const LAPS = SPRINT;
// The distances are a share of each Grand Prix, as in the F1 games.
assert.deepEqual(
  DISTANCES.map((d) => lapsOf(d, getTrack("monaco"))),
  [5, 20, 27, 39, 78],
  "Monaco's distances",
);
const FULL = lapsOf(DISTANCES.at(-1)!, getTrack("monza"));
// Without qualifying you start at the back. The checks line the field up as it was tuned, with
// you P10: one race's result swings about 0.7% with the order (and the seed), more than the
// level checks allow.
assert.equal(START.at(-1), 0, "no qualifying, you start last");
const GRID = [...START.slice(0, 9), 0, ...START.slice(9, -1)];
const monza = getTrack("monza");
const { BOXES, HALF, LENGTH, PIT_OUT, RACING, atDist, dirAt, inPit, lateral, nearest } = monza;
const { pitOffset, pointAt, signed } = monza;

// The fields: you first, two to a team; twenty-two cars, F1 twenty-four.
const CARS = 22;
for (const [lv, { drivers, colors }] of Object.entries(LEVELS)) {
  const cars = lv === "pro" ? 24 : CARS;
  assert.equal(drivers.length, cars, `${lv} has ${cars} drivers`);
  assert.equal(new Set(drivers.map((d) => d.code)).size, cars, `${lv} codes are unique`);
  assert.equal(colors.length, cars / 2, `${lv} has a colour per team`);
  assert.equal(drivers[0]!.code, "HAR", "you're driver 0");
}

// The bands agreed for the start: [reaction ms, grid position].
for (const [ms, p] of [
  [190, 1],
  [240, 1],
  [280, 2],
  [300, 3],
  [350, 5],
  [400, 6],
  [520, 10],
  [800, 20],
  [900, 22],
] as [number, number][])
  assert.equal(gridSlot(ms) + 1, p, `${ms} ms starts P${p}`);

// A seeded random, so races repeat.
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

// A seeded pro race as drawn with eleven teams: the twelfth car's deal comes last in the draw, and
// takes nothing from the seed, so the figures tuned on these runs hold.
const seededPro = (seed: number) => {
  const rand = seeded(seed);
  let n = 0;
  return () => (n++ === 11 ? 0.999 : rand());
};

// Pro's cars, for the checks that compare levels or time pole: one weekend, fixed, with Red Bull's
// the best (so Verstappen sets pole, as tuned) and yours the slowest of the top five. Elsewhere
// in pro the cars are drawn from the seed.
const WEEKEND = carsOf([0.1, 0.025, 0.05, 0.075, 0, 0.4, 0.375, 0.425, 0.9, 0.875, 0.925, 0.95]);
const carsFor = (lv: Level) => (lv === "pro" ? WEEKEND : undefined);
const BEST_CARS = carsOf(Array<number>(12).fill(0));

// The tiers: each weekend every tier deals out its own offsets, in a new order; below pro every
// car is the best.
{
  const rand = seeded(11);
  const orders = new Set<string>();
  for (let k = 0; k < 20; k++) {
    const cars = drawCars("pro", rand);
    let at = 0;
    for (const tier of TIERS) {
      const got = cars.slice(at, (at += tier.length));
      assert.deepEqual(
        got.sort((a, b) => a - b),
        carsOf(tier).sort((a, b) => a - b),
        "a tier deals its own offsets",
      );
    }
    orders.add(cars.slice(0, 5).join());
  }
  assert.ok(orders.size > 10, `the top five's order changes weekend to weekend (${orders.size})`);
  assert.deepEqual(
    drawCars("legends", rand),
    BEST_CARS.slice(0, 11),
    "below pro, every car's the best",
  );
}

// Ratings: in F1 Verstappen (8) has the best pace and Colapinto (13) the worst, and
// Lindblad (11) the least awareness and Russell (3) the most.
{
  const rs = newRace(getTrack("monza"), GRID, seeded(1), "medium", "pro").racers;
  const paces = rs.slice(1).map((r) => r.pace);
  assert.equal(rs[8]!.pace, Math.max(...paces), "the best pace rating drives quickest");
  // Antonelli (2) and Leclerc (5) are rated alike, and only Antonelli's a champion.
  assert.ok(rs[2]!.pace > rs[5]!.pace, "a champion drives quicker than his rating alone");
  assert.equal(rs[13]!.pace, Math.min(...paces), "and the worst slowest");
  assert.ok(rs[11]!.slip > rs[3]!.slip, "the less aware make more mistakes");
  const legends = newRace(getTrack("monza"), GRID, seeded(1), "medium", "legends").racers;
  assert.ok(
    legends.every((r) => r.slip === 0),
    "legends make none",
  );
}
// F1's 24: a saved 22-car pick takes in Cadillac's two, your team kept; all run, at finite speeds.
{
  const old = deal(seeded(4));
  const seats = withMate(withTeam(dealt(old, "pro"), 11), 3);
  assert.equal(seats.length, 25);
  assert.equal(seats[24], 11);
  assert.deepEqual(
    seats.slice(0, 24).sort((a, b) => a - b),
    realOf("pro"),
    "all, once",
  );
  const race = newRace(getTrack("monza"), gridOf(24), seeded(2), "medium", "pro", 5);
  assert.equal(race.racers.length, 24);
  for (let f = 0; f < 30 * 30; f++) tick(race, { gas: true, brake: false, steer: 0 }, 1 / 30);
  assert.ok(
    race.racers.slice(1).every((r) => r.dist > 100 && Number.isFinite(r.car.v)),
    "all 24 run",
  );
  assert.equal(
    newRace(getTrack("monza"), GRID, seeded(2), "medium", "intermediate").racers.length,
    22,
  );
}
// Lineups: a deal keeps you in car 0 and seats everyone else once; a teammate pick swaps that
// driver into car 1. The driver brings his ratings, the car stays with its team.
{
  const seats = deal(seeded(4));
  assert.equal(seats[0], 0, "you stay in car 0");
  assert.deepEqual(
    seats.slice().sort((a, b) => a - b),
    REAL,
    "everyone seated once",
  );
  const mated = withMate(seats, 8);
  assert.equal(mated[1], 8, "Verstappen beside you");
  assert.equal(mated[seats.indexOf(8)], seats[1], "and your old teammate in his seat");
  // A team change: its drivers come to car 0 (you take the first's seat, he goes to BMW), the
  // identity swaps with BMW's, and everyone is still seated once.
  const ferrari = withTeam(REAL, 5);
  assert.equal(ferrari[0], 0, "you stay in car 0");
  assert.equal(ferrari[1], 11, "its second driver is your teammate");
  assert.equal(ferrari[10], 10, "its first driver went to BMW's old place");
  assert.equal(ferrari[11], 1, "beside BMW's old teammate");
  assert.deepEqual(
    ferrari.slice(0, 22).sort((a, b) => a - b),
    REAL,
    "everyone seated once",
  );
  assert.equal(team(ferrari, 0), 5);
  assert.equal(team(ferrari, 5), 0);
  assert.equal(team(ferrari, 3), 3);
  assert.equal(identity("pro", ferrari).teams[0], LEVELS.pro.teams[5]);
  assert.equal(identity("pro", ferrari).teams[5], "BMW");
  assert.equal(withMate(ferrari, 10)[1], 10, "withMate leaves the team alone");
  assert.equal(withMate(ferrari, 10)[22], 5);
  const swap = withMate(REAL, 8);
  const rs = newRace(
    getTrack("monza"),
    GRID,
    seeded(1),
    "medium",
    "pro",
    5,
    false,
    undefined,
    swap,
  );
  const real = newRace(getTrack("monza"), GRID, seeded(1), "medium", "pro").racers;
  assert.equal(rs.racers[1]!.pace, real[8]!.pace, "he drives car 1 at his own pace");
  assert.equal(driver(rs, 1).code, "VER", "under his own name");
  assert.equal(driver(rs, 8).code, LEVELS.pro.drivers[1]!.code, "Red Bull gets your teammate");
}
const still = { gas: false, brake: false, steer: 0 };
const DT = 1 / 30;

const run = (race: Race, secs: number, until = () => false) => {
  for (let f = 0; f < secs / DT && !until(); f++) tick(race, still, DT);
  return race;
};

const carsFor2 = carsFor;
for (const [id, lv] of [["baku","legends"],["mexico","amateur"],["zandvoort","intermediate"],["interlagos","legends"]] as const) {
  const t = getTrack(id);
  const race = newRace(t, GRID, seeded(3), "medium", lv, LAPS, false, carsFor(lv));
  race.racers = race.racers.filter((r) => r.id !== 0);
  const stuck = new Map<number, number>();
  for (const r of race.racers) [r.tyre, r.stints] = ["medium", ["medium"]];
  let shown = 0;
  run(race, 900, () => {
    for (const r of race.racers) {
      [r.stops, r.plan] = [[2 + (r.id % 2)], ["medium", "hard"]];
      const st = r.car.v < 1 && r.stop <= 0 && r.finish === null && race.t > 2000 ? (stuck.get(r.id) ?? 0) + DT : 0;
      stuck.set(r.id, st);
      const at = Math.round(st / DT);
      if (!r.pit && (at === 60 || (at && at % 300 === 0)) && shown++ < 8) {
        const e = t.dirAt(r.p) - r.car.h;
        const near = race.racers.filter((o) => o !== r && Math.hypot(o.car.x - r.car.x, o.car.y - r.car.y) < 7).map((o) => `${o.id}:v${o.car.v.toFixed(1)}${o.spun ? "S" : ""}`);
        console.log(id, lv, "t", (race.t/1000).toFixed(1), "car", r.id, "stuck", st.toFixed(1), "off", Math.atan2(Math.sin(e), Math.cos(e)).toFixed(2), "lat", t.lateral(r.car.x, r.car.y, r.p).toFixed(1), "/", t.HALF[t.atDist(r.p*t.LENGTH)]!.toFixed(1), "v", r.car.v.toFixed(2), "m", (r.p*t.LENGTH).toFixed(0), r.spun ? `spun going=${r.spun.going} back=${r.spun.back}` : "-", near.join(" "), "out", r.out);
      }
    }
    return race.racers.every((r) => r.finish !== null || r.out);
  });
}
