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

// One computer car alone on track. Driver 10 is mid-field.
const solo = (
  id: number,
  edit: (r: Race["racers"][number]) => void = () => {},
  lv?: Level,
  track: Track = monza,
) => {
  const race = newRace(track, GRID, lv === "pro" ? seededPro(7) : seeded(7), "medium", lv);
  race.racers = race.racers.filter((r) => r.id === id);
  edit(race.racers[0]!);
  return race;
};
const run = (race: Race, secs: number, until = () => false) => {
  for (let f = 0; f < secs / DT && !until(); f++) tick(race, still, DT);
  return race;
};
// The same with no stops, whatever the team would re-plan.
const nonStop = (race: Race, secs: number, until = () => false) =>
  run(race, secs, () => {
    for (const r of race.racers) [r.stops, r.plan] = [[], [r.tyre]];
    return until();
  });

// Tyres: a lap on a set held at `life` (and warm), alone, on a mid pace.
const lapAt = (life: number, tyre: Tyre = "medium", track: Track = monza) => {
  const race = solo(10, (r) => ([r.tyre, r.stops] = [tyre, []]), "pro", track);
  const r = race.racers[0]!;
  race.slips = false;
  for (let f = 0; f < 400 / DT && r.laps < 3; f++) {
    [r.life, r.temps, r.stops, r.plan] = [life, [LOW_T, LOW_T, LOW_T, LOW_T], [], [tyre]];
    tick(race, still, DT);
  }
  return r.best;
};
const fresh = lapAt(1);
assert.ok(lapAt(0) > fresh + 5000, `worn tyres are slower (${fmt(fresh)} vs ${fmt(lapAt(0))})`);
// Wear is gentle to the cliff (a quarter of the set left) and steep past it.
{
  const [cliff, gone] = [lapAt(0.25) - fresh, lapAt(0.05) - lapAt(0.25)];
  assert.ok(cliff > 800 && cliff < 2500, `to the cliff a set loses a second or two (${cliff})`);
  assert.ok(gone > 2 * cliff, `and past it far more (${gone})`);
}
// F1's gaps at Monza: a soft about 0.8 s a lap quicker than a medium, a hard 0.5 s slower.
{
  const [soft, hard] = [fresh - lapAt(1, "soft"), lapAt(1, "hard") - fresh];
  assert.ok(soft > 500 && soft < 1100, `softs about 0.8 s quicker (${soft})`);
  assert.ok(hard > 300 && hard < 800, `hards about 0.5 s slower (${hard})`);
}
// A cold set from the pits is slower over the first half lap.
{
  const half = (warm: number) => {
    const t = warm ? LOW_T : COLD_T;
    const race = solo(10, (r) => ([r.temps, r.launch] = [[t, t, t, t], 0]));
    race.slips = false;
    run(race, 120, () => race.racers[0]!.dist > LENGTH / 2);
    return race.t;
  };
  const [cold, warm] = [half(0), half(1)];
  assert.ok(cold - warm > 200, `cold tyres cost time (${(cold - warm).toFixed(0)} ms)`);
}
// Temperature: a clean lap stays in the window on every compound at every track, so dry pace is
// as tuned; dirty air takes a set over it, which costs grip and wears it quicker, and clean air
// brings it back.
{
  for (const def of TRACKS)
    for (const tyre of ["soft", "medium", "hard"] as const) {
      const track = getTrack(def.id);
      const race = solo(
        10,
        (r) => ([r.tyre, r.stints, r.plan, r.stops] = [tyre, [tyre], [tyre], []]),
        "pro",
        track,
      );
      const r = race.racers[0]!;
      race.slips = false;
      let hottest = 0;
      for (let f = 0; f < 400 / DT && r.laps < 2; f++) {
        tick(race, still, DT);
        hottest = Math.max(hottest, ...r.temps);
      }
      assert.ok(
        hottest <= HIGH_T,
        `${def.name} ${tyre}: clean lap in the window (${hottest.toFixed(1)})`,
      );
    }
  assert.equal(tempGrip([LOW_T, 95, HIGH_T, 100]), 1, "no grip lost in the window");
  assert.ok(tempGrip([COLD_T, COLD_T, COLD_T, COLD_T]) < 1, "cold tyres lose grip");
  assert.ok(tempGrip([135, 135, 135, 135]) < 0.97, "hot tyres lose grip");
  // In dirty air a set heats past the window whatever the compound, softs most; out of it, back.
  const heat = (tyre: Tyre, dirty: number, temps = [LOW_T, LOW_T, LOW_T, LOW_T]) => {
    const race = solo(10);
    const r = race.racers[0]!;
    [r.tyre, r.dirty, r.temps] = [tyre, dirty, temps];
    for (let k = 0; k < 500; k++) heatTyres(race, r, still, 0, 1, 10);
    return r.temps[0]!;
  };
  assert.equal(heat("medium", 0), LOW_T, "no heat in clean air on a straight");
  if (HEAT_ON) {
    assert.ok(heat("hard", 0.04) > HIGH_T, "dirty air takes even a hard over the window");
    assert.ok(heat("soft", 0.04) > heat("medium", 0.04), "softs run hottest");
    assert.ok(heat("medium", 0, [130, 130, 130, 130]) < HIGH_T, "clean air cools a hot set");
  } else {
    assert.equal(heat("soft", 0.04), LOW_T, "parked: dirty air adds no heat");
    assert.equal(
      heat("soft", 0, [COLD_T, COLD_T, COLD_T, COLD_T]),
      LOW_T,
      "a cold set still warms",
    );
  }
  // Queueing behind a Safety Car, however close, doesn't heat them.
  {
    const race = solo(10);
    const r = race.racers[0]!;
    [r.dirty, r.cap] = [0.04, 40];
    for (let k = 0; k < 500; k++) heatTyres(race, r, still, 0, 1, 10);
    assert.equal(r.temps[0], LOW_T, "no dirty-air heat under a cap");
  }
  // Hot tyres lap slower and wear quicker than the same set in the window.
  const hotLap = (t: number) => {
    const race = solo(10);
    const r = race.racers[0]!;
    race.slips = false;
    for (let f = 0; f < 400 / DT && r.laps < 3; f++) {
      [r.temps, r.stops, r.plan] = [[t, t, t, t], [], ["medium"]];
      tick(race, still, DT);
    }
    return { best: r.best, life: r.life };
  };
  const [cool, cooked] = [hotLap(LOW_T), hotLap(HIGH_T + 25)];
  assert.ok(cooked.best > cool.best, `hot tyres cost time (${cooked.best - cool.best} ms)`);
  assert.ok(cooked.life < cool.life, "hot tyres wear quicker");
}
// A set lasts its share of the race to the cliff, at any Grand Prix distance (the sprint's wears
// as a 10-lap race's), faster on harder tracks. Life lost per lap on a medium, alone, over its
// first two laps.
for (const laps of [SPRINT, FULL]) {
  const race = newRace(monza, GRID, seeded(7), "medium", "pro", laps);
  race.racers = race.racers.filter((r) => r.id === 10);
  const r = race.racers[0]!;
  [r.tyre, r.stints] = ["medium", ["medium"]];
  race.slips = false;
  for (let f = 0; f < 400 / DT && r.laps < 2; f++) {
    [r.stops, r.plan] = [[], ["medium"]];
    tick(race, still, DT);
  }
  // From the grid, a little over two laps.
  const lap = (1 - r.life) / ((r.dist + 10 + 8 * GRID.indexOf(10)) / LENGTH);
  const want = 0.75 / stintLaps("medium", laps, monza);
  assert.ok(
    Math.abs(lap / want - 1) < 0.05,
    `${laps} laps: a medium wears to plan (${lap.toFixed(3)})`,
  );
}
assert.equal(stintLaps("medium", SPRINT, monza), stintLaps("medium", 10, monza), "sprint wear");
assert.ok(
  stintLaps("medium", 10, getTrack("silverstone")) < stintLaps("medium", 10, monza),
  "Silverstone is harder on tyres than Monza",
);
// Each tyre wears on its own, the outside ones through the corners: Monza and Silverstone, run
// clockwise, eat the left tyres. Over three laps on a medium, alone.
for (const t of [monza, getTrack("silverstone")]) {
  const race = solo(10, (r) => ([r.tyre, r.stops] = ["medium", []]), "pro", t);
  race.slips = false;
  nonStop(race, 900, () => race.racers[0]!.laps >= 3);
  const [fl, fr, rl, rr] = race.racers[0]!.wear.map((w) => 1 - w) as number[];
  assert.ok(fl! > fr! && rl! > rr!, `${t.name}: the left tyres wear most`);
}
// The quickest wing on each track is the one it lists, wing 3 is the car as tuned, and the
// wrong end costs time: a clean lap at your grip on the racing line, each wing in turn. Low at
// Monza, high at Monaco, and up to about a second a lap.
const cleanLap = (track: Track, wing = track.WING) => {
  const race = solo(2, (r) => ([r.tyre, r.stops, r.wing] = ["medium", [], wing]), "pro", track);
  race.cars = BEST_CARS;
  race.racers[0]!.pace = 1 / edgeOf(race);
  race.slips = false;
  nonStop(race, 600, () => race.racers[0]!.laps >= 3);
  return race.racers[0]!.best;
};
// A clean lap at Monza on wing 3 as the lower levels' paces below were tuned, and how today's
// power compares.
const OLD_CLEAN = 86_941;
const BATTERY = cleanLap(monza, 3) / OLD_CLEAN;
assert.ok(Math.abs(BATTERY - 1) < 0.02, `a clean lap's near the tuned one (${BATTERY.toFixed(4)})`);

// The tiers at Monza: one driver, alone and clean, in the best car, a midfield one (0.4 s
// down) and a back-marker (0.9 s).
{
  const lap = (s: number) => {
    const race = solo(10, (r) => (r.form = 1), "pro");
    race.cars = carsOf(Array<number>(CARS / 2).fill(s));
    const r = race.racers[0]!;
    race.slips = false;
    for (let f = 0; f < 400 / DT && r.laps < 3; f++) {
      [r.life, r.temps, r.stops, r.plan, r.form] = [
        1,
        [LOW_T, LOW_T, LOW_T, LOW_T],
        [],
        ["medium"],
        1,
      ];
      tick(race, still, DT);
    }
    return r.best;
  };
  const best = lap(0);
  for (const s of [0.4, 0.9])
    assert.ok(
      Math.abs(lap(s) - best - 1000 * s) < 100,
      `a car ${s} s down is (${((lap(s) - best) / 1000).toFixed(3)} s)`,
    );
}

for (const def of TRACKS) {
  const t = getTrack(def.id);
  const laps = Array.from({ length: WINGS }, (_, k) => cleanLap(t, k + 1));
  const best = Math.min(...laps);
  // Portimão's wing was measured on less grip than pro has there now, and a computer car now laps
  // about a tenth quicker on 3. Yours doesn't get that grip, so it stays.
  const slack = def.name === "Portimão" ? 120 : 60;
  assert.ok(
    laps[t.WING - 1]! - best < slack,
    `${def.name}: wing ${t.WING} is the quickest (${laps.map((l) => l - laps[2]!).map(Math.round)})`,
  );
  const worst = Math.max(laps[0]!, laps.at(-1)!) - best;
  assert.ok(worst > 100 && worst < 1500, `${def.name}: the wrong end costs ${worst.toFixed(0)} ms`);
}
assert.ok(monza.WING < 3 && getTrack("monaco").WING > 3, "low wing at Monza, high at Monaco");

// Every computer car's plan in a Grand Prix stops at least once and runs two compounds, each
// stint at least two laps (so no stop on the first or last lap) and never past the end of a set's
// life. In the sprint nobody plans a stop, on a set that lasts to the flag.
for (const laps of DISTANCES.map((d) => lapsOf(d, monza)))
  for (const seed of [1, 2, 3])
    for (const r of newRace(monza, GRID, seeded(seed), "medium", "pro", laps).racers.slice(1)) {
      if (laps === SPRINT) {
        assert.ok(!r.stops.length && r.plan.length === 1, "the sprint is one stint");
        assert.ok(stintLaps(r.plan[0]!, laps, monza) / 0.75 >= laps, `on ${r.plan[0]}s that last`);
        continue;
      }
      const ends = [...r.stops, laps];
      assert.equal(r.plan.length, ends.length, `${laps} laps: a set per stint`);
      assert.ok(r.stops.length >= 1 && new Set(r.plan).size > 1, `${laps} laps: two compounds`);
      ends.forEach((end, k) => {
        const len = end - (ends[k - 1] ?? 0);
        const most = stintLaps(r.plan[k]!, laps, monza) / 0.75;
        assert.ok(len >= 2 && len <= most, `${laps} laps: ${len} on ${r.plan[k]}`);
      });
    }
// Teams take the quickest way through, with nothing steering them, and it comes out like a real
// dry Grand Prix: mediums are the main tyre, then hards, softs the exception, the quickest plan's
// usually mediums and hards, and the field doesn't all run the same order.
{
  const run: Record<string, number> = { soft: 0, medium: 0, hard: 0 };
  const count = { races: 0, mediumHard: 0, orders: 0 };
  for (const def of TRACKS) {
    const t = getTrack(def.id);
    for (const d of DISTANCES.slice(1)) {
      const laps = lapsOf(d, t);
      const orders = new Set<string>();
      for (const r of newRace(t, GRID, seeded(3), "medium", "pro", laps).racers.slice(1)) {
        const ends = [...r.stops, laps];
        r.plan.forEach((c, k) => (run[c]! += ends[k]! - (ends[k - 1] ?? 0)));
        orders.add(r.plan.join());
      }
      count.races++;
      count.orders += orders.size;
      if ([...strategies(laps, t)[0]!.tyres].sort().join() === "hard,medium") count.mediumHard++;
    }
  }
  const all = run.soft! + run.medium! + run.hard!;
  console.log(
    `dry laps: ${Object.entries(run)
      .map(([k, n]) => `${k} ${((100 * n) / all).toFixed(0)}%`)
      .join(", ")}; quickest is medium and hard in ${count.mediumHard} of ${count.races}, ` +
      `${(count.orders / count.races).toFixed(1)} orders a race`,
  );
  assert.ok(run.medium! > run.hard! && run.hard! > 2 * run.soft!, "medium, then hard, then soft");
  assert.ok(run.medium! > 0.45 * all, "mediums are the main tyre");
  assert.ok(run.soft! < 0.15 * all, "softs are the exception");
  assert.ok(count.mediumHard > count.races / 2, "the quickest is usually mediums and hards");
  assert.ok(count.orders > 2 * count.races, "and teams don't all go the same way");
}
// Nobody's called in too late for a stop to pay: teams driving whole races, at a few distances,
// never hear "box" with fewer than two laps left to run after it.
for (const laps of [8, 13, 18, 27])
  for (const seed of [1, 2]) {
    const race = newRace(monza, GRID, seeded(seed), "medium", "pro", laps);
    const me = race.racers[0]!;
    race.auto = true;
    let called = false;
    for (let f = 0; f < (110 * laps) / DT && !race.done; f++) {
      tick(race, still, DT);
      if (me.boxCall && !called)
        assert.ok(me.laps <= laps - 2, `${laps} laps: called in after lap ${me.laps}`);
      called = me.boxCall;
    }
    assert.ok(
      me.finish !== null && (me.sets.at(-1) ?? 0) <= laps - 2,
      `${laps} laps: no late stop`,
    );
  }
