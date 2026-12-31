// Self-check for the career world: grids, seasons, retirements, promotions, contracts and offers.
// Run: node src/world.check.ts
import assert from "node:assert/strict";
import {
  GRID,
  LEVELS,
  carsIn,
  driver,
  newRace,
  setCars,
  setRoster,
  standings,
  tick,
} from "./race.ts";
import { getTrack } from "./tracks.ts";
import {
  SERIES,
  create,
  lineupOf,
  summary,
  finish,
  next,
  offers,
  carYear,
  playerOf,
  rulesIn,
  RETIRE_AT,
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
  assert.equal(live(w).length, 68, "three grids, F1's with two more");
  assert.equal(create(1, "pro", 0).pilots.filter((p) => p.series === "pro").length, 24);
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
      assert.ok(p.team < 0 || p.until >= w.year, "everyone seated is under contract");
    }
  }
  for (const h of w.history.filter((h) => h.series === "pro")) stats.f1Champs.add(h.champion);
  assert.equal(w.log.length, stats.years, "a season logged each year");
  const sm = summary(w);
  assert.equal(sm.seasons, w.log.length);
  assert.ok(sm.best >= 1 && sm.best <= 24, "your best finish is a place on the grid");
  console.log(
    `World: ${stats.years} years, ${stats.retired} retired, ${stats.up} up, ${stats.down} down, ${stats.moved} changed team, ${stats.f1Champs.size} F1 champions`,
  );
  assert.ok(stats.retired > 20, "drivers retire");
  assert.ok(stats.up > 5, "drivers move up a series");
  assert.ok(stats.moved > 10, "drivers change team");
  assert.ok(stats.f1Champs.size >= 2, "more than one driver wins the title");
}

