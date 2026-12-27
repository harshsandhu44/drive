// Self-check for the career world: grids, seasons, retirements, promotions, contracts and offers.
// Run: node src/world.check.ts
import assert from "node:assert/strict";
import { GRID, LEVELS, driver, newRace, setCars, setRoster, tick } from "./race.ts";
import { getTrack } from "./tracks.ts";
import {
  SERIES,
  create,
  lineupOf,
  summary,
  finish,
  next,
  offers,
  playerOf,
  type World,
} from "./world.ts";

const live = (w: World) => w.pilots.filter((p) => p.retired === undefined);
// Every team has its two drivers, in every series, and nobody's older than the series allows.
const grid = (w: World, at: string) => {
  for (const s of SERIES)
    LEVELS[s].teams.forEach((_, t) => {
      const n = live(w).filter((p) => p.series === s && p.team === t).length;
      assert.equal(n, 2, `${at}: ${s} team ${t} has ${n} drivers`);
    });
};

{
  const w = create(1, "amateur", 3);
  grid(w, "start");
  const me = playerOf(w)!;
  assert.deepEqual([me.series, me.team], ["amateur", 3], "you take the seat you picked");
  assert.equal(live(w).length, 66, "three grids of twenty-two");
  assert.equal(create(1, "pro", 0).pilots.filter((p) => p.series === "pro").length, 22);
}

// Twenty seasons with the best offer taken each year.
{
  let w = create(7, "amateur", 5);
  const stats = { retired: 0, moved: 0, up: 0, down: 0, years: 0, f1Champs: new Set<number>() };
  for (let y = 0; y < 20; y++) {
    const before = new Map(live(w).map((p) => [p.id, [p.series, p.team] as const]));
    const { world } = finish(w);
    const o = offers(world);
    for (const x of o) assert.ok(x.years >= 1 && x.years <= 3, "contracts run one to three years");
    const me = playerOf(world)!;
    w = next(world, o[0] ?? (me.until > world.year ? undefined : "retire"));
    stats.years++;
    for (const p of w.pilots) {
      const was = before.get(p.id);
      if (!was || p.retired !== undefined) continue;
      if (was[0] !== p.series)
        stats[SERIES.indexOf(p.series) > SERIES.indexOf(was[0]) ? "up" : "down"]++;
      else if (was[1] !== p.team) stats.moved++;
    }
    stats.retired += w.pilots.filter((p) => p.retired === w.year - 1).length;
    if (playerOf(w)!.retired !== undefined) break;
    grid(w, `year ${w.year}`);
    for (const p of live(w)) {
      assert.ok(p.pace >= 30 && p.pace <= 99, `rating stays on the scale (${p.pace})`);
      assert.ok(p.until >= w.year, "everyone's under contract");
    }
  }
  for (const h of w.history.filter((h) => h.series === "pro")) stats.f1Champs.add(h.champion);
  assert.equal(w.log.length, stats.years, "a season logged each year");
  const sm = summary(w);
  assert.equal(sm.seasons, w.log.length);
  assert.ok(sm.best >= 1 && sm.best <= 22, "your best finish is a place on the grid");
  console.log(
    `World: ${stats.years} years, ${stats.retired} retired, ${stats.up} up, ${stats.down} down, ${stats.moved} changed team, ${stats.f1Champs.size} F1 champions`,
  );
  assert.ok(stats.retired > 20, "drivers retire");
  assert.ok(stats.up > 5, "drivers move up a series");
  assert.ok(stats.moved > 10, "drivers change team");
  assert.ok(stats.f1Champs.size >= 2, "more than one driver wins the title");
}

// The F1 grid turns over as the real one does: about three new faces a year, and a driver lasts
// about six seasons in it; about nine or ten drivers share the titles over twenty-five years, as in 2000 to 2025.
{
  let faces = 0;
  let years = 0;
  let ages = 0;
  let drivers = 0;
  const stay: Record<number, number> = {};
  const champs = new Set<number>();
  for (const seed of [1, 2, 3, 4]) {
    let w = create(seed, "pro", 4);
    let was = new Set(w.pilots.filter((p) => p.series === "pro").map((p) => p.id));
    for (let y = 0; y < 25; y++) {
      const { world } = finish(w);
      const mine = playerOf(world)!;
      w = next(world, offers(world)[0] ?? (mine.until > world.year ? undefined : "retire"));
      const now = new Set(
        live(w)
          .filter((p) => p.series === "pro")
          .map((p) => p.id),
      );
      if (y > 4)
        for (const p of live(w).filter((p) => p.series === "pro" && !p.player))
          [ages, drivers] = [ages + p.age, drivers + 1];
      if (y > 2) [faces, years] = [faces + [...now].filter((id) => !was.has(id)).length, years + 1];
      for (const id of now) stay[seed * 1000 + id] = (stay[seed * 1000 + id] ?? 0) + 1;
      was = now;
    }
    for (const h of w.history.filter((h) => h.series === "pro"))
      champs.add(seed * 1000 + h.champion);
  }
  const lasts = Object.values(stay).reduce((a, b) => a + b, 0) / Object.keys(stay).length;
  console.log(
    `F1: ${(faces / years).toFixed(1)} new faces a year, ${lasts.toFixed(1)} seasons each, ${champs.size / 4} champions in 25 years`,
  );
  assert.ok(
    ages / drivers > 26.5 && ages / drivers < 30,
    `the F1 grid averages about 28 (${(ages / drivers).toFixed(1)})`,
  );
  assert.ok(faces / years > 2 && faces / years < 5, "about three new F1 drivers a year");
  assert.ok(lasts > 4 && lasts < 9, "a driver lasts about six seasons in F1");
  assert.ok(champs.size / 4 >= 6 && champs.size / 4 <= 16, "titles go round a handful of drivers");
}