// The pit wall: up to three plans of different shapes, the one you choose kept to; stay out
// takes this lap's stop off, box asks for one, and neither calls you in too late.
{
  const race = newRace(monza, GRID, seeded(4), "medium", "pro", 20);
  const me = race.racers[0]!;
  race.auto = true;
  const to = (lap: number) => {
    for (let f = 0; f < 3000 / DT && me.laps < lap; f++) tick(race, still, DT);
    assert.equal(me.laps, lap);
  };
  to(2);
  const shapes = me.options.map((p) => p.tyres.join());
  assert.ok(shapes.length > 1 && shapes.length <= 3, `plans to pick from (${shapes})`);
  assert.equal(new Set(shapes).size, shapes.length, "each a different shape");
  choosePlan(race, 1);
  assert.equal(me.plan.join(), shapes[1], "the chosen plan is the one run");
  to(3);
  assert.equal(me.plan.join(), shapes[1], "and kept at the line");
  reply(race, "box");
  assert.ok(me.boxCall && me.stops[0]! <= 5, `box calls you in (${me.stops})`);
  reply(race, "stay");
  assert.ok(!me.boxCall && !me.stops.includes(me.laps + 1), "stay out takes it back");
  to(19);
  me.boxCall = false;
  reply(race, "box");
  assert.ok(!me.boxCall, "no stop on the last lap");
  assert.ok(
    race.log.some((m) => m.lap >= 19 && /too late|not enough/i.test(m.text)),
    "and you're told why",
  );
  const lines = race.log.map((m) => m.text);
  assert.ok(lines.length > 0, "the radio keeps a log");
}
// The set you pick for your next stop is yours: the team moving or dropping its stop, or calling
// you in, doesn't change it, and it's the one that goes on.
{
  const race = newRace(monza, GRID, seeded(4), "medium", "pro", 20);
  const me = race.racers[0]!;
  race.auto = true;
  const to = (lap: number) => {
    for (let f = 0; f < 3000 / DT && me.laps < lap; f++) tick(race, still, DT);
  };
  to(2);
  fitNext(me, "soft");
  reply(race, "box");
  assert.equal(me.fit, "soft", "box calls you in for your set");
  reply(race, "stay");
  assert.equal(me.fit, "soft", "staying out keeps it");
  // The team's call, then off again as the stop moves.
  [me.told, me.boxCall] = [me.laps + 3, true];
  me.stops = [];
  to(3);
  assert.equal(me.fit, "soft", "and so does a stop the team moves");
  reply(race, "box");
  to(6);
  assert.equal(me.stints[1], "soft", `the stop fits it (${me.stints})`);
  assert.equal(me.own, null, "and the next pick is open again");
}
// The team's plan for you starts on the set you pick.
for (const t of ["soft", "medium", "hard"] as const)
  assert.equal(teamPlan(10, monza, t).tyres[0], t, `the team plans a race on ${t}s`);

// Pit lane.
const box = BOXES[1]!;
assert.ok(inPit(box.x, box.y, nearest(box.x, box.y).p), "the boxes are in the lane");
const [cx, cy] = pointAt(-200, 0);
assert.ok(!inPit(cx, cy, nearest(cx, cy).p), "the track isn't");
const pitStop = (track: Track) => {
  // Driver 2 is on team 1, at box 1.
  const box = track.BOXES[1]!;
  const at = (what: string) => `${track.name}: ${what}`;
  const race = solo(
    2,
    (r) => {
      // Softs at the stop, whatever the team would fit: this is about the lane, and cold mediums
      // and hards leave Miami's a few km/h short of the mark.
      [r.stops, r.plan] = [[1], [r.tyre, "soft"]];
      r.life = 0.2;
    },
    undefined,
    track,
  );
  const r = race.racers[0]!;
  race.slips = false;
  let fastest = 0;
  let stopped = 0;
  let after = 0;
  let off = Infinity;
  // How far before the pit entry it starts slowing for the limiter, off full speed.
  let braked = 0;
  let v = 0;
  // Its speed where the lane ends.
  let leaving = 0;
  run(race, 400, () => {
    const s = track.signed(r.p);
    if (after && !leaving && s > track.PIT_OUT) leaving = r.car.v;
    if (r.pitting && !braked && s < track.PIT_IN && r.car.v < v - 0.01) braked = track.PIT_IN - s;
    v = r.car.v;
    if (r.pit && s < track.PIT_TO) fastest = Math.max(fastest, r.car.v);
    if (r.stop > 0) {
      stopped += DT;
      off = Math.min(off, Math.hypot(r.car.x - box.x, r.car.y - box.y));
    } else if (stopped && !after) after = r.life;
    return r.laps >= 2;
  });
  assert.ok(
    stopped > STOP - 0.1 && stopped < STOP + 0.1,
    at(`stops for ${STOP} s (${stopped.toFixed(2)})`),
  );
  assert.ok(off < 1.5, at(`at its box (${off.toFixed(2)} m off)`));
  assert.ok(braked < 300, at(`brakes for the lane late (${braked.toFixed(0)} m out)`));
  assert.ok(
    fastest > PIT_V - 1 && fastest < PIT_V + 3,
    at(`limited in the lane (${(fastest * 3.6).toFixed(0)} km/h)`),
  );
  assert.ok(after > 0.99, at("and comes out on new tyres"));
  // Off the limiter at the end of the working lane, and accelerating at 3 m/s² at least down the
  // rest of the lane, not merging at pit speed in front of the fast cars.
  const up = Math.sqrt(PIT_V ** 2 + 6 * (track.PIT_OUT - track.PIT_TO));
  assert.ok(leaving > up, at(`up to speed at the merge (${(leaving * 3.6).toFixed(0)} km/h)`));
  assert.equal(race.racers[0]!.strikes, 0, at("the pit lane isn't track limits"));
};
for (const def of TRACKS) pitStop(getTrack(def.id));
// Driver 1 is on team 0, at the first box, close to where the lane starts: a car stopping there
// turns for its box once the lane has opened, not before, so the way in isn't track limits.
for (const def of TRACKS) {
  const race = solo(1, (r) => (r.stops = [1]), "pro", getTrack(def.id));
  race.slips = false;
  run(race, 400, () => race.racers[0]!.laps >= 2);
  assert.equal(race.racers[0]!.strikes, 0, `${def.name}: the way in to the first box`);
}
{
  // A penalty's served at the stop, first: 5 s owed is a 7.5 s stop, and nothing left for the flag.
  const race = solo(2, (r) => {
    r.stops = [1];
    r.penalty = 5000;
  });
  const r = race.racers[0]!;
  race.slips = false;
  let stopped = 0;
  run(race, 400, () => {
    if (r.stop > 0) stopped += DT;
    return r.laps >= 2;
  });
  assert.ok(Math.abs(stopped - STOP - 5) < 0.1, `serves 5 s at the box (${stopped.toFixed(2)})`);
  assert.deepEqual([r.penalty, r.paid], [0, 5000], "and owes nothing at the flag");
  assert.ok(
    race.msgs.some((m) => m.text.startsWith("5 s penalty served")),
    "Race Control says so",
  );
}
{
  // Straight at the pit wall from the track.
  const [x, y] = pointAt(-150, HALF[0]! - 1);
  const race = solo(1);
  const r = race.racers[0]!;
  const h = dirAt(nearest(x, y).p) + Math.PI / 2;
  Object.assign(r.car, { x, y, h, v: 30 });
  r.p = nearest(x, y).p;
  r.launch = Infinity;
  run(race, 1);
  assert.ok(lateral(r.car.x, r.car.y, r.p) < HALF[0]! + 4, "the pit wall keeps cars out");
}

// Contact.
{
  const a: Car = { x: 0, y: 0, h: 0, v: 50 };
  const b: Car = { x: 4, y: 0, h: 0, v: 30 };
  assert.ok(bump(a, b), "nose to tail touches");
  assert.ok(b.x - a.x >= 5.4 - 1e-9, "and pushes apart");
  assert.ok(a.v < 30 && b.v === 30, "the car behind loses speed");
  const c: Car = { x: 0, y: 3, h: 0, v: 50 };
  assert.ok(!bump({ x: 0, y: 0, h: 0, v: 50 }, c), "side by side with room doesn't");
  // Between the wheels used to be a gap two circles left; a nose there is in the car now.
  const e: Car = { x: 0, y: 0, h: 0, v: 0 };
  const d: Car = { x: 0, y: 3.5, h: -Math.PI / 2, v: 10 };
  assert.ok(bump(e, d), "a nose into the sidepod touches");
  assert.ok(d.y - e.y >= 1.3 + 2.75 - 1e-9, "and is pushed back out");
}

// Wrong way: driving back round the track, not reversing.
{
  const race = solo(1);
  const r = race.racers[0]!;
  r.launch = Infinity;
  r.car.h += Math.PI;
  r.car.v = 20;
  run(race, 1.2);
  assert.ok(wrongWay(r), "driving the wrong way warns");
  r.car.h -= Math.PI;
  r.car.v = -8;
  run(race, 1.2);
  assert.ok(!wrongWay(r), "reversing doesn't");
}

// Track limits: push a car off and back, once per trip, excused after contact, the ladder.
{
  const race = solo(1);
  const r = race.racers[0]!;
  r.launch = Infinity;
  const at = (lat: number) => {
    const [x, y] = pointAt(1200, lat);
    Object.assign(r.car, { x, y, v: 0 });
    run(race, 0.2);
  };
  const out = HALF[0]! + 3;
  at(out);
  at(out + 2);
  at(0);
  assert.equal(r.strikes, 1, "one trip off is one strike");
  at(out);
  at(0);
  assert.equal(r.strikes, 2, "the next trip is another");
  r.touchT = race.t;
  at(out);
  at(0);
  assert.equal(r.strikes, 2, "being pushed off is excused");
  run(race, 1.1);
  for (const n of [3, 4, 5]) {
    at(out);
    at(0);
    assert.equal(r.strikes, n);
  }
  const kinds = race.msgs.map((m) => m.kind);
  assert.equal(
    kinds.filter((k) => k === "flag").length,
    1,
    "the black and white flag on the third",
  );
  assert.equal(r.penalty, 15000, "then 5 s, then 10 s");
  assert.ok(race.msgs[0]!.text.includes("time deleted"));
}
// No strike for the pit entry.
{
  const race = solo(1, (r) => (r.stops = [1]));
  const r = race.racers[0]!;
  race.slips = false;
  run(race, 400, () => r.laps >= 1 && !r.pit && signed(r.p) > 300);
  assert.equal(r.strikes, 0, "the pit lane isn't track limits");
}
// Seconds each of these drivers spends in the lane, starting in it 10 m apart, on a race with
// only them.
const lane = (ids: number[]) => {
  const race = newRace(monza, GRID, seeded(7));
  race.racers = race.racers.filter((r) => ids.includes(r.id));
  race.racers.forEach((r, k) => {
    const m = BOXES[0]!.s - 40 - 10 * k;
    const [x, y] = pointAt(m, pitOffset(atDist(m)));
    Object.assign(r.car, { x, y, h: dirAt((m + LENGTH) / LENGTH), v: 25 });
    [r.p, r.dist, r.launch, r.stops, r.pitting] = [nearest(x, y).p, m, 0, [1], true];
  });
  const t = new Map(ids.map((id) => [id, 0]));
  run(race, 60, () => {
    for (const r of race.racers) if (r.pit) t.set(r.id, t.get(r.id)! + DT);
    return race.racers.every((r) => signed(r.p) > PIT_OUT + 20);
  });
  assert.ok(
    race.racers.every((r) => r.stints.length === 2),
    "everyone comes out on new tyres",
  );
  return ids.map((id) => t.get(id)!);
};
{
  const [alone] = lane([12]);
  // Team 2 stops at a box before team 6's: going by costs only the braking behind it on the
  // way in, nowhere near a stop.
  const [, past] = lane([4, 12]);
  assert.ok(
    past! - alone! < 1.5,
    `a rival's stop doesn't block (${(past! - alone!).toFixed(1)} s)`,
  );
  // Teammates share the box: the second waits for the first.
  const [first, second] = lane([4, 5]);
  assert.ok(second! - first! > STOP * 0.6, `a teammate queues (${second!.toFixed(1)} s)`);
}
for (const def of TRACKS) {
  // You, into the lane: the team drives you to box 0, stops and takes you back out.
  const t = getTrack(def.id);
  const race = newRace(t, GRID, seeded(7));
  race.racers = [race.racers[0]!];
  const r = race.racers[0]!;
  const BOX0 = t.BOXES[0]!;
  const m = BOX0.s - 30;
  const [x, y] = t.pointAt(m, t.pitOffset(t.atDist(m)));
  Object.assign(r.car, { x, y, h: t.dirAt((m + t.LENGTH) / t.LENGTH), v: 20 });
  r.p = t.nearest(x, y).p;
  r.dist = m;
  r.launch = 0;
  let at = Infinity;
  run(race, 30, () => {
    if (r.stop > 0) at = Math.min(at, Math.hypot(r.car.x - BOX0.x, r.car.y - BOX0.y));
    return t.signed(r.p) > t.PIT_OUT + 20;
  });
  assert.ok(at < 1.5, `${def.name}: you stop at your box (${at.toFixed(2)} m off)`);
  assert.equal(r.stints.length, 2, `${def.name}: on new tyres`);
  assert.ok(!r.pitting && !r.pit, `${def.name}: and get the car back past the exit`);
  assert.equal(r.strikes, 0, `${def.name}: with no track limits`);
}

// A trip down the pit lane, stop included, puts back up to 2 MJ, inside the lap's allowance.
{
  const race = solo(10, (r) => ([r.stops, r.plan, r.launch] = [[1], ["medium", "medium"], 0]));
  race.slips = false;
  const r = race.racers[0]!;
  run(race, 300, () => r.pit);
  [r.charge, r.harvested] = [0, 0];
  // Up to the end of the limiter: the exit lane after it is spent getting back to speed.
  run(race, 120, () => r.stints.length === 2 && monza.signed(r.p) > monza.PIT_TO);
  assert.ok(r.charge > 1.6 && r.charge < 2.4, `the pit lane charges (${r.charge.toFixed(2)} MJ)`);
  assert.ok(Math.abs(r.harvested - r.charge) < 0.01 || r.laps > 0, "and counts it");
}

// The racing line stays on the tarmac, and the same driver laps quicker on it.
assert.ok(
  RACING.every((o, i) => Math.abs(o) <= HALF[i]! - 1.5),
  "the racing line is on the tarmac",
);
{
  const on = (lv: Level) => {
    const race = solo(10, (r) => (r.pace = 0.92), lv);
    race.slips = false;
    run(race, 400, () => race.racers[0]!.laps >= 2);
    return race.racers[0]!.best;
  };
  const [centre, racing] = [on("amateur"), on("pro")];
  assert.ok(racing < centre - 200, `the racing line is quicker (${fmt(centre)} vs ${fmt(racing)})`);
}