// The F1 grid turns over slowly, as teams keep their drivers: a new face or two a year, and a driver
// lasts about eleven seasons in it; a handful of drivers share the titles over twenty-five years.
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
    ages / drivers > 27 && ages / drivers < 33,
    `the F1 grid averages about 31 (${(ages / drivers).toFixed(1)})`,
  );
  assert.ok(faces / years > 0.8 && faces / years < 4, "a new F1 driver or two a year");
  assert.ok(lasts > 7 && lasts < 14, "a driver lasts about eleven seasons in F1");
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
// A world saved before Cadillac (and, before 1.20, without development), its F1 season under way:
// it finishes with 22 cars, and next year starts with 24 and one Câmara.
for (const dev of [true, false]) {
  const w = create(8, "pro", 2);
  const gone = w.pilots.filter((p) => p.series === "pro" && p.team === 11);
  w.pilots = w.pilots.filter((p) => !gone.includes(p));
  w.cars.pro.length = 11;
  if (dev) w.dev = [...w.cars.pro];
  const twin = w.pilots.find((p) => p.code === "VAR")!;
  [twin.code, twin.name] = ["CAM", "Rafael Câmara"];
  const { seats, ids } = lineupOf(w);
  assert.equal(seats.length, 23);
  assert.equal(carsIn(seats), 22);
  const order = [...Array(22).keys()];
  const { drivers } = standings([{ order, none: [] }], false, carsIn(seats));
  assert.equal(drivers.length, 22);
  const points = Object.fromEntries(drivers.map((r) => [ids[r.k]!, r.points]));
  const { world } = finish(w, { series: "pro", points });
  const after = next(world, offers(world)[0]);
  assert.equal(after.cars.pro.length, 12);
  assert.equal(after.dev!.length, 12);
  grid(after, "after Cadillac joins");
  assert.equal(carsIn(lineupOf(after).seats), 24);
  const camaras = live(after).filter((p) => p.name === "Rafael Câmara");
  assert.equal(camaras.length, 1, "one Câmara");
  grid(next(finish(after).world), "the year after");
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
    const n = series === "pro" ? 24 : 22;
    assert.equal(drivers.length, n);
    assert.equal(seats.length, n + 1, "a seat for each car, then your team");
    assert.equal(seats[n], team);
    assert.equal(seats[0], 0, "you're car 0");
    assert.equal(ids[0], playerOf(w)!.id);
    assert.equal(new Set(seats.slice(0, n)).size, n, "every driver once");
    assert.equal(new Set(ids).size, n);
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

// Over long careers: no F1 driver under 40 retires, teams drop few, the four leading teams keep the
// best cars most of the time, and new rules every four years shuffle them more.
{
  let dropped = 0;
  let seats = 0;
  let leaders = 0;
  let places = 0;
  const shuffle = { rules: [0, 0], quiet: [0, 0] };
  for (let seed = 1; seed <= 8; seed++) {
    let w = create(seed, "pro", 6);
    for (let y = 0; y < 24; y++) {
      const { world } = finish(w);
      const cars = world.cars.pro;
      const moved = cars.reduce((n, c, t) => n + Math.abs(c - w.cars.pro[t]!), 0);
      const kind = shuffle[rulesIn(w.year + 1) === 0 ? "rules" : "quiet"];
      [kind[0], kind[1]] = [kind[0]! + moved, kind[1]! + 1];
      const best = cars.map((_, t) => t).sort((a, b) => cars[b]! - cars[a]!);
      for (const t of best.slice(0, 4))
        [leaders, places] = [leaders + +(t >= 1 && t <= 4), places + 1];
      const mine = playerOf(world)!;
      const n = next(world, offers(world)[0] ?? (mine.until > world.year ? undefined : "retire"));
      for (const p of world.pilots.filter(
        (p) => p.series === "pro" && p.team >= 0 && p.retired === undefined && !p.player,
      )) {
        seats++;
        const q = n.pilots.find((x) => x.id === p.id)!;
        // Out of contract and not kept (those who walked count too).
        if (p.until <= world.year && (q.team !== p.team || q.series !== "pro")) dropped++;
      }
      for (const p of n.pilots)
        if (p.series === "pro" && p.retired !== undefined && !p.player)
          assert.ok(p.age >= RETIRE_AT, `${p.name} retired at ${p.age}`);
      w = n;
      if (playerOf(w)!.retired !== undefined) break;
      grid(w, `seed ${seed} year ${w.year}`);
    }
  }
  const per = (k: number[]) => k[0]! / k[1]!;
  console.log(
    `F1: ${((100 * dropped) / seats).toFixed(1)}% dropped a year, top four hold ${((100 * leaders) / places).toFixed(1)}% of the best cars, cars move ${per(shuffle.rules).toFixed(2)} at new rules, ${per(shuffle.quiet).toFixed(2)} otherwise`,
  );
  assert.ok(dropped / seats < 0.1, "teams drop few drivers");
  assert.ok(leaders / places >= 0.85, "the leading four stay on top");
  assert.ok(leaders < places, "a lower team breaks in now and then");
  assert.ok(per(shuffle.rules) > 1.5 * per(shuffle.quiet), "new rules shuffle the cars");
  assert.deepEqual([2026, 2029, 2030, 2034].map(rulesIn), [0, 1, 0, 0]);
}

// BMW starts fifth; winning year after year brings its car to the leaders', finishing last doesn't.
{
  const rankOf = (w: World) => 1 + w.cars.pro.filter((c) => c > w.cars.pro[0]!).length;
  assert.equal(rankOf(create(1, "pro", 0)), 5, "BMW's car starts fifth");
  const run = (seed: number, win: boolean) => {
    let w = create(seed, "pro", 0);
    const ranks: number[] = [];
    for (let y = 0; y < 10; y++) {
      const me = playerOf(w)!;
      me.until = w.year + 2;
      w = next(finish(w, { series: "pro", points: { [me.id]: win ? 500 : -1 } }).world);
      ranks.push(rankOf(w));
    }
    return ranks;
  };
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const late = (win: boolean) =>
    seeds.flatMap((s) => run(s, win).slice(4)).filter((r) => r <= 4).length / (seeds.length * 6);
  const [won, lost] = [late(true), late(false)];
  console.log(
    `BMW in the top four, seasons 6 to 11: ${(100 * won).toFixed(0)}% winning, ${(100 * lost).toFixed(0)}% last`,
  );
  assert.ok(won > 0.75, "winning develops the car");
  assert.ok(lost < 0.1, "finishing last doesn't");
}

// A world saved before development and free agents carries on, its cars changing gradually.
{
  const old = create(9, "pro", 2);
  old.cars.pro = old.cars.pro.map((_, t) => t / old.cars.pro.length);
  delete old.dev;
  const saved = JSON.parse(JSON.stringify(old)) as World;
  const w = next(finish(saved).world);
  grid(w, "old save");
  assert.equal(w.year, saved.year + 1);
  assert.equal(w.log.length, 1);
  assert.equal(w.dev!.length, LEVELS.pro.teams.length);
  w.cars.pro.forEach((c, t) => assert.ok(Math.abs(c - saved.cars.pro[t]!) < 0.15, "no jump"));
}

// Winning your way up from F3, taking the best offer each year: no offer is listed twice, every
// team in every series ends the market with two drivers, and a dropped F1 driver can come back.
{
  let back = 0;
  // These seeds left an F2 team a driver short.
  const seeds = [101, 119, 166, 247, ...Array.from({ length: 30 }, (_, k) => 280 + k)];
  for (const seed of seeds) {
    let w = create(seed, "amateur", seed % 11);
    const dropped = new Set<number>();
    for (let y = 0; y < 12; y++) {
      const { world } = finish(w);
      assert.equal(carYear(w), w.year, "during a season the cars are this year's");
      assert.equal(carYear(world), w.year + 1, "after it they're next year's");
      const me = playerOf(world)!;
      me.pace = 99;
      me.last!.rank = 1;
      const o = offers(world);
      assert.equal(new Set(o.map((x) => `${x.series} ${x.team}`)).size, o.length, "offered once");
      w = next(world, o[0] ?? (me.until > world.year ? undefined : "retire"));
      if (playerOf(w)!.retired !== undefined) break;
      grid(w, `seed ${seed} winning, year ${w.year}`);
      for (const p of live(w))
        if (p.team < 0) dropped.add(p.id);
        else if (p.series === "pro" && dropped.delete(p.id)) back++;
    }
  }
  console.log(`Free agents back in F1: ${back}`);
  assert.ok(back > 0, "a dropped driver sometimes returns");
}

// A team with both its seats open is still one offer.
for (const series of SERIES)
  for (let seed = 1; seed <= 3; seed++) {
    let w = create(seed, series, seed % 11);
    for (let y = 0; y < 8; y++) {
      const { world } = finish(w);
      const o = offers(world);
      assert.equal(new Set(o.map((x) => `${x.series} ${x.team}`)).size, o.length, "offered once");
      w = next(world, o[0] ?? (playerOf(world)!.until > world.year ? undefined : "retire"));
      if (playerOf(w)!.retired !== undefined) break;
    }
  }

// The offer's trial market and the real one can differ: whatever you sign for, the team still has
// two drivers. These seeds once ended with three.
for (const seed of [369, 492]) {
  const w = finish(create(seed, "amateur", seed % 11)).world;
  const me = playerOf(w)!;
  [me.until, me.pace, me.last!.rank] = [w.year, 99, 1];
  grid(next(w, offers(w)[0]), `seed ${seed} signed`);
}
// And over many careers, taking the highest offer each year with your contract up.
for (let seed = 360; seed < 500; seed += 3) {
  let w = create(seed, "amateur", seed % 11);
  for (let y = 0; y < 6; y++) {
    const { world } = finish(w);
    const me = playerOf(world)!;
    [me.until, me.pace, me.last!.rank] = [world.year, 99, 1];
    w = next(world, offers(world)[0] ?? "retire");
    if (playerOf(w)!.retired !== undefined) break;
    grid(w, `seed ${seed} highest offer, year ${w.year}`);
  }
}

// Ratings don't inflate: after twenty years and more F1 keeps a wide spread, and its four best cars
// have clearly better drivers than the rest.
{
  let spread = 0;
  let split = 0;
  let samples = 0;
  for (let seed = 1; seed <= 6; seed++) {
    let w = create(seed, "pro", 0);
    for (let y = 1; y <= 26; y++) {
      const { world } = finish(w);
      const me = playerOf(world)!;
      w = next(world, offers(world)[0] ?? (me.until > world.year ? undefined : "retire"));
      if (playerOf(w)!.retired !== undefined) break;
      if (y % 6 !== 2) continue;
      const best = w.cars.pro.map((_, t) => t).sort((a, b) => w.cars.pro[b]! - w.cars.pro[a]!);
      const field = live(w).filter((p) => p.series === "pro" && p.team >= 0 && !p.player);
      const mean = (top: boolean) => {
        const ps = field.filter((p) => best.slice(0, 4).includes(p.team) === top);
        return ps.reduce((n, p) => n + p.pace, 0) / ps.length;
      };
      const paces = field.map((p) => p.pace);
      spread += Math.max(...paces) - Math.min(...paces);
      split += mean(true) - mean(false);
      samples++;
    }
  }
  console.log(
    `F1 ratings: spread ${(spread / samples).toFixed(1)}, best four cars' drivers ${(split / samples).toFixed(1)} above the rest`,
  );
  assert.ok(spread / samples > 14, "F1 keeps its spread of ratings");
  assert.ok(split / samples > 2.5, "the best teams have the better drivers");
}

// An old save with inflated ratings and bunched cars is put right at its next year-end, once.
{
  const old = create(3, "pro", 2);
  delete old.rated;
  const field = old.pilots.filter((p) => p.series === "pro");
  for (const p of field) p.pace = p.aware = 90 + p.pace / 11;
  old.cars.pro = old.cars.pro.map((_, t) => (t === 2 ? 0.9 : 0.6 + t / 100));
  delete old.dev;
  const order = (w: World) =>
    live(w)
      .filter((p) => p.series === "pro" && !p.player)
      .sort((a, b) => a.pace - b.pace || a.id - b.id);
  const { world } = finish(old);
  assert.ok(world.rated, "marked as done");
  const paces = order(world).map((p) => p.pace);
  assert.ok(paces.at(-1)! - paces[0]! > 18, "the spread's back");
  const cars = world.cars.pro;
  assert.ok(Math.max(...cars) - Math.min(...cars) > 0.8, "the cars are spread out");
  assert.equal(Math.max(...cars), cars[2], "and your team keeps the best car it had");
  // A year on, nothing's scaled down again.
  const again = finish(next(world, offers(world)[0])).world;
  assert.ok(again.cars.pro.some((c, t) => c !== cars[t]));
  const kept = order(again).map((p) => p.pace);
  assert.ok(Math.abs(kept[kept.length >> 1]! - paces[paces.length >> 1]!) < 4, "only once");
}

// A rating means the same in any field: a shrunken one isn't stretched back over the pace range.
{
  const w = create(4, "pro", 3);
  const { series, drivers, seats } = lineupOf(w);
  const paceOf = (rating: (k: number) => number) => {
    setRoster(
      series,
      drivers.map((d, k) => ({ ...d, pace: rating(k), titles: 0 })),
    );
    const race = newRace(
      getTrack("monza"),
      GRID,
      () => 0.5,
      "medium",
      series,
      5,
      false,
      undefined,
      seats,
    );
    return race.racers.slice(1).map((r) => r.pace);
  };
  const full = paceOf((k) => (k % 2 ? 97 : 75));
  const [slow, fast] = [Math.min(...full), Math.max(...full)];
  const near = paceOf((k) => (k % 2 ? 92 : 90));
  assert.ok(Math.max(...near) - Math.min(...near) < (fast - slow) / 5, "close ratings, close pace");
  const past = paceOf((k) => (k % 2 ? 108 : 40));
  assert.deepEqual([Math.min(...past), Math.max(...past)], [slow, fast], "capped at the ends");
  setRoster(series, null);
}