// Doing well gets offers from a series up; doing badly gets none from there.
{
  const base = create(3, "amateur", 2);
  const me = playerOf(base)!;
  me.until = base.year;
  const rank = (r: number) => {
    const { world } = finish(base);
    const p = playerOf(world)!;
    p.last = { series: "amateur", rank: r, of: 22 };
    p.pace = 99;
    return offers(world);
  };
  const best = rank(1);
  const worst = rank(22);
  assert.ok(
    best.some((o) => o.series === "intermediate"),
    "a champion's offered a seat in F2",
  );
  assert.ok(best.length >= worst.length, "and no fewer than a back-marker");
}

// Drivers level on points rank by the order they're given.
{
  const { world, tables } = finish(create(6, "amateur", 1), {
    series: "amateur",
    points: {},
    order: [],
  });
  void world;
  assert.equal(tables.amateur.length, 22);
  const ids = tables.amateur.map((r) => r.id).reverse();
  const w2 = finish(create(6, "amateur", 1), { series: "amateur", points: {}, order: ids }).world;
  assert.equal(w2.pilots.find((p) => p.id === ids[0])!.last!.rank, 1, "the order breaks a tie");
}
// A year repeats from the same seed; your retirement ends it.
{
  const a = next(
    finish(create(5, "pro", 1), { series: "pro", points: {}, wins: 3, podiums: 5 }).world,
    "retire",
  );
  const b = next(
    finish(create(5, "pro", 1), { series: "pro", points: {}, wins: 3, podiums: 5 }).world,
    "retire",
  );
  assert.deepEqual(a, b, "a year repeats");
  assert.notEqual(playerOf(a)!.retired, undefined, "retiring ends your career");
  assert.deepEqual(
    [summary(a).wins, summary(a).podiums, summary(a).seasons],
    [3, 5, 1],
    "and keeps its record",
  );
  assert.deepEqual(offers(a), [], "with no offers once you've retired");
}
// The lineup for the race engine: you in car 0, your team's other driver beside you, every pilot
// once, and your team's number last.
{
  for (const [series, team] of [
    ["pro", 4],
    ["amateur", 0],
    ["intermediate", 10],
  ] as const) {
    const w = create(2, series, team);
    const { seats, drivers, ids } = lineupOf(w);
    assert.equal(drivers.length, 22);
    assert.equal(seats.length, 23, "a seat for each car, then your team");
    assert.equal(seats[22], team);
    assert.equal(seats[0], 0, "you're car 0");
    assert.equal(ids[0], playerOf(w)!.id);
    assert.equal(new Set(seats.slice(0, 22)).size, 22, "every driver once");
    assert.equal(new Set(ids).size, 22);
    const mate = w.pilots.find((p) => p.id === ids[1])!;
    assert.deepEqual([mate.series, mate.team], [series, team], "beside you is your teammate");
  }
}
// A race on a world's lineup: the world's drivers and cars, and the field drives round.
{
  const w = create(4, "pro", 3);
  const { series, drivers, seats } = lineupOf(w);
  setRoster(series, drivers);
  const strong = w.cars.pro.map((_, t) => (t === 7 ? 1 : 0.2));
  setCars(series, strong);
  const race = newRace(
    getTrack("monza"),
    GRID,
    Math.random,
    "medium",
    series,
    5,
    false,
    undefined,
    seats,
  );
  assert.equal(driver(race, 1).name, drivers[seats[1]!]!.name, "the world's driver is in the car");
  assert.ok(race.cars[7]! > race.cars[2]!, "and the world's car under him");
  for (let f = 0; f < 60 * 30; f++) tick(race, { gas: false, brake: false, steer: 0 }, 1 / 30);
  assert.ok(
    race.racers.filter((r) => r.id > 1).every((r) => r.dist > 100 && Number.isFinite(r.car.x)),
    "the field races",
  );
  setRoster(series, null);
  setCars(series, null);
  assert.equal(
    driver(race, 2).code,
    LEVELS.pro.drivers[seats[2]!]!.code,
    "and the listed drivers are back",
  );
}
console.log("world: ok");

// Most drivers stay with their team when their contract ends: of those up for renewal, about four
// in five stay, so a teammate is usually still beside you next year.
{
  let up = 0;
  let stayed = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const w0 = finish(create(seed, "intermediate", (seed % 8) + 1)).world;
    const w = next(w0, offers(w0)[0] ?? "retire");
    for (const p of w0.pilots.filter(
      (p) => !p.player && p.retired === undefined && p.until <= w0.year,
    )) {
      const q = w.pilots.find((x) => x.id === p.id)!;
      if (q.retired !== undefined || q.series !== p.series) continue;
      up++;
      if (q.team === p.team) stayed++;
    }
  }
  console.log(`Renewals: ${stayed} of ${up} stayed with their team`);
  assert.ok(stayed / up > 0.7, "most drivers re-sign with their team");
}

// Joining another team leaves it with two drivers, you and one of its own, in every series and
// whichever team: its expiring drivers don't all re-sign beside you.
{
  for (const series of SERIES)
    for (let seed = 1; seed <= 4; seed++)
      for (const team of [1, 3, 6]) {
        const w0 = finish(create(seed, series, 0)).world;
        playerOf(w0)!.until = w0.year;
        for (const p of live(w0)) if (p.series === series && p.team === team) p.until = w0.year;
        const w = next(w0, { series, team, years: 2, kind: "new" });
        grid(w, `${series} seed ${seed} joined team ${team}`);
        assert.equal(playerOf(w)!.team, team, "you're on the team you signed for");
      }
}