// Overtake Mode: ready within a second of the car ahead at detection, from lap 2.
{
  const race = solo(1);
  race.racers = [race.racers[0]!, { ...race.racers[0]!, id: 2, car: { ...race.racers[0]!.car } }];
  const [a, b] = race.racers as [Race["racers"][number], Race["racers"][number]];
  for (const r of race.racers) r.launch = Infinity;
  const put = (r: typeof a, m: number, v: number) => {
    const [x, y] = pointAt(m, 0);
    Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v });
    r.p = nearest(x, y).p;
  };
  // b crosses the main straight's detection line half a second ahead of a, both at 70 m/s.
  const detect = 4920;
  const cross = (laps: number) => {
    put(b, detect - 1, 70);
    put(a, detect - 36, 70);
    [a.laps, b.laps, a.ot, b.ot] = [laps, laps, null, null];
    run(race, 0.85);
  };
  cross(1);
  assert.equal(a.ot, "ready", "within a second at detection");
  assert.equal(a.bonusLap, 2, "with a harvest bonus for the next lap");
  assert.equal(b.ot, null, "the car in front isn't");
  cross(0);
  assert.equal(a.ot, null, "not on the first lap");
  const top = (more: number) => {
    const car = { x: 0, y: 0, h: 0, v: 0 };
    for (let f = 0; f < 60 * 60; f++)
      step(car, { gas: true, brake: false, steer: 0 }, 1 / 60, false, 1, TOP + more);
    return car.v * 3.6;
  };
  const straight = top(2.8) - top(0);
  assert.ok(
    straight > 8 && straight < 12,
    `Straight Mode is worth ~10 km/h (${straight.toFixed(0)})`,
  );

  // Slipstream: 20 m behind on the same line, half the tow and a little dirty air; the car in
  // front gets neither, nor does one 3 m to the side.
  put(b, 4000, 70);
  put(a, 3980, 70);
  run(race, DT);
  assert.ok(
    Math.abs(a.tow * 3.6 - 10) < 0.5,
    `half the tow 20 m back (${(a.tow * 3.6).toFixed(1)} km/h)`,
  );
  assert.ok(a.dirty > 0 && a.dirty < 0.02, `and some dirty air (${a.dirty.toFixed(3)})`);
  assert.equal(b.tow + b.dirty, 0, "the car in front has neither");
  const [x, y] = pointAt(3980, 3);
  Object.assign(a.car, { x, y });
  run(race, DT);
  assert.equal(a.tow + a.dirty, 0, "out of the wake, neither");
}

// Racecraft: two computer cars squeezed side by side down the straight after Ascari open up to a
// car's width.
{
  const race = newRace(monza, GRID, seeded(7), "medium", "amateur");
  race.racers = race.racers.filter((r) => r.id === 2 || r.id === 3);
  race.slips = false;
  const [a, b] = race.racers as [Race["racers"][number], Race["racers"][number]];
  const { LENGTH, dirAt, lateral, nearest, pointAt } = monza;
  const put = (r: typeof a, m: number, lat: number) => {
    const [x, y] = pointAt(m, lat);
    Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v: 60 });
    [r.p, r.dist, r.launch] = [nearest(x, y).p, m, 0];
  };
  put(a, 4000, -1.4);
  put(b, 4000, 1.4);
  run(race, 1.5);
  const apart = Math.abs(lateral(a.car.x, a.car.y, a.p) - lateral(b.car.x, b.car.y, b.p));
  assert.ok(apart > 3.4, `side by side, a car's width and more apart (${apart.toFixed(1)} m)`);
}

// The battery, in MJ: a pro's flying lap at Monza harvests no more than the 8.5 MJ allowance; flat
// out on a flat battery the car super clips, harvesting; and a lap with Overtake's bonus harvests
// up to 9 MJ. The rules taper deployment away near top speed, later in Overtake Mode.
{
  const race = solo(10, (r) => (r.launch = 0), "pro");
  race.slips = false;
  const r = race.racers[0]!;
  let most = 0;
  const lap = (n: number) =>
    nonStop(race, 600, () => {
      if (r.laps === n) most = Math.max(most, r.harvested);
      return r.laps > n;
    });
  lap(1);
  assert.ok(most > 6 && most <= 8.5 + 1e-9, `a lap harvests up to 8.5 MJ (${most.toFixed(2)})`);
  [r.charge, r.harvested] = [0, 0];
  nonStop(race, 1);
  assert.ok(r.clipping && r.charge > 0, "flat out on a flat battery, it super clips");
  [most, r.bonusLap] = [0, r.laps];
  lap(r.laps);
  assert.ok(most <= 9 + 1e-9, `Overtake's lap harvests up to 9 MJ (${most.toFixed(2)})`);
  assert.equal(CAP, 4, "the 2026 battery");
  assert.deepEqual(
    [280, 320, 345, 350].map((kmh) => deployKw(kmh / 3.6, false)),
    [350, 200, 0, 0],
  );
  assert.deepEqual(
    [320, 337.5, 355].map((kmh) => Math.round(deployKw(kmh / 3.6, true))),
    [350, 350, 0],
  );
}

// Whole races at each level: nineteen computer cars, you parked out of the way, all on the same
// plan (mediums, then hards from the end of lap 2 or 3, by driver), so the levels are compared on
// the driving and not on who's on fresh softs. Nobody sits stopped on track, and in the lane
// nobody waits long: at most a release held for traffic (with half the field stopping on the same
// lap, a few seconds of it), or a queue behind a teammate's stop.
const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[xs.length >> 1]!;
const field = (lv: Level, track: Track = monza, seed = 3) => {
  const race = newRace(track, GRID, seeded(seed), "medium", lv, LAPS, false, carsFor(lv));
  race.racers = race.racers.filter((r) => r.id !== 0);
  const stuck = new Map<number, number>();
  const worst = { track: 0, lane: 0 };
  for (const r of race.racers) [r.tyre, r.stints] = ["medium", ["medium"]];
  run(race, 900, () => {
    for (const r of race.racers) {
      [r.stops, r.plan] = [[2 + (r.id % 2)], ["medium", "hard"]];
      const s =
        r.car.v < 1 && r.stop <= 0 && r.finish === null && race.t > 2000
          ? (stuck.get(r.id) ?? 0) + DT
          : 0;
      stuck.set(r.id, s);
      const at = r.pit ? "lane" : "track";
      worst[at] = Math.max(worst[at], s);
    }
    return race.racers.every((r) => r.finish !== null);
  });
  const table = results(race);
  if (track === monza)
    console.log(
      `${lv}\n` +
        table
          .map(({ id, time, best, stints }) => {
            const r = race.racers.find((x) => x.id === id)!;
            return `  ${id} pace ${r.pace.toFixed(3)} ${stints.join(">")} best ${fmt(best)} race ${fmt(time)} strikes ${r.strikes}`;
          })
          .join("\n"),
    );
  const at = `${track.name} ${lv}`;
  assert.ok(
    race.racers.every((r) => r.finish !== null && r.laps === LAPS),
    `${at}: everyone finishes`,
  );
  assert.ok(race.done, `${at}: done once the whole field has the flag`);
  assert.ok(worst.track < 2, `${at}: nobody's stuck (${worst.track.toFixed(1)} s)`);
  assert.ok(worst.lane < 7, `${at}: nobody waits long in the lane (${worst.lane.toFixed(1)} s)`);
  const bests = race.racers.map((r) => r.best);
  // A car whose every lap was deleted has no best; it isn't the front.
  const front = Math.min(...bests.filter(Boolean));
  assert.ok(
    track !== monza || (Math.min(...bests) > 78_000 && Math.max(...bests) < 112_000),
    `${at}: laps from 1:18 to 1:52 (${fmt(Math.min(...bests))} to ${fmt(Math.max(...bests))})`,
  );
  assert.ok(
    race.msgs.some((m) => m.kind === "fastest"),
    "fastest laps are called",
  );
  // The race's best sectors come from clean laps, so the fastest lap is no quicker than them.
  const sum = race.sectors.reduce((a, b) => a + b, 0);
  assert.ok(
    race.sectors.every((ms) => ms > 0) && sum <= front,
    `${at}: the race's best sectors are set and within the fastest lap (${fmt(sum)})`,
  );
  const strikes = race.racers.reduce((n, r) => n + r.strikes, 0);
  return { front, lap: median(bests), win: table[0]!.time, strikes };
};
const levels = (["amateur", "intermediate", "pro", "legends"] as const).map((lv) => field(lv));
console.log(
  levels
    .map((l) => `best ${fmt(l.front)} median ${fmt(l.lap)} win ${fmt(l.win)} ${l.strikes} strikes`)
    .join("\n"),
);
const [am, mid, pro, leg] = levels as [
  (typeof levels)[0],
  (typeof levels)[0],
  (typeof levels)[0],
  (typeof levels)[0],
];
// The ladder: on the 4 MJ battery the front of amateur and intermediate lapped about 1:36 and
// 1:31, both quicker now by as much as a clean lap is. Pro's front laps about 1:21 and its winner
// takes about 7:08, as legends' do.
const near = (ms: number, want: number, by: number) => Math.abs(ms - want * BATTERY) < by;
assert.ok(near(am.front, 95_500, 1500), `amateur's front laps about 1:36 (${fmt(am.front)})`);
assert.ok(near(mid.front, 91_000, 1500), `intermediate's about 1:31 (${fmt(mid.front)})`);
assert.ok(Math.abs(pro.front - 81_000) < 1000, `pro's about 1:21 (${fmt(pro.front)})`);
assert.ok(Math.abs(pro.win - 428_000) < 10_000, `pro's winner takes about 7:08 (${fmt(pro.win)})`);
assert.ok(pro.lap < mid.lap && mid.lap < am.lap, "the better the field, the quicker it laps");
assert.ok(am.strikes > 0, "computer cars make mistakes and pay for them");
assert.ok(pro.strikes < am.strikes, "and pros make fewer");
// Legends: no mistakes (at most a knock-on from a car ahead), and pro drives as hard, so the two
// winners are within 1% (one race each, and pro has slower cars and the odd mistake).
const legends = (l: typeof leg, p: typeof pro, at: string, track: Track = monza) => {
  assert.ok(l.strikes <= 1, `${at}: legends keep it on the track (${l.strikes} strikes)`);
  // Within half a percent: each is one race's fastest lap.
  assert.ok(l.front < p.front * 1.005, `${at}: the quickest legend laps with the quickest pro`);
  let r = l.win / p.win;
  // One race swings more than the limit (Barcelona's seed 3 is 1.0146, seeds 1-8 average 1.0011),
  // so one that's over is judged on the mean of seeds 1-8.
  if (r >= 1.005) {
    const ratios = [1, 2, 3, 4, 5, 6, 7, 8].map(
      (s) => field("legends", track, s).win / field("pro", track, s).win,
    );
    r = ratios.reduce((a, b) => a + b) / ratios.length;
    console.log(`${at}: legends against pro over seeds 1-8 ${r.toFixed(4)}`);
  }
  assert.ok(r > 0.99 && r < 1.005, `${at}: legends and pro win alike (${r.toFixed(4)})`);
};
legends(leg, pro, "Monza");

// Pro's pole on the tracks with a figure to hold it to: Verstappen's, in the best car (WEEKEND).
const POLE: Record<string, number> = {
  monza: 80_200,
  silverstone: 88_450,
  austin: 94_000,
  lasvegas: 88_000,
  yasmarina: 85_480,
  monaco: 68_240,
  lusail: 85_160,
  suzuka: 86_983,
  jeddah: 87_294,
  baku: 101_117,
  singapore: 89_158,
  imola: 74_704,
};
// The ladder carries to every track. A clean lap at your grip on the racing line stands in for
// you: pro's front runner stays about as close to it as at Monza, so pro is as hard everywhere.
// Not on the tracks in POLE, where the stand-in can be far off (at Silverstone by 3 s). The lower
// levels drive nearer the centreline, which costs more on twisty tracks (Silverstone and
// Interlagos most), so they may be easier than at Monza but never harder. Each is one race's
// fastest lap, which swings about 1.5 s either way with who ends up where, so the margins are wider
// than the lap's worth: averaged over six seeds the fields are no slower.
const clean = (track: Track) => cleanLap(track);
const proGap = pro.front / clean(monza);
for (const def of TRACKS.slice(1)) {
  const t = getTrack(def.id);
  const [a, m, p, l] = (["amateur", "intermediate", "pro", "legends"] as const).map((lv) =>
    field(lv, t),
  ) as [typeof pro, typeof pro, typeof pro, typeof pro];
  const gap = p.front / clean(t);
  console.log(
    `${def.name}: fronts ${[a, m, p, l].map((x) => fmt(x.front)).join(", ")}, pro at ${gap.toFixed(3)} of a clean lap`,
  );
  assert.ok(p.lap < m.lap && m.lap < a.lap, `${def.name}: the better the field, the quicker`);
  if (!POLE[def.id])
    assert.ok(Math.abs(gap - proGap) < 0.02, `${def.name}: pro is as hard as at Monza`);
  const ratio = (x: number, y: number) => `(${(x / y).toFixed(4)})`;
  assert.ok(
    a.front / p.front > am.front / pro.front - 0.03,
    `${def.name}: amateur no harder ${ratio(a.front, p.front)}`,
  );
  assert.ok(
    // Wider than the lap's swing alone needs: the 4 MJ battery spreads the single races more.
    m.front / p.front > mid.front / pro.front - 0.025,
    `${def.name}: intermediate too ${ratio(m.front, p.front)}`,
  );
  legends(l, p, def.name, t);
}

// Races a plan as given, alone: held to it every frame, as the team re-plans at the line.
const raced = (race: Race, at: number[], tyres: Tyre[], secs: number) => {
  const r = race.racers[0]!;
  [r.tyre, r.stints] = [tyres[0]!, [tyres[0]!]];
  race.slips = false;
  for (let f = 0; f < secs / DT && r.finish === null; f++) {
    [r.stops, r.plan] = [at, tyres];
    tick(race, still, DT);
  }
  return r.finish!;
};
// Strategy: the one-stops on every pair of compounds, alone, on a mid pace, all come out close.
{
  const plans = (
    [
      ["soft", "medium", 2],
      ["medium", "hard", 3],
      ["soft", "hard", 2],
      ["hard", "medium", 3],
    ] as const
  ).map(([a, b, at]) => raced(solo(10), [at], [a, b], 900));
  console.log(`soft-medium, medium-hard, soft-hard, hard-medium: ${plans.map(fmt).join(", ")}`);
  assert.ok(Math.max(...plans) - Math.min(...plans) < 10_000, "every strategy comes out close");
}

// The computer's strategy model, per track. Its two numbers, measured on driver 10 alone: how a
// lap slows on a worn set (lap time going as grip ^ -GRIP_POWER) and what a stop costs, in
// fresh-medium laps. Then its pick for a 10-lap race, raced against the next best, the best with
// each number of stops and a no-stop: within a second and a half of the quickest.
const alone = (t: Track, laps: number, stops: number[], tyres: Tyre[]) => {
  const race = newRace(t, GRID, seededPro(7), "medium", "pro", laps);
  race.racers = race.racers.filter((r) => r.id === 10);
  const r = race.racers[0]!;
  [r.tyre, r.stints, r.stops, r.plan] = [tyres[0]!, [tyres[0]!], stops, tyres];
  race.slips = false;
  return { race, r };
};
for (const def of TRACKS) {
  const t = getTrack(def.id);
  const lapAt = (life: number) => {
    const { race, r } = alone(t, 3, [], ["medium"]);
    for (let f = 0; f < 400 / DT && r.laps < 3; f++) {
      [r.life, r.stops, r.plan] = [life, [], ["medium"]];
      tick(race, still, DT);
    }
    return r.best;
  };
  const stopping = (stops: number[]) => {
    const { race, r } = alone(t, 3, stops, ["medium", "medium"]);
    for (let f = 0; f < 600 / DT && r.finish === null; f++) {
      [r.life, r.stops, r.plan] = [1, stops, ["medium", "medium"]];
      tick(race, still, DT);
    }
    return r.finish!;
  };
  const fresh = lapAt(1);
  const power = Math.log(lapAt(0.6) / fresh) / -Math.log(grip(0.6, "medium"));
  const stop = (stopping([2]) - stopping([])) / fresh;
  const all = strategies(10, t);
  // Two stops are only weighed where tyres wear fast, so there may be none to race.
  const rivals = [
    ...all.slice(0, 2),
    ...[1, 2].map((n) => all.find((o) => o.at.length === n)),
  ].filter((o) => o !== undefined);
  const times = [...new Set(rivals)].map(({ at, tyres }) =>
    raced(alone(t, 10, at, tyres).race, at, tyres, 2400),
  );
  console.log(
    `${def.name}: grip power ${power.toFixed(3)}, a stop ${stop.toFixed(3)} laps, ` +
      `pick ${fmt(times[0]!)} against ${times.slice(1).map(fmt).join(", ")}`,
  );
  assert.ok(Math.abs(power - t.GRIP_POWER) < 0.04, `${def.name}: grip power ${power.toFixed(3)}`);
  assert.ok(Math.abs(stop - t.STOP_LAPS) < 0.02, `${def.name}: a stop ${stop.toFixed(3)} laps`);
  assert.ok(
    times[0]! - Math.min(...times) < 1500,
    `${def.name}: the model's pick is near the best`,
  );
}

// The longest race: everyone takes the flag, on two compounds and no more than three stops, the team
// re-planning as it goes, and never runs a set down to nothing.
{
  const laps = FULL;
  const t0 = performance.now();
  const race = newRace(monza, GRID, seeded(3), "medium", "pro", laps);
  race.racers = race.racers.filter((r) => r.id !== 0);
  let worn = 1;
  run(race, 60 * laps * 2, () => {
    for (const r of race.racers) if (r.finish === null) worn = Math.min(worn, r.life);
    return race.racers.every((r) => r.finish !== null);
  });
  assert.ok(
    race.racers.every((r) => r.finish !== null && r.laps >= laps - 1),
    `${laps} laps: everyone takes the flag, a lap down at most`,
  );
  assert.ok(
    race.racers.every((r) => new Set(r.stints).size > 1 && r.stints.length <= 4),
    `${laps} laps: two compounds, three stops at most`,
  );
  assert.ok(worn > 0.05, `${laps} laps: no set runs out (${worn.toFixed(2)} left at worst)`);
  console.log(
    `${laps} laps: won in ${fmt(results(race)[0]!.time)}, raced in ${((performance.now() - t0) / 1000).toFixed(0)} s`,
  );
}

// A car that never gets to the flag doesn't hold the classification up: the race is done three
// average laps after the winner, and it's classified on an estimate behind.
{
  const race = newRace(monza, GRID, seeded(7), "medium", "pro", 2);
  race.racers = race.racers.filter((r) => r.id === 10 || r.id === 11);
  race.slips = false;
  race.racers[1]!.launch = Infinity;
  // Two compounds, so it isn't disqualified; too short a race to plan a stop.
  race.racers[0]!.stints = ["medium", "hard"];
  run(race, 600, () => race.done);
  const won = race.racers[0]!.finish!;
  assert.ok(race.done && race.racers[1]!.finish === null, "done without the car that never left");
  assert.ok(Math.abs(race.t - won * 2.5) < 1000, "three average laps after the winner");
  assert.deepEqual(
    results(race).map((r) => r.id),
    [10, 11],
    "and it's classified last",
  );
  assert.ok(results(race)[1]!.down > 0, "laps down");
}

// Penalties count as the cars take the flag: in 3 s ahead with 5 s to serve is 2 s behind.
{
  const race = newRace(monza, GRID, seeded(7));
  const [a, b] = [race.racers[1]!, race.racers[2]!];
  [a.finish, a.penalty, b.finish, a.laps, b.laps] = [100_000, 5000, 103_000, race.laps, race.laps];
  assert.deepEqual(order(race).slice(0, 2), [b, a], "the tower orders finishers with penalties");
  assert.deepEqual([gap(race, b), gap(race, a)], [0, 2], "and gaps them with penalties");
}

// Qualifying sets the whole grid: the cars line up front to back in the order given.
{
  const grid = GRID.slice().reverse();
  const race = newRace(monza, grid, seeded(7));
  assert.deepEqual(
    race.racers
      .slice()
      .sort((a, b) => b.dist - a.dist)
      .map((r) => r.id),
    grid,
    "the grid lines up in the order given",
  );
}

// Qualifying, run as the drive runs it: every race ticked together. On every track each
// computer car sets a time, and you, sat still with no lap, start last. At Monza you're driven by
// the computer instead, set a time too, and the live delta stays sensible all the way round (the
// computer at your grip, without pro's edge, is about 6 s off pole). Pole is your lap where you've
// set one.
for (const { id, name } of TRACKS) {
  const q = newQuali(getTrack(id), "pro", seeded(5), WEEKEND);
  const me = q[0]!.racers[0]!;
  const drive = id === "monza";
  let worst = 0;
  for (let f = 0; f < 300 / DT && !q.slice(drive ? 0 : 1).every((r) => r.done); f++) {
    for (const race of q) if (!race.done) tick(race, drive ? aiInput(me, q[0]!) : still, DT);
    worst = Math.max(worst, Math.abs(qualiDelta(q) ?? 0));
  }
  const order = qualiOrder(q);
  assert.ok(
    order.every((o) => o.best > 0 || o.id === 0),
    `${name}: every computer car sets a quali time`,
  );
  if (drive)
    assert.ok(me.best > 0 && worst > 0 && worst < 10, `${name}: a lap and a delta (${worst})`);
  else assert.equal(order.at(-1)!.id, 0, `${name}: no time starts last`);
  const pole = order[0]!.best;
  if (POLE[id]) {
    const want = fmt(POLE[id]);
    assert.ok(Math.abs(pole - POLE[id]) < 500, `${name}: pro pole about ${want} (${fmt(pole)})`);
    console.log(`${name} quali: pole ${fmt(pole)}`);
  }
}

// Finishing a Grand Prix on a single compound is a disqualification, classified last; in the
// sprint it's allowed.
for (const laps of [10, SPRINT]) {
  const race = newRace(monza, GRID, seeded(7), "medium", "pro", laps);
  race.racers = race.racers.filter((r) => r.id === 10 || r.id === 11);
  const [a, b] = race.racers as [Race["racers"][number], Race["racers"][number]];
  [a.finish, a.laps, a.stints, b.finish, b.laps, b.stints] = [
    1,
    laps,
    ["medium"],
    2,
    laps,
    ["medium", "hard"],
  ];
  const table = results(race);
  assert.deepEqual(
    table.map((r) => [r.id, r.dsq]),
    laps === SPRINT
      ? [
          [10, false],
          [11, false],
        ]
      : [
          [11, false],
          [10, true],
        ],
    laps === SPRINT ? "one compound is fine in the sprint" : "one compound is a DSQ",
  );
}

// Incidents. A few computer cars spread round Monza, the dice for breakdowns put away.
const incident = (ids: number[], seed = 7) => {
  const race = newRace(monza, GRID, seeded(seed), "medium", "pro", 10, true);
  race.racers = race.racers.filter((r) => ids.includes(r.id));
  for (const r of race.racers) r.failAt = Infinity;
  race.slips = false;
  return race;
};
const onTarmac = (r: Race["racers"][number]) =>
  Math.abs(lateral(r.car.x, r.car.y, r.p)) < HALF[atDist(r.p * LENGTH)]!;
// A breakdown out of reach of the pits: the car coasts off the tarmac and stops, the VSC holds
// everyone to its speed, then the green clears the wreck away.
{
  const race = incident([4, 10]);
  const [a, b] = race.racers as [Race["racers"][number], Race["racers"][number]];
  [b.failAt, b.fault] = [1500, "Engine"];
  run(race, 120, () => b.out !== null);
  assert.equal(b.out, b.fault, "a breakdown retires the car");
  assert.ok(!onTarmac(b) && b.wreck, "off the tarmac");
  assert.equal(race.neutral?.kind, "vsc", "and brings the VSC");
  run(race, 5);
  assert.ok(a.car.v < 41, `the VSC holds the others to its speed (${a.car.v.toFixed(1)})`);
  run(race, 120, () => race.neutral === null);
  assert.ok(race.neutral === null && !b.wreck, "the VSC ends and the wreck is cleared");
  assert.ok(
    race.msgs.some((m) => m.text === "Green flag"),
    "with the green flag",
  );
}
// A crash: head on into the pit wall at 216 km/h. Out comes the Safety Car; the field queues
// behind it with nobody passing, a computer car due a stop soon takes the cheap one, and at the
// restart each car is racing again over the line.
{
  const ids = [2, 4, 6, 8, 10, 12, 14, 16];
  const race = incident(ids);
  run(race, 90);
  const x = race.racers.at(-1)!;
  const [px, py] = pointAt(-150, HALF[0]! - 1);
  Object.assign(x.car, { x: px, y: py, h: dirAt(nearest(px, py).p) + Math.PI / 2, v: 60 });
  x.launch = Infinity;
  run(race, 0.5, () => x.out !== null);
  assert.equal(x.out, "Crash", "a hard hit on a wall is a crash out");
  assert.equal(race.neutral?.kind, "sc", "and brings the Safety Car");
  const rest = race.racers.filter((r) => r !== x);
  const stints = rest.map((r) => r.stints.length);
  const rank = (rs: typeof rest) =>
    rs
      .slice()
      .sort((p, q) => q.dist - p.dist)
      .map((r) => r.id);
  const before = rank(rest);
  let spread = Infinity;
  let opened = 0;
  let bunched = 0;
  let frames = 0;
  run(race, 400, () => {
    if (race.sc?.caught && race.sc.run > LENGTH / 2) {
      const ds = rest.filter((r) => !r.pit).map((r) => r.dist);
      const each = (Math.max(...ds) - Math.min(...ds)) / (ds.length - 1);
      spread = Math.min(spread, each);
      // The leader, with the Safety Car still ahead, drops back from it; the rest stay bunched up.
      const lead = rest.filter((r) => !r.pit).sort((a, b) => b.dist - a.dist)[0]!;
      if (race.neutral?.ending && race.sc && !race.sc.lane) {
        opened = Math.max(opened, monza.ahead(lead.p * LENGTH, race.sc.p * LENGTH));
        [bunched, frames] = [bunched + each, frames + 1];
      }
    }
    return rest.every((r) => !r.held);
  });
  const pitted = rest.filter((r, k) => r.stints.length > stints[k]!);
  const kept = (ids: number[]) => ids.filter((id) => !pitted.some((r) => r.id === id));
  console.log(`Safety Car: ${pitted.length} stopped under it, ${spread.toFixed(1)} m a car`);
  assert.deepEqual(kept(rank(rest)), kept(before), "nobody passes under the Safety Car");
  assert.ok(spread < 15, `the field closes up (${spread.toFixed(1)} m a car)`);
  assert.ok(opened > 25, `the leader drops back once it's in (${opened.toFixed(1)} m)`);
  bunched /= Math.max(1, frames);
  assert.ok(bunched < 15, `and the rest stay bunched up (${bunched.toFixed(1)} m a car)`);
  assert.ok(pitted.length > 0, "a cheap stop under the Safety Car is taken");
  assert.ok(race.neutral === null && !x.wreck, "the restart clears the wreck");
}
// A crash off the start: the field's past the pit exit before the Safety Car's out, so most are
// waved past it. Waved or not, nobody passes another car on the way round to it.
{
  const race = incident([...Array(CARS).keys()].slice(1));
  run(race, 0.5);
  const x = race.racers.at(-1)!;
  const [px, py] = pointAt(x.p * LENGTH, HALF[0]! - 1);
  Object.assign(x.car, { x: px, y: py, h: dirAt(x.p) + Math.PI / 2, v: 60 });
  x.launch = Infinity;
  run(race, 1, () => x.out !== null);
  assert.equal(race.neutral?.kind, "sc", "a crash off the start brings the Safety Car");
  const rest = race.racers.filter((r) => r !== x);
  let was = rest.map((r) => r.dist);
  let passes = 0;
  let waved = false;
  run(race, 200, () => {
    for (const [i, a] of rest.entries())
      for (const [j, b] of rest.entries())
        if (!a.pit && !b.pit && was[i]! > was[j]! && a.dist < b.dist) passes++;
    was = rest.map((r) => r.dist);
    waved ||= rest.some((r) => r.waved);
    return !race.sc || race.sc.caught;
  });
  assert.ok(waved, "cars are waved past");
  assert.equal(passes, 0, "nobody passes on the way to the Safety Car");
}
// A smaller hit leaves lasting damage, and a puncture costs grip, not top speed, and is fixed at
// the box.
{
  const race = incident([10, 11]);
  const [a, b] = race.racers as [Race["racers"][number], Race["racers"][number]];
  for (const r of race.racers) r.launch = Infinity;
  const put = (r: typeof a, m: number, v: number) => {
    const [x, y] = pointAt(m, 0);
    Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v });
    r.p = nearest(x, y).p;
  };
  put(a, 3996, 40);
  put(b, 4000, 22);
  run(race, DT);
  assert.ok(a.damage > 0 && !a.out, `an 18 m/s hit is damage (${a.damage.toFixed(3)})`);
  const limp = incident([10]);
  const r = limp.racers[0]!;
  run(limp, 30);
  [r.puncture, r.stops, r.plan] = [true, [r.laps + 1], [r.tyre, "hard"]];
  const from = limp.t;
  let fastest = 0;
  run(limp, 600, () => {
    if (r.puncture && limp.t - from > 10_000) fastest = Math.max(fastest, r.car.v);
    return r.stints.length > 1;
  });
  assert.ok(!r.puncture && r.stints.length === 2, "a puncture is fixed at the stop");
  assert.ok(fastest > 70, `flat out on the straights (${(fastest * 3.6).toFixed(0)} km/h)`);
  // A set run to nothing punctures its most worn tyre.
  const worn = incident([10]);
  const w = worn.racers[0]!;
  run(worn, 30);
  [w.life, w.wear] = [0, [0.3, 0.2, 0, 0.1]];
  run(worn, 120, () => w.puncture);
  assert.ok(w.puncture && w.flat === 2, `the worn-out tyre punctures (${w.flat})`);
}
// A hit from behind: the car behind is at fault and takes a time penalty, 5 s (10 s if it punctured
// or put the other out), and its front wing breaks, or comes off in a big one; alongside it's a
// racing incident. The next stop fits a new wing.
{
  const hit = (behind: number, v = 40) => {
    const race = incident([10, 11]);
    const [a, b] = race.racers as [Race["racers"][number], Race["racers"][number]];
    for (const r of race.racers) r.launch = Infinity;
    const put = (r: typeof a, m: number, v: number) => {
      const [x, y] = pointAt(m, 0);
      Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v });
      r.p = nearest(x, y).p;
    };
    put(a, 4000 - behind, v);
    put(b, 4000, 22);
    run(race, DT);
    return { race, a, b };
  };
  const { race, a, b } = hit(4);
  assert.ok(
    a.penalty === 5000 || a.penalty === 10000,
    `the car behind is penalised (${a.penalty})`,
  );
  assert.equal(b.penalty, 0, "and the car ahead isn't");
  assert.equal(a.frontWing, 0, "a big hit tears its front wing off");
  assert.equal(b.frontWing, 1, "and the car ahead keeps its wing");
  assert.ok(
    race.msgs.some((m) => m.kind === "penalty" && /collision/.test(m.text)),
    "it's called",
  );
  const before = a.penalty;
  run(race, DT);
  assert.equal(a.penalty, before, "one contact is one penalty");
  // A tap is a racing incident that leaves the wing whole, a firmer one only bends it.
  const tap = hit(4, 22 + 5);
  assert.equal(tap.a.penalty, 0, `minor contact isn't penalised (${tap.a.penalty})`);
  assert.equal(tap.a.frontWing, 1, "and a tap leaves the wing whole");
  const knock = hit(4, 22 + 10).a.frontWing;
  assert.ok(knock > 0 && knock < 1, `a firmer one bends it (${knock})`);
  const alongside = hit(1);
  assert.equal(alongside.a.penalty + alongside.b.penalty, 0, "alongside is a racing incident");
  const grip = (r: typeof a) => carGrip(race, r);
  const whole = grip(b);
  assert.ok(grip(a) < whole, "a missing wing costs grip");
  // The stop fits a new one, a few seconds on.
  [a.launch, b.launch] = [0, 0];
  [a.stops, a.plan] = [[a.laps + 1], [a.tyre, "hard"]];
  run(race, 600, () => a.stints.length > 1 && a.stop <= 0);
  assert.equal(a.frontWing, 1, "the stop fits a new front wing");
}
// A shortcut: off the track and back on well further along, sooner than a clean car could, is 5 s;
// taking a place from a car that was ahead owes it back, and not giving it is 10 s instead. A trip
// off that saves nothing, one lifted off until the time's given back, or one a hit caused, costs
// only the track limits.
{
  const cut = (mid: number, back: number, ahead = false, lifted = 0) => {
    const race = incident([10, 11]);
    const [a, b] = race.racers as [Race["racers"][number], Race["racers"][number]];
    for (const r of race.racers) r.launch = Infinity;
    // Teleported cars keep their progress from before, so a jump counts as ground gained.
    const put = (r: typeof a, m: number, lat: number, v: number, sync = false) => {
      const [x, y] = pointAt(m, lat);
      Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v });
      if (sync) [r.p, r.dist] = [nearest(x, y).p, m];
    };
    put(a, 1200, 0, 50, true);
    put(b, ahead ? 1250 : 800, 0, 20, true);
    b.cap = 20;
    run(race, DT);
    put(a, 1210, HALF[0]! + 3, 50);
    run(race, 0.1);
    put(a, mid, HALF[0]! + 3, 50);
    run(race, 0.1);
    put(a, back, 0, 50);
    run(race, 0.1);
    // Parked for `lifted` s, then on to where it's judged at a clean car's pace.
    put(a, back, 0, 0);
    run(race, lifted);
    assert.ok(a.penalty === 0 && !a.owe, "not judged at the rejoin");
    for (let m = back + 30; m <= back + 210; m += 30) {
      put(a, m, 0, 0);
      run(race, 30 / monza.limitAt(atDist(m), 1, 1));
    }
    [a.launch, b.launch] = [0, 0];
    return { race, a, b };
  };
  const plain = cut(1230, 1270);
  assert.equal(plain.a.penalty, 5000, `a shortcut is 5 s (${plain.a.penalty})`);
  assert.equal(plain.a.owe, null, "with nothing taken to give back");
  const nothing = cut(1230, 1232);
  assert.equal(nothing.a.penalty, 0, "a trip off that saves nothing isn't a shortcut");
  const lifted = cut(1230, 1270, false, 6);
  assert.equal(lifted.a.penalty, 0, "a shortcut given back by lifting is free");
  const pass = cut(1250, 1290, true);
  assert.equal(pass.a.penalty, 0, "a place taken is owed, not yet punished");
  assert.equal(pass.a.owe?.id, pass.b.id, "owed to the car it passed");
  assert.ok(
    pass.race.msgs.some((m) => /Give the position back/.test(m.text)),
    "it's called",
  );
  // Three corners on, it hasn't given the place back.
  pass.a.dist = pass.a.owe!.until + 1;
  run(pass.race, DT);
  assert.equal(pass.a.penalty, 10000, `not given back is 10 s (${pass.a.penalty})`);
  assert.equal(pass.a.owe, null, "and it's settled");
  const ok = cut(1250, 1290, true);
  ok.b.cap = 120;
  Object.assign(ok.b.car, { v: 80 });
  run(ok.race, 6, () => ok.a.owe === null);
  assert.equal(ok.a.penalty, 0, "a place given back costs nothing");
}
// The undercut: a rival just in front that stops brings a car with its own stop due soon in the
// lap after.
{
  const cover = (rival: boolean) => {
    const race = newRace(monza, GRID, seeded(7), "medium", "pro", 10);
    race.racers = race.racers.filter((r) => r.id === 10 || r.id === 11);
    race.slips = false;
    const [r, o] = race.racers as [Race["racers"][number], Race["racers"][number]];
    const put = (x: typeof r, m: number) => {
      const [px, py] = pointAt(m, x === r ? -2 : 2);
      Object.assign(x.car, { x: px, y: py, h: dirAt(m / LENGTH), v: 60 });
      [x.p, x.dist, x.launch, x.laps, x.lap.start] = [nearest(px, py).p, LENGTH + m, 0, 1, 0];
      x.lap.halfway = true;
    };
    // The rival a stop's worth of track behind, about where it'd rejoin from alongside.
    put(r, -100);
    put(o, -100 - monza.STOP_LAPS * LENGTH);
    [r.tyre, r.stints, r.life, r.stops, r.plan] = [
      "medium",
      ["medium"],
      0.55,
      [4],
      ["medium", "hard"],
    ];
    if (rival) [o.stints, o.set] = [["medium", "hard"], 1];
    run(race, 5, () => r.laps === 2);
    return r.laps === 2 && r.stops.includes(r.laps + 1);
  };
  assert.ok(cover(true), "a rival's stop is covered");
  assert.ok(!cover(false), "and without it, the plan stands");
}
// Blue flags: a lapped computer car lets a car a lap up by, and so does yours.
for (const id of [11, 0]) {
  const race = newRace(monza, GRID, seeded(7), "medium", "pro", 10);
  race.racers = race.racers.filter((r) => r.id === 10 || r.id === id);
  race.slips = false;
  const [fast, slow] = [
    race.racers.find((r) => r.id === 10)!,
    race.racers.find((r) => r.id === id)!,
  ];
  const put = (r: typeof fast, m: number, laps: number) => {
    const [x, y] = pointAt(m, 0);
    Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v: 60 });
    [r.p, r.dist, r.launch, r.laps, r.stops] = [nearest(x, y).p, laps * LENGTH + m, 0, laps, []];
  };
  put(fast, 3920, 3);
  put(slow, 3960, 2);
  slow.pace = 0.9;
  const at = (r: typeof fast) => r.p * LENGTH;
  let blue = false;
  for (let f = 0; f < 20 / DT && monza.ahead(at(slow), at(fast)) > LENGTH / 2; f++) {
    tick(race, id ? still : aiInput(slow, race), DT);
    blue ||= slow.blue !== 0;
  }
  assert.ok(blue, `${id ? "the computer" : "you"}: shown the blue flag`);
  assert.ok(monza.ahead(at(slow), at(fast)) < LENGTH / 2, `${id ? "the computer" : "you"}: let by`);
}
// Unlapping on track: a lapped car clearly quicker than the leader (only a little, and the tow
// brings the leader back to it) goes by it and, pulling away, isn't shown the blue flag to give
// the place back.
{
  const race = newRace(monza, GRID, seeded(7), "medium", "pro", 10);
  race.racers = race.racers.filter((r) => r.id === 10 || r.id === 11);
  race.slips = false;
  const [lead, lapped] = [
    race.racers.find((r) => r.id === 10)!,
    race.racers.find((r) => r.id === 11)!,
  ];
  const put = (r: typeof lead, m: number, laps: number) => {
    const [x, y] = pointAt(m, 0);
    Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v: 60 });
    [r.p, r.dist, r.launch, r.laps, r.stops] = [nearest(x, y).p, laps * LENGTH + m, 0, laps, []];
  };
  put(lead, 3960, 3);
  put(lapped, 3900, 2);
  // Slow enough that it can't Overtake its way back past on the straights.
  lead.pace = 0.6;
  lead.form = 0.92;
  const at = (r: typeof lead) => r.p * LENGTH;
  let blue = 0;
  run(race, 120, () => {
    if (monza.ahead(at(lead), at(lapped)) < LENGTH / 2) blue += lapped.blue ? 1 : 0;
    return false;
  });
  const by = monza.ahead(at(lead), at(lapped));
  assert.ok(by < LENGTH / 2 && by > 50, `the lapped car goes by and away (${by.toFixed(0)} m)`);
  assert.equal(blue, 0, "and isn't shown the blue flag to give it back");
}
// Lapped cars may overtake under the Safety Car: yours, a lap down, is taken past the queue and
// the Safety Car and round to its back, and the Safety Car comes in only once it's there.
{
  // Not the usual seed: on that one your car is just ahead of the leader on the road when lapped
  // cars are released, so it isn't a lap down yet.
  const race = incident([0, 2, 4, 6, 8, 10, 12, 14], 2);
  const me = race.racers.find((r) => r.id === 0)!;
  const drive = (secs: number, until = () => false) => {
    for (let f = 0; f < secs / DT && !until(); f++) tick(race, aiInput(me, race), DT);
  };
  drive(90);
  [me.dist, me.laps] = [me.dist - LENGTH, me.laps - 1];
  const x = race.racers.find((r) => r.id === 14)!;
  const [px, py] = pointAt(-150, HALF[0]! - 1);
  Object.assign(x.car, { x: px, y: py, h: dirAt(nearest(px, py).p) + Math.PI / 2, v: 60 });
  x.launch = Infinity;
  drive(1, () => x.out !== null);
  assert.equal(race.neutral?.kind, "sc", "a crash brings the Safety Car");
  let [waved, early] = [false, false];
  const from = race.t;
  drive(600, () => {
    waved ||= me.unlap;
    early ||= !!race.neutral?.ending && me.unlap;
    return race.neutral === null;
  });
  const rest = race.racers.filter((r) => r !== x);
  const lead = rest.reduce((a, b) => (b.dist > a.dist ? b : a));
  const texts = race.msgs.map((m) => m.text);
  console.log(`Unlapping: Safety Car out ${((race.t - from) / 1000).toFixed(0)} s`);
  // Picked up by the Safety Car ahead of the leader, or waved through once the queue's formed.
  const said = ["Lapped cars may overtake", "Safety Car waving cars past"];
  assert.ok(said.some((m) => texts.includes(m)) && waved, "lapped cars are waved through");
  assert.ok(!early, "the Safety Car's in only once they're back");
  assert.ok(race.neutral === null && !me.unlap, "and racing starts again");
  assert.ok(
    lead.dist - me.dist < 200,
    `back on the lead lap (${(lead.dist - me.dist).toFixed(0)} m)`,
  );
  assert.ok(
    rest.every((r) => r === me || r.dist > me.dist),
    "at the back of the queue",
  );
}
// Under the Safety Car the team drives your car, whatever you're pressing: no track limits, no
// hit, in the queue, until it hands the car back, three seconds' countdown after the Safety Car's
// called in. Asked to box, it takes you in under it, and drives on until the stop's done.
for (const boxing of [false, true]) {
  const race = incident([0, 2, 4, 6, 8, 10, 12, 14]);
  const me = race.racers.find((r) => r.id === 0)!;
  const flat = { gas: true, brake: false, steer: 1, ot: false };
  const drive = (secs: number, until = () => false) => {
    for (let f = 0; f < secs / DT && !until(); f++)
      tick(race, teamDriving(race, me) ? flat : aiInput(me, race), DT);
  };
  drive(90);
  const x = race.racers.find((r) => r.id === 14)!;
  const [px, py] = pointAt(-150, HALF[0]! - 1);
  Object.assign(x.car, { x: px, y: py, h: dirAt(nearest(px, py).p) + Math.PI / 2, v: 60 });
  x.launch = Infinity;
  drive(1, () => x.out !== null);
  assert.equal(race.neutral?.kind, "sc", "a crash brings the Safety Car");
  assert.ok(teamDriving(race, me), "and the team takes your car");
  if (boxing) toggleBox(race);
  const [strikes, stints] = [me.strikes, me.stints.length];
  let [queued, counted] = [false, false];
  drive(600, () => {
    queued ||= me.held;
    counted ||= handingBack(race) > 0;
    return !teamDriving(race, me);
  });
  const said = race.msgs.filter((m) => m.kind === "radio").map((m) => m.text);
  assert.ok(queued && me.strikes === strikes && me.damage === 0, "driven clean in the queue");
  assert.ok(!me.out && counted, "and handed back after a countdown");
  if (!boxing) assert.ok(race.neutral?.ending, "as the Safety Car comes in");
  if (boxing) {
    assert.equal(me.stints.length, stints + 1, "asked to box, it stops under the Safety Car");
    assert.equal(me.box, false, "and the request's done");
  } else {
    assert.equal(me.stints.length, stints, "not asked, it stays out");
    assert.ok(
      said.some((t) => t.startsWith("Safety Car's in this lap.")),
      "with a word on the radio",
    );
  }
}
// A pass into a braking zone: given up by default, so the car isn't left off its line going into
// the corner, but pressed on with by an aggressive driver already level with the car it's passing.
// No one pulls out for one once the zone's begun.
{
  const corner = monza.CORNERS[4]!;
  const pass = (aggression: number, ahead: number, lane: number, v = 60) => {
    const race = incident([4, 10]);
    const [chaser, other] = race.racers as [Race["racers"][number], Race["racers"][number]];
    const place = (r: typeof chaser, d: number, off: number, speed: number) => {
      const m = corner.turnIn - 125 + d;
      const [x, y] = pointAt(m, LEVELS.pro.line * RACING[atDist(m)]! + off);
      Object.assign(r.car, { x, y, h: dirAt((m + LENGTH) / LENGTH), v: speed });
      [r.p, r.launch] = [nearest(x, y).p, 0];
    };
    place(chaser, 0, lane, 60);
    place(other, ahead, 0, v);
    race.t = 1000;
    const seat = driver(race, chaser.id);
    const was = seat.aggression;
    seat.aggression = aggression;
    chaser.lane = lane;
    aiInput(chaser, race);
    seat.aggression = was;
    return chaser.lane;
  };
  assert.notEqual(pass(100, 0, 3), 0, "an aggressive driver level with the car presses on");
  assert.equal(pass(0, 0, 3), 0, "a cautious one gives it up");
  assert.equal(pass(100, 15, 3), 0, "one still a car's length behind does, whoever it is");
  assert.equal(pass(100, 8, 0, 55), 0, "and no one pulls out once the zone's begun");
}
// Defending, F1's way: a car behind that pulls out is covered with one move on the straight; a
// switch back isn't followed, a car alongside isn't moved across, and by the braking zone the
// defender's back on the line.
{
  const turn = monza.CORNERS.find((c) => c.name === "Ascari")!.turnIn;
  const setup = (aggression: number, behind: number, side: number, from = 500) => {
    const race = incident([4, 10]);
    const [me, ahead] = race.racers as [Race["racers"][number], Race["racers"][number]];
    const place = (r: typeof me, d: number, off: number) => {
      const m = turn - from + d;
      const [x, y] = pointAt(m, LEVELS.pro.line * RACING[atDist(m)]! + off);
      Object.assign(r.car, { x, y, h: dirAt((m + LENGTH) / LENGTH), v: 70 });
      [r.p, r.launch, r.dist] = [nearest(x, y).p, 0, m];
    };
    place(ahead, 0, 0);
    place(me, -behind, side);
    race.t = 1000;
    const seat = driver(race, ahead.id);
    const step = () => {
      const was = seat.aggression;
      seat.aggression = aggression;
      aiInput(ahead, race);
      seat.aggression = was;
      return ahead.defend;
    };
    return { step, move: (off: number, d = -behind) => place(me, d, off), place, ahead };
  };
  const right = setup(100, 10, 3);
  assert.ok(right.step() > 1, "it moves to the side you pull out to");
  right.move(-3);
  assert.ok(right.step() > 1, "once: switching back isn't followed");
  assert.ok(setup(100, 10, -3).step() < -1, "either side");
  assert.equal(setup(100, 10, 0).step(), 0, "no move for a car still in the tow");
  assert.equal(setup(100, 3, 3).step(), 0, "nor across a car alongside");
  assert.equal(setup(100, 60, 3).step(), 0, "nor for one too far back to try");
  assert.equal(setup(100, 10, 3, 100).step(), 0, "nor under braking");
  const zone = setup(100, 10, 3);
  zone.step();
  zone.place(zone.ahead, 400, 0);
  assert.equal(zone.step(), 0, "back on the line for the corner");
}
// Called in while you're in the pits under it, the team drives you out and on until the Safety
// Car's gone, then hands back with the call it held.
{
  const race = incident([...Array(CARS).keys()]);
  const me = race.racers.find((r) => r.id === 0)!;
  const drive = (secs: number, until = () => false) => {
    for (let f = 0; f < secs / DT && !until(); f++) tick(race, aiInput(me, race), DT);
  };
  drive(90);
  const x = race.racers.find((r) => r.id === CARS - 1)!;
  const [px, py] = pointAt(-150, HALF[0]! - 1);
  Object.assign(x.car, { x: px, y: py, h: dirAt(nearest(px, py).p) + Math.PI / 2, v: 60 });
  x.launch = Infinity;
  drive(1, () => x.out !== null);
  assert.equal(race.sc?.lane, "out", "the Safety Car comes out of the pit lane");
  assert.ok(monza.inPit(race.sc!.car.x, race.sc!.car.y, race.sc!.p), "from in the lane");
  // The queue forms first: the cars it picked up ahead of the leader have to get back round.
  drive(600, () => {
    if (race.sc) race.sc.run = 0;
    return !!race.sc?.caught && !race.racers.some((r) => r.unlap);
  });
  assert.ok(race.sc?.caught, "and the leader catches it");
  toggleBox(race);
  // A long clean-up: the Safety Car stays out until you're in the lane.
  drive(600, () => (race.sc && (race.sc.run = 0), me.pit));
  assert.ok(race.sc && !race.neutral!.ending, "into the pits under the Safety Car");
  race.sc.run = LENGTH;
  drive(1, () => race.neutral!.ending);
  // Out of the lane is out once the stop's served: on the way in the car can leave its edge for a
  // moment while it turns for its box.
  drive(60, () => me.stints.length > 1 && !me.pit);
  assert.ok(race.sc, "out of the pits with the Safety Car in this lap");
  assert.ok(teamDriving(race, me) && handingBack(race) === 0, "the team still drives you");
  // It can have most of a lap to run to the pit entry.
  drive(200, () => handingBack(race) > 0);
  assert.ok(!race.sc, "and hands back once it's gone");
  const said = race.msgs.filter((m) => m.kind === "radio").at(-1)?.text ?? "";
  assert.ok(said.startsWith("Safety Car's in this lap."), "with the call it held");
}
// The radio: at Monza the boxes are before the line, so a stop ends inside the in-lap, and the
// out-lap after it is slow but no lap to call slow. Gap trends read from your side.
{
  const race = incident([0, 4]);
  const me = race.racers.find((r) => r.id === 0)!;
  const drive = (until: () => boolean) => {
    for (let f = 0; f < 600 / DT && !until(); f++) tick(race, aiInput(me, race), DT);
  };
  drive(() => me.laps >= 3);
  me.box = true;
  drive(() => me.stints.length > 1);
  const out = me.laps + 1;
  drive(() => me.laps > out);
  const slow = race.msgs.filter((m) => /cool-down|dropping|was slow|Slow lap/.test(m.text));
  assert.equal(slow.length, 0, "the out-lap isn't called slow");
}
assert.equal(trend(true, 1.5, 1.2, 1), ", you're taking 0.3 a lap", "catching the car ahead");
assert.equal(trend(true, 1.0, 1.6, 3), ", pulling away 0.2 a lap", "dropped by the car ahead");
assert.equal(trend(false, 2.0, 1.4, 2), ", closing 0.3 a lap", "caught by the car behind");
assert.equal(trend(false, 1.0, 1.05, 1), "", "a steady gap goes unsaid");
// The classification: each car's grid slot, and its laps on each set adding up to its race.
{
  const race = newRace(monza, GRID, seeded(3), "medium", "pro", lapsOf(DISTANCES[1]!, monza));
  race.racers = race.racers.filter((r) => r.id !== 0);
  run(race, 3600, () => race.done);
  const table = results(race);
  for (const r of table) {
    assert.equal(r.grid, GRID.indexOf(r.id) + 1, "the grid slot it started from");
    assert.equal(r.stintLaps.length, r.stints.length, "a lap count for every set");
    assert.ok(
      r.stintLaps.every((n) => n > 0),
      `no empty stint (${r.stintLaps})`,
    );
    const laps = r.stintLaps.reduce((a, b) => a + b, 0);
    assert.equal(laps, race.laps - r.down, "its stints add up to its laps");
  }
  assert.ok(
    table.some((r) => r.stops > 0),
    "a Grand Prix distance has stops",
  );
}
// Full qualifying at Monza: the whole field on track, every computer car sets a time in Q1, 16
// go through to Q2 and 10 to Q3, and nobody knocked out goes out again. You go out in Q1 and
// push until the flag, then the team brings you in. Pole is about the quick lap's on the same
// cars.
{
  const race = newSession(monza, "pro", seeded(5));
  const s = race.session!;
  const me = race.racers[0]!;
  goOut(race);
  assert.ok(!inGarage(me), "you go out when you ask");
  for (let seg = 0; seg < 3; seg++) {
    let most = 0;
    for (let f = 0; f < 1200 / DT && s.state === "running"; f++) {
      tickSession(race, teamDriving(race, me) || me.pitting ? still : aiInput(me, race), DT);
      most = Math.max(most, race.racers.filter((r) => !inGarage(r)).length);
    }
    assert.ok(most <= s.reached[seg]!.length, `only Q${seg + 1}'s cars go out (${most})`);
    if (seg === 0) {
      const timed = s.reached[0]!.filter((id) => s.best[0]![id]);
      assert.equal(timed.length, 24, "every car sets a Q1 time, yours too");
      assert.ok(inGarage(me) && !me.box, "and you're brought in after the flag");
    }
    nextSegment(race);
  }
  assert.equal(s.state, "done", "Q3 ends it");
  assert.deepEqual(
    s.reached.map((ids) => ids.length),
    [24, ...cutsOf(24)],
    "24, then 17, then 10",
  );
  const grid = sessionGrid(s);
  assert.deepEqual(
    grid.slice().sort((a, b) => a - b),
    realOf("pro"),
    "a full grid",
  );
  const pole = s.best[2]![grid[0]!]!;
  const quick = newQuali(monza, "pro", seeded(5), race.cars);
  for (const q of quick.slice(1)) run(q, 200, () => q.done);
  const quickPole = qualiOrder(quick.slice(1))[0]!.best;
  console.log(`Full qualifying: pole ${fmt(pole)}, quick ${fmt(quickPole)}`);
  // Up to about 0.3 s quicker as the track rubbers in, and traffic costs little.
  assert.ok(pole - quickPole > -800 && pole - quickPole < 500, "pole about the quick lap's");
}
// Full qualifying's extras. The track rubbers in about 0.3 s a lap by the end of Q3.
{
  const lap = (rubber: number) => {
    const q = newQuali(monza, "pro", seeded(3))[2]!;
    [q.slips, q.rubber] = [false, rubber];
    return run(q, 200, () => q.done).racers[0]!.best;
  };
  const gain = (lap(0) - lap(RUBBER)) / 1000;
  assert.ok(gain > 0.2 && gain < 0.45, `the track rubbers in (${gain.toFixed(2)} s)`);
}
// The set to go out on: a new one while there is one, else the one with the most life left.
{
  const set = (life: number, used = true) => ({
    tyre: "soft" as const,
    wear: [life, life, life, life],
    used,
  });
  assert.equal(bestSet([set(0.6), set(1, false), set(1, false)]), 1, "a new set first");
  assert.equal(bestSet([set(0.6), set(0.8), set(0.7)]), 1, "then the most life");
}
// A car stopped on track brings the red flag: every car's back in its garage, the clock stops,
// and after it the session goes on without the car that stopped.
{
  const race = newSession(monza, "pro", seeded(5));
  const s = race.session!;
  const x = race.racers[5]!;
  const go = (secs: number, until = () => false) => {
    for (let f = 0; f < secs / DT && !until(); f++) tickSession(race, still, DT);
  };
  go(600, () => s.phase[5] === "push");
  x.failAt = x.dist + 1;
  go(120, () => s.red > 0);
  assert.ok(s.red > 0, "a car stopped on track brings the red flag");
  assert.ok(
    race.racers.every((r) => inGarage(r) || r === x),
    "every car's in its garage",
  );
  const left = s.left;
  go(5);
  assert.equal(s.left, left, "the clock stops");
  let again = false;
  go(1200, () => {
    again ||= !x.out;
    return s.state !== "running";
  });
  assert.ok(!again, "the car that stopped is out for the segment");
  assert.ok(
    race.msgs.some((m) => m.text === "Green flag"),
    "and the session goes on",
  );
}
// Crawling round in front of a push lap is impeding: a warning, then three places on the grid.
{
  const race = newSession(monza, "pro", seeded(5));
  const s = race.session!;
  const me = race.racers[0]!;
  const pushes = () => race.racers.filter((r) => s.phase[r.id] === "push").length;
  for (let f = 0; f < 600 / DT && pushes() < 3; f++) tickSession(race, still, DT);
  goOut(race);
  for (let f = 0; f < 600 / DT && s.state === "running" && !s.drop; f++) {
    me.pace = 0.45;
    tickSession(race, teamDriving(race, me) || me.pitting ? still : aiInput(me, race), DT);
  }
  assert.ok(s.warned && s.drop === 3, `impeding: a warning, then a drop (${s.drop})`);
  const fake = { reached: [[0, 1, 2, 3, 4]], best: [[1, 2, 3, 4, 5]], drop: 3 } as Session;
  assert.deepEqual(sessionGrid(fake), [1, 2, 3, 0, 4], "three places down the grid");
  fake.drop = 9;
  assert.equal(sessionGrid(fake).at(-1), 0, "no further than the back");
}
// Career: the championships. Points as F1's, sprint points for a sprint, none for a car out or
// disqualified, teams on their drivers' points together, and a tie split on countback.
{
  const rest = (...first: number[]) => [
    ...first,
    ...[...Array(CARS).keys()].filter((id) => !first.includes(id)),
  ];
  const rounds = [
    // 2 wins, 5 is 9th; then 5 is 3rd, 2 is 4th, and 3 is out of the race though placed 2nd.
    { order: rest(2, 3, 9, 10, 11, 12, 13, 14, 5), none: [] },
    { order: rest(4, 3, 5, 2), none: [3] },
  ];
  const { drivers, teams } = standings(rounds, false);
  const pts = (id: number) => drivers.find((r) => r.k === id)!.points;
  assert.equal(pts(2), 25 + 12, "a win and a 4th");
  assert.equal(pts(5), 2 + 15, "a 9th and a 3rd");
  assert.equal(pts(3), 18, "nothing for a car out of the race");
  assert.equal(teams.find((t) => t.k === 1)!.points, pts(2) + pts(3), "a team's drivers together");
  const even = standings(
    [
      { order: rest(7, 1, 4, 6, 9, 10, 11, 12, 13), none: [] },
      { order: rest(1, 2, 3, 4, 5, 6, 8, 9, 7), none: [] },
    ],
    false,
  ).drivers;
  // 7: 25 + 2 = 27, 4: 15 + 12 = 27; 7 has the win.
  const at = (id: number) => even.findIndex((r) => r.k === id);
  assert.equal(even[at(7)]!.points, even[at(4)]!.points, "level on points");
  assert.ok(at(7) < at(4), "and a win puts 7 ahead on countback");
  assert.equal(standings([{ order: rest(9), none: [] }], true).drivers[0]!.points, 8, "sprint");
}
// A simulated quick qualifying lap has a computer car's edge, so it's on the pace of the field.
{
  const q = newQuali(monza, "pro", seeded(5));
  q[0]!.sim = true;
  for (let f = 0; f < 200 / DT; f++) for (const r of q) if (!r.done) tick(r, simInput(r), DT);
  const [mine, ...rest] = q.map((r) => r.racers[0]!.best!);
  assert.ok(
    mine! < Math.min(...rest) * 1.02,
    `simulated lap ${mine} near pole ${Math.min(...rest)}`,
  );
}
// A simulated Grand Prix: your car driven by the computer to the flag, stopping as the team
// planned, so it runs two compounds and is classified.
{
  const laps = lapsOf(DISTANCES[1]!, monza);
  const race = newRace(monza, GRID, seeded(11), "medium", "pro", laps, false);
  const me = race.racers[0]!;
  const plan = teamPlan(laps, monza, "medium");
  [me.stops, me.plan] = [plan.at, plan.tyres];
  for (let f = 0; f < 3600 / DT && !race.done; f++) tick(race, simInput(race), DT);
  assert.ok(race.done, "a simulated race gets done");
  const row = results(race).find((r) => r.id === 0)!;
  assert.ok(row.stops > 0 && !row.dsq && !row.out, `you stop and are classified (${row.stints})`);
}
// Full qualifying with the team driving: asked in the garage, it drives your out-lap whatever
// you're pressing, saving the battery, and hands it back with a countdown just short of the line;
// E on a push lap and it takes you in. Laps it drives yield to push laps, so however slowly it
// goes you're never warned for impeding in Q1's traffic at Monaco, and each run harvests from
// scratch. Seed 7 has a push-lap car catching you just past the line: whether it's within 30 m is luck
// of the timing, which a pit-exit change moves, so this one's a seed with traffic well clear.
{
  const race = newSession(getTrack("monaco"), "intermediate", seeded(1));
  const s = race.session!;
  const me = race.racers[0]!;
  const flat = { gas: true, brake: false, steer: 1, ot: false };
  let [runs, counted, saved, mine] = [0, false, true, true];
  for (let f = 0; f < 1200 / DT && s.state === "running"; f++) {
    if (inGarage(me) && s.left > 2 * s.lap && !s.red) {
      if (!s.team) toggleTeam(race);
      me.harvested = 12;
      goOut(race);
      if (!inGarage(me)) {
        runs++;
        assert.equal(me.harvested, 0, "a run harvests from scratch");
      }
    }
    const was = s.phase[0];
    // The team crawling, so push laps catch it.
    me.pace = teamDriving(race, me) ? 0.45 : s.pace[0]!;
    tickSession(race, teamDriving(race, me) ? flat : aiInput(me, race), DT);
    counted ||= handingBack(race) > 0;
    if (s.phase[0] === "out" && !me.pit) saved &&= me.charge === CAP;
    // Still picking up speed, so it gets to the line with about half a second left to count.
    if (was === "out" && s.phase[0] === "push") mine &&= race.hand < 600;
    if (s.phase[0] === "push" && me.p > 0.5) toggleTeam(race);
  }
  assert.ok(runs >= 2 && counted && mine, `handed back for the push lap (${runs} runs)`);
  assert.ok(saved, "no battery spent on the out-lap");
  assert.ok(!s.warned && s.drop === 0, "the team's laps never impede");
}
// Track limits in qualifying only delete the lap: no strikes, no flag, no penalty.
{
  const [q] = newQuali(monza, "pro", seeded(5));
  const me = q!.racers[0]!;
  for (let f = 0; f < 20 / DT; f++) tick(q!, aiInput(me, q!), DT);
  const m = me.p * monza.LENGTH;
  const [x, y] = monza.pointAt(m, monza.HALF[monza.atDist(m)]! + 4);
  Object.assign(me.car, { x, y });
  run(q!, 1);
  assert.ok(
    q!.msgs.some((m) => m.kind === "limits"),
    "off the track, the lap's deleted",
  );
  assert.ok(me.strikes === 0 && me.penalty === 0, "and that's all");
}
// A simulated full qualifying: the team runs your car's session as the computer's, through all
// three segments at Monaco, yielding to push laps like the computer, so never warned or dropped.
{
  const race = newSession(getTrack("monaco"), "intermediate", seeded(7), undefined, true);
  race.sim = true;
  const s = race.session!;
  for (let seg = 0; seg < 3; seg++) {
    for (let f = 0; f < 1200 / DT && s.state === "running"; f++)
      tickSession(race, simInput(race), DT);
    if (s.in.includes(0)) assert.ok(s.best[0]![seg]! > 0, `you set a Q${seg + 1} time`);
    if (seg < 2) nextSegment(race);
  }
  assert.ok(!s.warned && s.drop === 0, `no impeding (drop ${s.drop})`);
}
// With incidents on, every race still gets done, and close walls don't take the field: about four
// crash-outs a race at most, the street circuits included.
for (const { id, name } of TRACKS) {
  const seeds = [1, 2];
  let crashes = 0;
  for (const seed of seeds) {
    const race = newRace(getTrack(id), GRID, seeded(seed), "medium", "pro", LAPS, true);
    race.racers = race.racers.filter((r) => r.id !== 0);
    run(race, 1200, () => race.done);
    assert.ok(race.done, `${name}: a race with incidents gets done`);
    crashes += race.racers.filter((r) => r.out === "Crash").length;
  }
  const mean = crashes / seeds.length;
  console.log(`${name}: ${mean} crash-outs a race`);
  assert.ok(mean <= 4, `${name}: about four crash-outs a race at most (${mean})`);
}

// Your engineer: driven round by the computer, you hear the gaps every third lap (unless that
// lap's a personal best) as chatter, which the HUD drops if it's kept waiting, and the last lap
// as a call that always gets through.
{
  const race = newRace(monza, GRID, seeded(7), "medium", "pro", 10);
  const me = race.racers[0]!;
  const said: Msg[] = [];
  for (let f = 0; f < 1100 / DT && me.laps < 10; f++) {
    tick(race, aiInput(me, race), DT);
    said.push(...race.msgs.splice(0).filter((m) => m.kind === "radio"));
  }
  assert.ok(
    said.some((m) => /ahead \d+\.\d|behind \d+\.\d/.test(m.text) && m.chatter),
    "the engineer calls the gaps",
  );
  assert.ok(
    said.some((m) => /last lap|one more lap/i.test(m.text) && !m.chatter),
    "and the last lap",
  );
}

// The wing you pick for your stop goes on there: driven round and in by the computer.
{
  const race = newRace(monza, GRID, seeded(7), "medium", "pro", 10);
  const me = race.racers[0]!;
  const plan = teamPlan(10, monza, "medium");
  [me.stops, me.plan, me.nextWing] = [plan.at, plan.tyres, 5];
  const after: string[] = [];
  for (let f = 0; f < 1100 / DT && (me.stints.length < 2 || me.pitting); f++) {
    // The computer drives you in on the lap the team calls, as it would itself.
    const s = signed(me.p);
    if (me.stops.includes(me.laps + 1) && s > monza.PIT_IN - 200 && s < monza.PIT_IN)
      me.pitting = true;
    tick(race, aiInput(me, race), DT);
    for (const m of race.msgs.splice(0))
      if (m.kind === "radio" && me.stints.length > 1) after.push(m.text);
  }
  assert.equal(me.stints.length, 2, "you stop");
  assert.equal(me.wing, 5, "and the wing for the stop goes on there");
  // Out of the lane where it merges, the team doesn't take you for coming in again.
  assert.ok(!after.some((t) => t.endsWith("ready.")), `no second stop called: ${after}`);
}

// The racing line's braking point for Rettifilo, from the line at Monza: earlier the faster you
// come, red only once it's close, and gone once you're slow enough for it.
{
  const shade = new Uint8Array(monza.PATH.length);
  const apex = atDist(monza.CORNERS[0]!.at);
  const at = (v: number, m = 100) => [guide(monza, 1, v, m, "full", shade), shade[apex]] as const;
  const [fast, far] = at(100);
  const [slow] = at(85);
  assert.ok(fast! > 150 && fast! < 450, `braking from 360 km/h ${fast?.toFixed(0)} m ahead`);
  assert.ok(slow! > fast!, "later from slower");
  assert.equal(far, SOON, "the corner's yellow from far off");
  assert.equal(at(100, 100 + fast! - 20)[1], BRAKE, "and red at its braking point");
  assert.equal(at(15, 600)[1], GO, "and green once you're slow enough");
  guide(monza, 1, 100, 100, "corners", shade);
  assert.ok(shade.includes(0) && shade[apex], "on corners, only the corners show");
}

// The steering assist brings a car 3 m off the line on Monza's back straight back to it, gently,
// and leaves it alone when you steer.
{
  const race = newQuali(monza, "pro", seeded(3))[0]!;
  const me = race.racers[0]!;
  const m = 2750;
  const i = atDist(m);
  const [x, y] = pointAt(m, RACING[i]! + 3);
  Object.assign(me.car, { x, y, h: dirAt(m / LENGTH), v: 80 });
  [me.p, me.dist, me.launch] = [nearest(x, y).p, m, 0];
  const off = () => lateral(me.car.x, me.car.y, me.p) - RACING[atDist(me.p * LENGTH)]!;
  const you = { gas: true, brake: false, steer: 0 };
  assert.equal(assist(race, me, { ...you, steer: 1 }).steer, 1, "your steering wins");
  let most = 0;
  for (let t = 0; t < 4; t += DT) {
    const input = assist(race, me, you);
    most = Math.max(most, Math.abs(input.steer));
    tick(race, input, DT);
  }
  assert.ok(Math.abs(off()) < 0.5, `back on the line: ${off().toFixed(2)} m off`);
  assert.ok(most <= 0.3, "never more than a gentle pull");
}

// At the flag the tower goes by laps first: a lapped car taking the flag inside the winner's
// 5 s penalty, and one still on the lead lap's last lap, stay where they are.
{
  const race = newRace(monza, GRID, seeded(1), "medium", "pro", 10);
  const [win, lapped, last] = race.racers;
  Object.assign(win!, { laps: 10, finish: 1000, penalty: 5000 });
  Object.assign(lapped!, { laps: 9, finish: 2000, penalty: 0 });
  Object.assign(last!, { laps: 9, finish: null, dist: 9.5 * LENGTH });
  for (const r of race.racers.slice(3)) Object.assign(r, { laps: 8, dist: 8.5 * LENGTH });
  assert.deepEqual(
    order(race)
      .slice(0, 3)
      .map((r) => r.id),
    [win!.id, last!.id, lapped!.id],
    "the winner, the lead lap, then the lapped",
  );
  assert.equal(gap(race, win!), 0, "and the winner's gap is from the winner");
}

// Auto drive: E gives the team your car, at the computer's edge, and takes it back with a countdown.
{
  const race = newRace(monza, GRID, seeded(3), "medium", "pro", 10);
  const me = race.racers.find((r) => r.id === 0)!;
  const still = { gas: false, brake: false, steer: 0, ot: false };
  const plain = carGrip(race, me);
  toggleAuto(race);
  assert.ok(teamDriving(race, me), "E: the team has the car");
  assert.ok(carGrip(race, me) > plain, "with the level's edge");
  for (let t = 0; t < 180 && !me.best; t += DT) tick(race, still, DT);
  assert.ok(me.best > 0 && me.laps > 0, "and sets laps with you off the pedals");
  toggleAuto(race);
  assert.ok(handingBack(race) === 3 || race.hand === Infinity, "E again: the countdown starts");
  let f = 0;
  while (teamDriving(race, me) && f++ < 10 / DT) tick(race, still, DT);
  assert.ok(!teamDriving(race, me), "and the car's yours");
  // The lap you took it back on was the team's, the next is yours.
  let last: { team: boolean; lap: number | null } | null = null;
  const hold = (until: () => boolean) => {
    for (let n = 0; n < 240 / DT && !until(); n++) {
      const s = tick(race, aiInput(me, race), DT);
      if (s?.lap) last = s;
    }
  };
  hold(() => last !== null);
  assert.equal(last!.team, true, "a lap the team drove part of is its lap");
  last = null;
  hold(() => last !== null);
  assert.equal(last!.team, false, "the next is yours");
}
// Auto drive stops when the plan says, and only once for it.
{
  const race = newRace(monza, GRID, seeded(5), "medium", "pro", 12);
  const me = race.racers.find((r) => r.id === 0)!;
  const still = { gas: false, brake: false, steer: 0, ot: false };
  [me.stops, me.plan] = [[4], ["medium", "hard"]];
  toggleAuto(race);
  for (let f = 0; me.stints.length < 2 && f < 600 / DT; f++) tick(race, still, DT);
  assert.equal(me.stints.length, 2, "the team boxes");
  const lap = me.laps;
  for (let f = 0; me.laps < lap + 2 && f < 300 / DT; f++) tick(race, still, DT);
  assert.equal(me.stints.join().split(",").length, 2, `no second stop (${me.stints.join()})`);
}
// B calls a stop off, and it stays off, until the team calls one again.
{
  const race = newRace(monza, GRID, seeded(5), "medium", "pro", 12);
  const me = race.racers.find((r) => r.id === 0)!;
  const still = { gas: false, brake: false, steer: 0, ot: false };
  toggleAuto(race);
  for (let f = 0; me.laps < 1 && f < 300 / DT; f++) tick(race, still, DT);
  [me.stops, me.plan] = [[me.laps + 1], ["medium", "hard"]];
  const lap = me.laps;
  me.box = true;
  toggleBox(race);
  assert.ok(me.stay && !me.box, "called off");
  for (let f = 0; me.laps === lap && f < 300 / DT; f++) tick(race, still, DT);
  assert.ok(me.laps > lap && me.stints.join() === "medium", "so the car stays out past the stop");
  // Two compounds are still owed, so the team calls it again, and that call stands.
  for (let f = 0; me.stints.length < 2 && me.finish === null && f < 1500 / DT; f++)
    tick(race, still, DT);
  assert.ok(!me.stay && me.stints.length === 2, "a new call stands");
}
// Auto drive through a Safety Car: no hand-back as it ends.
{
  const race = newRace(monza, GRID, seeded(1), "medium", "intermediate", 12, true);
  const me = race.racers.find((r) => r.id === 0)!;
  const { HALF, dirAt, nearest, pointAt } = race.track;
  const still = { gas: false, brake: false, steer: 0, ot: false };
  for (const r of race.racers) r.failAt = Infinity;
  toggleAuto(race);
  for (let t = 0; t < 90; t += DT) tick(race, still, DT);
  const x = race.racers.find((r) => r.id === 14)!;
  const [px, py] = pointAt(-150, HALF[0]! - 1);
  Object.assign(x.car, { x: px, y: py, h: dirAt(nearest(px, py).p) + Math.PI / 2, v: 60 });
  x.launch = Infinity;
  for (let t = 0; t < 1 && x.out === null; t += DT) tick(race, still, DT);
  assert.equal(race.neutral?.kind, "sc", "a crash brings the Safety Car");
  let counted = false;
  let f = 0;
  while (race.neutral && f++ < 900 / DT) {
    tick(race, still, DT);
    counted ||= handingBack(race) > 0;
  }
  assert.ok(!race.neutral, "and it ends");
  assert.ok(!counted && teamDriving(race, me), "with the team still driving and no countdown");
}
// Auto drive picks up a car in a bad way: spun round, off the track, stopped.
for (const [name, h, side] of [
  ["backwards", Math.PI, 0],
  ["sideways on the grass", Math.PI / 2, 1],
] as const) {
  const race = newRace(monza, GRID, seeded(2), "medium", "intermediate", 5);
  const me = race.racers.find((r) => r.id === 0)!;
  const { HALF, atDist, dirAt, nearest, pointAt } = race.track;
  const still = { gas: false, brake: false, steer: 0, ot: false };
  for (let t = 0; t < 40; t += DT) tick(race, aiInput(me, race), DT);
  const m = me.p * race.track.LENGTH;
  const [x, y] = pointAt(m, side * (HALF[atDist(m)]! + 4));
  Object.assign(me.car, { x, y, h: dirAt(nearest(x, y).p) + h, v: 0 });
  toggleAuto(race);
  const dist = me.dist;
  for (let t = 0; t < 60; t += DT) tick(race, still, DT);
  assert.ok(me.dist > dist + 1000, `recovered from ${name}: ${(me.dist - dist).toFixed(0)} m on`);
}

// Your own plan: checked for what a race allows, then kept to the letter, the team driving or not.
{
  const laps = 10;
  const ev = (tyres: Tyre[], at: number[]) => evalPlan(laps, monza, null, { tyres, at });
  const why = (tyres: Tyre[], at: number[]) => {
    const r = ev(tyres, at);
    return "why" in r ? r.why : "ok";
  };
  assert.equal(why(["medium", "medium"], [5]), "Run two different compounds");
  assert.equal(why(["soft", "hard"], [1]), "A stint's two laps at least");
  assert.equal(
    why(["soft", "hard", "soft", "hard", "soft"], [2, 4, 6, 8]),
    "Three stops at the most",
  );
  assert.equal(why(["medium", "hard"], [4]), "ok");
  const race = newRace(monza, GRID, seeded(5), "medium", "pro", laps);
  race.auto = true;
  const me = race.racers[0]!;
  assert.equal(editSlot(race, 0, { tyres: ["medium", "hard"], at: [3] }), null);
  assert.ok(
    editSlot(race, 0, { tyres: ["medium", "medium"], at: [3] }),
    "an illegal plan's refused",
  );
  choosePlan(race, 0);
  assert.ok(me.custom && me.slot === 0, "your plan's the one in force");
  let stoppedAt = -1;
  for (let f = 0; f < 600 / DT && me.finish === null; f++) {
    tick(race, still, DT);
    if (stoppedAt < 0 && me.pit) stoppedAt = me.laps;
    if (me.stints.length === 1) assert.deepEqual(me.stops, [3], "the wall doesn't move your stop");
  }
  assert.equal(stoppedAt, 2, `it stops where you said (counter ${stoppedAt})`);
  assert.deepEqual(me.stints, ["medium", "hard"], "on the set you chose");
  assert.equal(me.stops.length, 0, "and no other stop is added");
}

// No two options run the same tyres, and your own plan stays in the slot you saved it in. A slot
// is left empty when there are no other tyres to offer.
{
  const unique = (plans: { tyres: Tyre[] }[], where: string) => {
    // (flatMap skips an empty slot.)
    const keys = plans.flatMap((p) => [p.tyres.join()]);
    assert.equal(new Set(keys).size, keys.length, `${where}: ${keys.join(" | ")}`);
  };
  for (const laps of [10, 30, 3]) {
    const last = gridPlans(laps, monza, "soft").at(-1)!;
    const c = { tyres: last.tyres, at: last.at };
    for (const slots of [
      [c, null, null],
      [null, c, null],
      [null, null, c],
      [c, c, c],
    ]) {
      const k = slots.indexOf(c);
      const where = `${laps} laps, slots ${slots.map((s) => (s ? 1 : 0)).join("")}`;
      const grid = gridPlans(laps, monza, "soft", null, slots);
      unique(grid, `grid, ${where}`);
      assert.ok(grid[k]?.custom, `grid, ${where}: yours is where you saved it`);
      const race = newRace(monza, GRID, seeded(5), "medium", "pro", laps);
      const me = race.racers[0]!;
      [me.tyre, me.stints, me.slots] = ["soft", ["soft"], slots.slice()];
      const wall = planOptions(race);
      unique(wall, `pit wall, ${where}`);
      assert.ok(wall[k]?.custom, `pit wall, ${where}: yours is where you saved it`);
      wall.forEach((p, i) => {
        choosePlan(race, i);
        assert.deepEqual([me.plan, me.stops], [p.tyres, p.at], `${where}: ${i} runs ${i}`);
        assert.ok(planLoss(race, p) >= 0, `${where}: no plan beats the best`);
      });
    }
  }
  // Too short for a stop, there's one shape: saved in C, A and B are left empty.
  const c = { tyres: ["soft" as const], at: [] };
  assert.deepEqual(Object.keys(gridPlans(3, monza, "soft", null, [null, null, c])), ["2"]);
  // Your tyres may match the engineer's, not another of your own plans.
  const race = newRace(monza, GRID, seeded(5), "medium", "pro", 10);
  const me = race.racers[0]!;
  const eng = planOptions(race)[1]!;
  choosePlan(race, 1);
  assert.equal(editSlot(race, 0, { tyres: eng.tyres, at: eng.at }), null);
  unique(me.options, "matching the engineer's");
  assert.deepEqual(
    [me.slot, me.plan],
    [0, eng.tyres],
    "you saved the plan you're on: you're on it",
  );
  assert.equal(
    editSlot(race, 2, { tyres: eng.tyres, at: eng.at }),
    "Plan A already runs those tyres",
  );
  const moved = { tyres: eng.tyres, at: eng.at.map((n) => n + 1) };
  assert.equal(editSlot(race, 0, moved), null, "its own slot takes new stop laps");
  assert.deepEqual(me.stops, moved.at);
}

// Overtaking's helpers: a car put `off` m from the pro line `m` m round Monza at `v`.
const onLine = (r: Race["racers"][number], m: number, off: number, v: number) => {
  const [x, y] = pointAt(m, LEVELS.pro.line * RACING[atDist(m)]! + off);
  Object.assign(r.car, { x, y, h: dirAt(m / LENGTH), v });
  [r.p, r.dist, r.launch] = [nearest(x, y).p, m, 0];
};
const ascari = monza.CORNERS.find((c) => c.name === "Ascari")!.turnIn;
const parabolica = monza.CORNERS.find((c) => c.name === "Parabolica")!.turnIn;

// One covering move a lap: having made it, no other straight gets one until the next lap.
{
  const race = incident([4, 10]);
  const [threat, ahead] = race.racers as [Race["racers"][number], Race["racers"][number]];
  const seat = driver(race, ahead.id);
  const was = seat.aggression;
  seat.aggression = 100;
  const at = (turn: number, lap: number) => {
    onLine(ahead, turn - 400, 0, 70);
    onLine(threat, turn - 410, 3, 70);
    ahead.laps = threat.laps = lap;
    ahead.dist = lap * LENGTH + turn - 400;
    threat.dist = ahead.dist - 10;
    aiInput(ahead, race);
    return ahead.defend;
  };
  assert.ok(at(ascari, 2) > 1, "covered on one straight");
  assert.equal(at(parabolica, 2), 0, "not on another the same lap");
  assert.ok(at(ascari, 3) > 1, "and again the next lap");
  seat.aggression = was;
}
// Boost is for attacking: none for a rival only behind.
{
  const race = incident([4, 10]);
  const [r, o] = race.racers as [Race["racers"][number], Race["racers"][number]];
  const boost = (d: number) => {
    onLine(r, ascari - 400, 0, 70);
    onLine(o, ascari - 400 + d, 0, 70);
    r.charge = CAP;
    return aiInput(r, race).boost;
  };
  assert.equal(boost(-20), false, "not for a car behind");
  assert.equal(boost(20), true, "for one ahead");
}
// A computer car follows the car ahead when it moves over, for the tow, but not into a braking zone.
{
  const race = incident([4, 10]);
  const [r, o] = race.racers as [Race["racers"][number], Race["racers"][number]];
  const steer = (from: number, off: number) => {
    onLine(r, ascari - from, 0, 70);
    onLine(o, ascari - from + 25, off, 70);
    return aiInput(r, race).steer;
  };
  assert.ok(steer(500, 3) > 0.05 && steer(500, -3) < -0.05, "with it either way");
  assert.equal(steer(120, 3), steer(120, -3), "on the line for the corner");
}
// Closing on a braking car it's towing in after, not yet in its lane, it brakes in time.
{
  const race = incident([4, 10]);
  const [r, o] = race.racers as [Race["racers"][number], Race["racers"][number]];
  const brakes = (v: number) => {
    onLine(r, ascari - 500, 0, 70);
    onLine(o, ascari - 500 + 14, 3.2, v);
    return aiInput(r, race).brake;
  };
  assert.equal(brakes(70), false, "no brake at the same speed");
  assert.equal(brakes(62), true, "on the brakes before it's across");
}
// The steering assist against a car whose place each frame is `at(t)`: how far across it you are
// (centre to centre) whenever the two overlap along the track, and at `look` m.
const assisted = (
  from: number,
  v: number,
  secs: number,
  at: (t: number, m: number) => { m: number; off: number; v: number },
  look = 0,
) => {
  const race = incident([0, 10]);
  const me = race.racers.find((r) => r.id === 0)!;
  const o = race.racers.find((r) => r.id === 10)!;
  onLine(me, from, 0, v);
  o.launch = Infinity;
  let [closest, atLook, before] = [Infinity, 0, 0];
  for (let t = 0; t < secs; t += DT) {
    const m = me.p * LENGTH;
    const lead = at(t, m);
    onLine(o, lead.m, lead.off, lead.v);
    o.launch = Infinity;
    me.car.v = v;
    tick(race, assist(race, me, { gas: false, brake: false, steer: 0 }), DT);
    const across = Math.abs(lateral(me.car.x, me.car.y, me.p) - lateral(o.car.x, o.car.y, o.p));
    if (Math.abs(lead.m - me.p * LENGTH) < 2 * CAR_HALF_LENGTH) closest = Math.min(closest, across);
    if (m < look) atLook = across;
    if (m < ascari - 160) before = across;
  }
  return { closest, atLook, before };
};
// It sits in the tow as the car ahead moves over, until 150 m before the corner, then moves out.
{
  const towed = (t: number, m: number) => ({ m: m + 20, off: Math.min(2.5, t), v: 70 });
  const { before, atLook } = assisted(ascari - 500, 70, 6, towed, ascari - 40);
  assert.ok(before < 1, `in the tow until then (${before.toFixed(1)} m across)`);
  assert.ok(atLook >= 2 * CAR_HALF_WIDTH, `and clear for the corner (${atLook.toFixed(1)} m)`);
}
// And never hits a slower car, or a braking one, there was room to go round.
for (const [name, lead] of [
  ["slower", (t: number) => ({ m: ascari - 640 + 45 * t, off: 0, v: 45 })],
  [
    "braking",
    (t: number) => {
      const s = Math.min(t, 1.5);
      return { m: ascari - 660 + 70 * s - 10 * s * s + 40 * (t - s), off: 0, v: 70 - 20 * s };
    },
  ],
] as const) {
  const { closest } = assisted(ascari - 700, 70, 5, lead);
  assert.ok(closest < Infinity, `past the ${name} car`);
  assert.ok(closest >= 2 * CAR_HALF_WIDTH, `round the ${name} car (${closest.toFixed(1)} m)`);
}
// The assist doesn't move across into a car coming up fast from behind.
{
  const race = incident([0, 4, 10]);
  const [me, lead, fast] = [0, 4, 10].map((id) => race.racers.find((r) => r.id === id)!) as [
    Race["racers"][number],
    Race["racers"][number],
    Race["racers"][number],
  ];
  const steer = (v: number) => {
    onLine(me, ascari - 500, 0, 60);
    onLine(lead, ascari - 475, 3, 60);
    onLine(fast, ascari - 525, 3, v);
    return assist(race, me, { gas: true, brake: false, steer: 0 }).steer;
  };
  assert.ok(Math.abs(steer(60)) > 0.05, "into the tow with nobody coming");
  assert.ok(Math.abs(steer(100)) < 0.02, "held for a car closing at 40 m/s");
}
// Steering in a braking zone keeps the assist off until the next straight.
{
  const race = incident([0, 10]);
  const me = race.racers.find((r) => r.id === 0)!;
  race.racers = [me];
  const you = { gas: true, brake: false, steer: 0 };
  const steer = (m: number, mine = 0) => {
    onLine(me, m, 3, 70);
    return assist(race, me, { ...you, steer: mine }).steer;
  };
  assert.equal(steer(ascari - 100, 1), 1, "your steering wins");
  assert.ok(me.assistOff, "and it's off");
  assert.equal(steer(ascari - 30), 0, "still off at turn-in");
  assert.equal(steer(ascari + 60), 0, "and through the corner");
  assert.notEqual(steer(2750), 0, "back on the next straight");
}

// A spun computer car, sideways or backwards on a straight with traffic coming, waits for it to go
// by, turns itself round and rejoins without being hit.
for (const turn of [Math.PI / 2, -Math.PI / 2, Math.PI]) {
  const race = incident([4, 10, 11, 12]);
  const rs = race.racers;
  for (const [i, r] of rs.entries()) {
    const m = i ? 500 - 40 * i : 600;
    const [x, y] = pointAt(m, 0);
    const h = dirAt(m / LENGTH) + (i ? 0 : turn);
    Object.assign(r.car, { x, y, h, v: i ? 60 : 0 });
    [r.p, r.dist, r.launch] = [nearest(x, y).p, m, 0];
  }
  const a = rs[0]!;
  const facing = () => Math.cos(a.car.h - dirAt(a.p));
  let secs = 0;
  let out = false;
  for (; secs < 40 && !(facing() > 0.9 && a.car.v > 20); secs += DT) {
    // It doesn't pull out in front of anyone still coming at speed.
    const coming = rs.slice(1).some((o) => o.dist < a.dist && o.car.v > 10);
    run(race, DT);
    out ||= Math.abs(a.car.v) >= 1 && (assert.ok(!coming, `waits (${secs.toFixed(1)} s)`), true);
    assert.equal(a.touchT, -Infinity, `nobody hits it (${secs.toFixed(1)} s)`);
  }
  assert.ok(out && secs < 25, `and rejoins (${secs.toFixed(1)} s from ${turn.toFixed(1)})`);
}

// One still bouncing backwards fast stops, then gets going forwards.
{
  const race = incident([4]);
  const a = race.racers[0]!;
  const [x, y] = pointAt(600, 0);
  Object.assign(a.car, { x, y, h: dirAt(600 / LENGTH) + Math.PI, v: -15 });
  [a.p, a.dist, a.launch] = [nearest(x, y).p, 600, 0];
  run(race, 8);
  assert.ok(a.car.v > 0, `stops and gets going forwards (${a.car.v.toFixed(1)})`);
}

console.log("race: ok");
