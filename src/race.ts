// The race the drive runs: twenty cars, five laps, tyres that wear and a pit stop to change them.
// Plain maths like track.ts, so race.check.ts can run whole races headless.
import {
  CAR_HALF_LENGTH,
  CAR_HALF_WIDTH,
  TOP,
  WORK,
  allFourOff,
  brakeAt,
  bump,
  fmt,
  lapTick,
  newLap,
  onGrass,
  step,
  type Car,
  type Input,
  type Lap,
  type Split,
  type Track,
} from "./track.ts";
import {
  aquaplane,
  bestKind,
  clearLine,
  forecast,
  meanWater,
  sectionOf,
  SECTIONS,
  tickWeather,
  traction,
  waterAt,
  wetGrip,
  type Kind,
  type Weather,
} from "./weather.ts";

// Race distances to pick from, as the F1 games have them: a five-lap sprint, or a share of the
// Grand Prix's laps. The paces are tuned on the shortest.
export const SPRINT = 5;
export const DISTANCES = [
  { name: "Sprint", share: 0 },
  { name: "25%", share: 0.25 },
  { name: "35%", share: 0.35 },
  { name: "50%", share: 0.5 },
  { name: "100%", share: 1 },
];
export const lapsOf = ({ share }: (typeof DISTANCES)[number], track: Track) =>
  share ? Math.max(SPRINT, Math.round(share * track.LAPS)) : SPRINT;

// Difficulty is mostly the other drivers: a level sets how far from the centreline (0) to the
// racing line (1) the computer drives, the share of its grip its quickest and slowest drivers
// dare use (so they brake earlier and corner slower, but run flat out on the straights), and
// how often it overcooks a corner (never, for legends). Pro and legends cars also get EDGE more
// grip: on the best line at the limit the computer laps well off a clean human, so that closes it.
// The field is eleven two-car teams, F1 twelve with Cadillac, added last. Driver 0 is you, in BMW's livery, and driver 1 your
// teammate, the best driver whose team didn't make the top ten (in F1, Rafael Câmara, F2's
// leader, rated by eye a little above Lindblad's rookie rating); then that series' top ten teams
// in championship order, each driver above their teammate. Standings as of 19 Oct 2026; F3
// teams run three cars, so their best two. Varrone has Câmara's F2 seat (he's BMW's in F1, and
// drives once). ponytail: colours are near each team's, by eye.
// Refresh the rosters when the seasons turn over.
// Each driver has a pace and an awareness rating, 0-99. Within a level the best pace drives at
// the level's fast share of the limit and the worst at its slow one, and awareness sets how
// often each overcooks a corner around the level's rate. F1's are EA's F1 25 ratings (2026
// Season Pack); EA rates no F2 or F3 drivers, so theirs are 100 less their championship place.
// Aggression, 0-99, is how likely a driver is to press on with a pass into a braking zone rather
// than give it up; 50 unless set. ponytail: set by eye, from reputation, for a few; the rest are 50.
// Potential, 0-99 (50 unless set), is how far a Pro driver's form swings over a season (see formOf):
// a rookie on the rise, like Antonelli, can climb or fall a long way, a veteran stays near his rating.
// Legends is the world champions: every multiple champion, plus Mansell, Hunt, Rosberg and
// Räikkönen, at the team each is best known for. Their pace is their best season in
// f1-analysis.com's model as a share of the best anyone had managed by then, as its scores grow
// with the era. They never make a mistake, and their winner beats a clean race from you by a
// second or two. In F1, world champions drive a little quicker, more the more titles (see titled).
// ponytail: Antonelli's counted a champion for the 2026 title, by the user's call.
export type Level = "amateur" | "intermediate" | "pro" | "legends";
// ponytail: tuned in race.check.ts.
const EDGE = 1.31;
// A champion's pace: a quarter of a percent for the first title, a twelfth more for each to five,
// so four (Verstappen's) is half a percent.
const titled = (n: number) => (n ? 1 + 0.0025 * (1 + (Math.min(n, 5) - 1) / 3) : 1);
// Pro's cars, in tiers: your team and the top four, the midfield, and the back, in roster order.
// Each weekend every tier deals its offsets (seconds a lap off the best car at Monza) to its teams
// at random, so who's quickest within a tier changes and the tiers don't. An offset takes PER_S
// of the car's grip and top speed a second; tuned in race.check.ts.
export const TIERS = [
  [0, 0.025, 0.05, 0.075, 0.1],
  [0.375, 0.4, 0.425],
  [0.875, 0.9, 0.925, 0.95],
];
const PER_S = 0.02;
// Each team's car, as a share of the best's grip and top speed: from offsets in team order, or
// drawn for a weekend (all the best car below pro).
export const carsOf = (offsets: number[]) => offsets.map((s) => 1 - PER_S * s);
// A career world's cars (0 to 1 each, by roster team) in place of the weekend's draw, or the draw
// back with null. F1's span the tiers; F2 and F3 are near spec cars.
const WORLD_CARS: Partial<Record<Level, number[]>> = {};
export const setCars = (lv: Level, strengths: number[] | null) => {
  if (strengths) WORLD_CARS[lv] = strengths.map((c) => (1 - c) * (lv === "pro" ? 0.925 : 0.15));
  else delete WORLD_CARS[lv];
};
export const drawCars = (lv: Level, rand = Math.random) =>
  WORLD_CARS[lv]
    ? carsOf(WORLD_CARS[lv])
    : carsOf(
        lv === "pro"
          ? TIERS.flatMap((t) =>
              t
                .map((s) => [rand(), s] as const)
                .sort((a, b) => a[0] - b[0])
                .map(([, s]) => s),
            )
          : Array<number>(LEVELS[lv].teams.length).fill(0),
      );
// Pro's form: rating points added to each driver's pace in a round of a season. A driver's form
// drifts round to round (ARC of it carries on), with a smaller spike of its own each weekend, both
// scaled by his potential, so who's quickest changes over a season without the cars' tiers
// changing. Drawn from the season's seed, so a round repeats. By roster index; none below pro.
// ponytail: a rating point is guessed at 0.2 s a lap (unmeasured), so a driver moves at most about 1.8 s; tune by
// the share of titles the top two take (season.check.ts).
const ARC = 0.7;
export const formOf = (seed: number, round: number, lv: Level) => {
  const { drivers } = LEVELS[lv];
  if (lv !== "pro") return drivers.map(() => 0);
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const arc = drivers.map(() => 0);
  const spike = arc.slice();
  for (let n = 0; n <= round; n++)
    drivers.forEach((_, k) => {
      arc[k] = Math.max(-1, Math.min(1, ARC * arc[k]! + 0.6 * (2 * rand() - 1)));
      spike[k] = 0.4 * (2 * rand() - 1);
    });
  return drivers.map(({ potential }, k) => {
    const form = Math.max(-1, Math.min(1, arc[k]! + spike[k]!));
    return form * (3 + (6 * potential) / 99);
  });
};
// How far under its limit (m/s) a legend has to be to pull out and pass.
const PASS = 15;
// On a straight: the profile at i has PASS in hand over v, or is flat out (it stops at TOP, and a
// car can be past it).
export const onStraight = (track: Track, i: number, g: number, line: number, v: number) =>
  track.limitAt(i, g, line) >= Math.min(TOP - 0.5, v + PASS);
// A computer car's form, drawn fresh each lap: up to this share either side of its pace and top
// speed, about a tenth of a second, so drivers rated alike don't set the same lap. The top speed
// matters most for that: the computer's pedals are on or off, so pace alone moves its lap only
// when a pedal flips a frame earlier or later, and close paces drive the very same lap.
const FORM = 0.002;
// How close (centre to centre, m) a computer car gets behind a slower one before pulling out to
// pass it: about a car's length between them, near the follow distance at speed.
const PULL = 12;
// A car's width and a metre, centre to centre: the room a computer car leaves one alongside,
// and how far over it pulls out to pass.
export const SPACE = 2 * CAR_HALF_WIDTH + 1;
// Defending: a car this close behind (centre to centre, m) that pulls out is covered; the chance
// is the driver's aggression and this on top.
const THREAT = 30;
const COVER_NERVE = 25;
// Risk: on top of aggression, the chance a driver level with the car it's passing presses on into
// the braking zone rather than gives the pass up.
const PRESS_NERVE = 5;
// Centre to centre, how close a computer car runs behind another at the same speed: tucked up
// for the tow at 60 m/s and over, and 4 m more by 20 m/s, as through a slow corner cars sit at an
// angle to each other and the gap round the lap understates how close their corners are.
const follow = (v: number) => 8 + 4 * Math.max(0, Math.min(1, (60 - v) / 40));
// The quickest a car on grip g can run `gap` m (centre to centre) behind one at `v`: no quicker
// than lets it stop its follow distance behind should that car brake as hard (with a margin), and
// closer than that, backing off.
const behind = (v: number, gap: number, g: number) => {
  const d = gap - follow(v);
  return d > 0 ? Math.sqrt(v ** 2 + 1.6 * g * brakeAt(v) * d) : v + d;
};
// Steering for a car to head at (x, y).
export const aim = (car: Car, [x, y]: [number, number]) => {
  let diff = Math.atan2(y - car.y, x - car.x) - car.h;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  return Math.max(-1, Math.min(1, diff * 4));
};
// A computer car's extra grip: its level's edge (1 below pro), or the track's own for pro and
// legends.
export const edgeOf = ({ level: lv, track }: Race) =>
  (lv === "pro" || lv === "legends" ? track.F1_EDGE : undefined) ?? LEVELS[lv].edge;
// A car's grip on its tyres, wing and car, before the water: a computer car's (or your simulated one's) scaled by its edge. Close behind another car its
// dirty air takes some of that, and so do cold tyres and damage.
const dryGrip = (race: Race, r: Racer) =>
  grip(r.life, r.tyre) *
  wingGrip(r.wing) *
  (r.id || race.sim || teamDriving(race, r) ? edgeOf(race) : 1) *
  (1 - r.dirty) *
  tempGrip(r.temps) *
  (1 - r.damage) *
  (1 - FW_GRIP * (1 - r.frontWing)) *
  (1 + race.rubber) *
  race.cars[team(race.seats, r.id >> 1)]!;
// The water under a car, and at point i ahead of it on its line.
export const waterUnder = (race: Race, r: Racer) => {
  const w = race.weather;
  if (!w?.any) return 0;
  const { LENGTH, RACING, atDist, lateral } = race.track;
  const m = r.p * LENGTH;
  const off = lateral(r.car.x, r.car.y, r.p) - LEVELS[race.level].line * RACING[atDist(m)]!;
  return waterAt(w, sectionOf(m, LENGTH), off);
};
const waterAhead = (race: Race, i: number) =>
  race.weather?.any ? waterAt(race.weather, sectionOf(race.track.CUM[i]!, race.track.LENGTH)) : 0;
// On a puncture it has little.
const flatGrip = (r: Racer, g: number) =>
  r.puncture ? Math.max(Math.min(MOST_WORN, g), g * 0.6) : g;
// Its grip here, the tyre's share of it on this much water and at this speed.
export const carGrip = (race: Race, r: Racer) => {
  const { kind } = TYRES[r.tyre];
  const water = waterUnder(race, r);
  const share = wetGrip(kind, water) * aquaplane(kind, water, r.car.v);
  return flatGrip(r, dryGrip(race, r) * share);
};
// Its grip at point i ahead, slowed down for the corner there, as the driver reads it.
export const gripAhead = (race: Race, r: Racer, i: number) =>
  flatGrip(r, dryGrip(race, r) * wetGrip(TYRES[r.tyre].kind, waterAhead(race, i)));
// Awareness defaults to pace, for the levels that rate only by championship place.
type Seat = [
  code: string,
  name: string,
  pace: number,
  aware?: number,
  titles?: number,
  aggression?: number,
  potential?: number,
];
// A car's paint (scene.ts draws the layouts): a base colour, a second and a stripe, and for BMW's
// M stripes a third. F1's are each team's by eye; the rest are made from the team's colour.
export type Livery = [
  layout: "fade" | "split" | "pods" | "nose" | "m",
  base: string,
  ...more: string[],
];
type Team = [name: string, color: string, a: Seat, b: Seat, livery?: Livery];
// Your team, in every series: BMW, white with the M stripes, its box and crew in BMW blue.
const BMW = "#1c69d4";
const BMW_LIVERY: Livery = ["m", "#f2f2ef", "#5fb4ec", "#1c3f94", "#e2231a"];
const AUTO = ["fade", "split", "pods", "nose"] as const;
// A team colour at 40%, and whether it's pale enough to want a dark stripe.
const shade = (c: string) =>
  `#${[1, 3, 5]
    .map((k) =>
      Math.round(parseInt(c.slice(k, k + 2), 16) * 0.4)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const pale = (c: string) =>
  [1, 3, 5].reduce((n, k) => n + parseInt(c.slice(k, k + 2), 16), 0) > 3 * 180;
const level = (
  series: string,
  line: number,
  pace: [fast: number, slow: number],
  slip: number,
  edge: number,
  mate: Seat,
  teams: Team[],
) => {
  const all: Team[] = [["BMW", BMW, ["HAR", "You", 0], mate, BMW_LIVERY], ...teams];
  return {
    series,
    line,
    pace,
    slip,
    edge,
    teams: all.map(([name]) => name),
    colors: all.map(([, c]) => c),
    liveries: all.map(
      ([, c, , , livery], k): Livery =>
        livery ?? [AUTO[k % AUTO.length]!, c, shade(c), pale(c) ? "#15151e" : "#f2f2ef"],
    ),
    drivers: all
      .flatMap(([, , a, b]) => [a, b])
      .map(([code, name, pace, aware = pace, titles = 0, aggression = 50, potential = 50]) => ({
        code,
        name,
        pace,
        aware,
        titles,
        aggression,
        potential,
      })),
  };
};
export const LEVELS: Record<Level, ReturnType<typeof level>> = {
  // ponytail: McLaughlin, Sharp, Xie and Barrichello finished below 20th; their order there is
  // by eye.
  amateur: level(
    "F3",
    0,
    [0.77, 0.71],
    0.1,
    1,
    ["RIV", "Ernesto Rivera", 93],
    [
      ["Campos Racing", "#ff6b1a", ["UGO", "Ugo Ugochukwu", 99], ["NAE", "Théophile Naël", 95]],
      ["Trident", "#1d3b8a", ["SLA", "Freddie Slater", 98], ["STR", "Noah Strømsted", 90]],
      ["MP Motorsport", "#f2c230", ["TAP", "Tuukka Taponen", 97], ["COL", "Mattia Colnaghi", 87]],
      ["ART Grand Prix", "#f2f2ef", ["KAT", "Taito Kato", 96], ["GLA", "Maciej Gładysz", 88]],
      [
        "Van Amersfoort Racing",
        "#f070b2",
        ["YAM", "Hiyu Yamakoshi", 91],
        ["DEL", "Bruno del Pino", 89],
      ],
      ["Rodin Motorsport", "#0d5c3a", ["CLE", "Pedro Clerot", 94], ["BAD", "Brando Badoer", 92]],
      ["Prema Racing", "#b0122b", ["WHA", "James Wharton", 83], ["SHA", "Louis Sharp", 78]],
      ["Hitech", "#b9bec4", ["NAK", "Jin Nakamura", 86], ["MCL", "Fionn McLaughlin", 79]],
      ["DAMS Lucas Oil", "#2f6df0", ["LAC", "Nicola Lacorte", 81], ["XIE", "Gerrard Xie", 77]],
      ["AIX Racing", "#7a2bd6", ["DAV", "Yevan David", 82], ["BAR", "Fernando Barrichello", 76]],
    ],
  ),
  intermediate: level(
    "F2",
    0.5,
    [0.89, 0.83],
    0.06,
    1,
    ["FIT", "Emerson Fittipaldi Jr.", 82],
    [
      ["Campos Racing", "#ff6b1a", ["TSO", "Nikola Tsolov", 98], ["LEO", "Noel León", 94]],
      ["Invicta Racing", "#c8a24a", ["VAR", "Nicolás Varrone", 80], ["DUR", "Joshua Dürksen", 92]],
      [
        "Rodin Motorsport",
        "#0d5c3a",
        ["DUN", "Alex Dunne", 97],
        ["STE", "Martinius Stenshorne", 93],
      ],
      ["MP Motorsport", "#f2c230", ["MIN", "Gabriele Minì", 96], ["GOE", "Oliver Goethe", 85]],
      ["DAMS Lucas Oil", "#2f6df0", ["BEG", "Dino Beganovic", 95], ["BIL", "Roman Bilinski", 84]],
      [
        "ART Grand Prix",
        "#f2f2ef",
        ["MAI", "Kush Maini", 91],
        ["INT", "Tasanapol Inthraphuvasak", 89],
      ],
      ["Trident", "#1d3b8a", ["HOE", "Laurens van Hoepen", 90], ["BEN", "John Bennett", 86]],
      ["Hitech", "#b9bec4", ["MIY", "Ritomo Miyata", 88], ["HER", "Colton Herta", 81]],
      [
        "Van Amersfoort Racing",
        "#f070b2",
        ["VIL", "Rafael Villagómez", 87],
        ["YAM", "Hiyu Yamakoshi", 77],
      ],
      ["Prema Racing", "#b0122b", ["MON", "Sebastián Montoya", 83], ["BOY", "Mari Boya", 80]],
    ],
  ),
  pro: level(
    "F1",
    1,
    [0.98, 0.95],
    0.005,
    EDGE,
    ["CAM", "Rafael Câmara", 84, 76],
    [
      [
        "Mercedes",
        "#27f4d2",
        ["ANT", "Kimi Antonelli", 93, 77, 1, 50, 95],
        ["RUS", "George Russell", 92, 93],
        ["fade", "#c3c8cc", "#121416", "#27f4d2"],
      ],
      [
        "Ferrari",
        "#a6051a",
        ["HAM", "Lewis Hamilton", 95, 91, 7, 65],
        ["LEC", "Charles Leclerc", 93, 91, 0, 60],
        ["pods", "#c8102e", "#1a1a1a", "#f2f2ef"],
      ],
      [
        "McLaren",
        "#ff8000",
        ["NOR", "Lando Norris", 94, 85, 1],
        ["PIA", "Oscar Piastri", 91, 84, 0, 40],
        ["split", "#ff8000", "#23272b", "#f2f2ef"],
      ],
      [
        "Red Bull",
        "#1e41ff",
        ["VER", "Max Verstappen", 97, 82, 4, 85],
        ["HAD", "Isack Hadjar", 87, 82, 0, 50, 85],
        ["nose", "#1e2a5e", "#d71e28", "#ffcc00"],
      ],
      [
        "Racing Bulls",
        "#6692ff",
        ["LAW", "Liam Lawson", 81, 74],
        ["LIN", "Arvid Lindblad", 78, 66, 0, 50, 90],
        ["fade", "#f2f2ef", "#1634cc", "#d71e28"],
      ],
      [
        "Alpine",
        "#ff87bc",
        ["GAS", "Pierre Gasly", 86, 78],
        ["COL", "Franco Colapinto", 75, 74],
        ["split", "#ff87bc", "#0a2a8a", "#f2f2ef"],
      ],
      [
        "Haas",
        "#b6babd",
        ["BEA", "Oliver Bearman", 84, 70, 0, 65],
        ["OCO", "Esteban Ocon", 84, 84],
        ["pods", "#e8e9ea", "#1a1a1a", "#d4002a"],
      ],
      [
        "Audi",
        "#4a4f55",
        ["HUL", "Nico Hülkenberg", 85, 85, 0, 35],
        ["BOR", "Gabriel Bortoleto", 82, 77, 0, 50, 80],
        ["fade", "#a7abb0", "#141414", "#f50537"],
      ],
      [
        "Williams",
        "#64c4ff",
        ["SAI", "Carlos Sainz", 85, 80],
        ["ALB", "Alexander Albon", 83, 76, 0, 40],
        ["nose", "#041e42", "#64c4ff", "#f2f2ef"],
      ],
      [
        "Aston Martin",
        "#229971",
        ["ALO", "Fernando Alonso", 90, 85, 2, 80],
        ["STR", "Lance Stroll", 76, 73],
        ["pods", "#0b6b56", "#04352b", "#cedc00"],
      ],
      [
        "Cadillac",
        "#c9a45c",
        ["PER", "Sergio Pérez", 83, 80],
        ["BOT", "Valtteri Bottas", 82, 86],
        ["split", "#17181c", "#f2f2ef", "#c9a45c"],
      ],
    ],
  ),
  legends: level(
    "Legends",
    1,
    [0.98, 0.95],
    0,
    EDGE,
    ["HUN", "James Hunt", 88, 88, 0, 85],
    [
      [
        "Ferrari",
        "#a6051a",
        ["SCH", "Michael Schumacher", 100, 100, 0, 85],
        ["LAU", "Niki Lauda", 88, 88, 0, 35],
      ],
      [
        "Mercedes",
        "#27f4d2",
        ["HAM", "Lewis Hamilton", 88, 88, 0, 65],
        ["FAN", "Juan Manuel Fangio", 100, 100, 0, 40],
      ],
      [
        "McLaren",
        "#ff8000",
        ["SEN", "Ayrton Senna", 100, 100, 0, 95],
        ["PRO", "Alain Prost", 100, 100, 0, 25],
      ],
      [
        "Red Bull",
        "#1e41ff",
        ["VER", "Max Verstappen", 100, 100, 0, 85],
        ["VET", "Sebastian Vettel", 80],
      ],
      [
        "Williams",
        "#64c4ff",
        ["PIQ", "Nelson Piquet", 82],
        ["MAN", "Nigel Mansell", 79, 79, 0, 90],
      ],
      ["Team Lotus", "#0d5c3a", ["CLA", "Jim Clark", 96], ["FIT", "Emerson Fittipaldi", 74]],
      ["Brabham", "#f2f2ef", ["BRA", "Jack Brabham", 62], ["HIL", "Graham Hill", 58]],
      ["Tyrrell", "#1d3b8a", ["STE", "Jackie Stewart", 77], ["ASC", "Alberto Ascari", 100]],
      [
        "Renault",
        "#f2c230",
        ["ALO", "Fernando Alonso", 100, 100, 0, 80],
        ["HAK", "Mika Häkkinen", 69],
      ],
      ["Lotus", "#c9b037", ["ROS", "Nico Rosberg", 79], ["RAI", "Kimi Räikkönen", 71]],
    ],
  ),
};
// A lineup: each car's driver, as an index into its level's roster (you always in car 0), and, if
// you've picked one, your team last. So the field is its length rounded down to even. A shuffle
// deals everyone else a random seat, and a teammate pick swaps that driver into car 1. The cars
// stay with their teams. REAL is the 22-car field as listed, which a season saved without a
// lineup drove; realOf is a level's whole roster.
export const carsIn = (seats: number[]) => seats.length & ~1;
export const REAL = [...Array(22).keys()];
export const realOf = (lv: Level) => [...LEVELS[lv].drivers.keys()];
export const deal = (rand = Math.random, cars = REAL.length) => [
  0,
  ...[...Array(cars).keys()]
    .slice(1)
    .map((k) => [rand(), k] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, k]) => k),
];
// A saved deal short of the roster (from before Cadillac) seats the new drivers where listed.
export const dealt = (saved: number[] | null, lv: Level) => {
  const all = realOf(lv);
  return saved ? [...saved, ...all.slice(saved.length)] : all;
};
export const withMate = (seats: number[], mate: number) => {
  const out = seats.slice();
  const at = out.slice(0, carsIn(out)).indexOf(mate);
  if (at > 0) [out[1], out[at]] = [out[at]!, out[1]!];
  return out;
};
// Your team: car 0's identity (name, colours, livery, car) is the roster team in `seats[carsIn(seats)]`
// (BMW, 0, unless set), and BMW takes that team's old place. ponytail: it rides on the lineup, so
// it's saved with a season and needs no signature of its own.
export const team = (seats: number[], k: number) => {
  const t = seats[carsIn(seats)] ?? 0;
  return k === 0 ? t : k === t ? 0 : k;
};
// Each car slot's team name, colour and livery in a lineup.
export const identity = (lv: Level, seats: number[]) => {
  const { teams, colors, liveries } = LEVELS[lv];
  const by = <T>(xs: T[]) => xs.map((_, k) => xs[team(seats, k)]!);
  return { teams: by(teams), colors: by(colors), liveries: by(liveries) };
};
// A lineup for `mine` (a roster team) from `seats`: its drivers, as dealt, come to car 0 and you
// take the seat of the first, who goes to the team you left; `withMate` then picks your teammate.
export const withTeam = (seats: number[], mine: number) => {
  const out = seats.slice(0, carsIn(seats));
  if (mine > 0) {
    [out[0], out[1], out[2 * mine], out[2 * mine + 1]] = [
      out[2 * mine]!,
      out[2 * mine + 1]!,
      out[0]!,
      out[1]!,
    ];
    [out[0], out[2 * mine]] = [out[2 * mine]!, out[0]!];
  }
  return [...out, mine];
};
// A career world's drivers in place of a series' listed ones, or the listed ones back with null.
// ponytail: the engine reads LEVELS' drivers by roster index everywhere, so this swaps them in
// place (idempotent) rather than thread a roster through the race; a lineup's seats index it.
const LISTED = Object.fromEntries(
  Object.entries(LEVELS).map(([lv, { drivers }]) => [lv, drivers.slice()]),
) as Record<Level, (typeof LEVELS)[Level]["drivers"]>;
// A series' drivers as listed, whoever's standing in for them.
export const listed = (lv: Level) => LISTED[lv];
export const setRoster = (lv: Level, drivers: (typeof LEVELS)[Level]["drivers"] | null) => {
  LEVELS[lv].drivers.splice(0, LEVELS[lv].drivers.length, ...(drivers ?? LISTED[lv]));
};
export const seated = (lv: Level, seats: number[], id: number) =>
  LEVELS[lv].drivers[seats[id] ?? id]!;
export const driver = (race: Race, id: number) => seated(race.level, race.seats, id);
// A car's colour: its team's.
export const colorOf = (race: Race, id: number) =>
  LEVELS[race.level].colors[team(race.seats, id >> 1)]!;

// The grid without qualifying, as driver ids front to back: the computer in roster order, then
// your teammate, and you at the back. One array for each size of field, so it can be told from a
// qualified one by identity.
const GRIDS: number[][] = [];
export const gridOf = (cars: number) =>
  (GRIDS[cars] ??= [...[...Array(cars).keys()].slice(2), 1, 0]);
export const GRID = gridOf(REAL.length);

// Your hero reaction time picks the slot: up to 0.250 s is pole, then one back per 30 ms. The hero
// times from the press to the painted lights-out, so these are real reactions.
export const gridSlot = (ms: number) =>
  Math.min(REAL.length - 1, Math.max(0, Math.ceil((ms - 250) / 30)));
const gridAt = (slot: number) => -10 - 8 * slot;

// Tyres, like a Grand Prix squeezed into the distance: life runs from 1 (new) to 0, grip falls
// away gently as a set wears and then off a cliff under CLIFF_AT, and a compound reaches the cliff
// after a share of the race whatever its length (on a track of average wear; track.WEAR scales
// it). The sprint is one stint, so its sets wear as in a SPRINT_WEAR-lap race: softs fade before
// the flag, mediums just make it and hards last. All four wheels on the grass wear GRASS of the
// set a metre on top. Each tyre wears on its own: the outside ones through a corner, the fronts
// under braking and the rears on the throttle, the same on average, so a set's life (and grip) is
// the four's average. A set fresh from the pits is cold, short of COLD of its grip until it has warmed
// up over a share of a lap, softs quickest. ponytail: tuned in race.check.ts to F1's gaps, a soft
// about 0.7 s a lap quicker than a medium at Monza and a hard 0.35 s slower, and so that the
// quickest dry race is usually mediums then hards with softs close behind; these are the knobs.
const DEG = 0.1;
const CLIFF = 0.3;
export const CLIFF_AT = 0.25;
const GRASS = 1 / 2000;
const COLD = 0.1;
const SPRINT_WEAR = 10;
// ponytail: qualifying's lap wears as the shortest race did when pole was tuned (race.check.ts
// POLE), a soft losing about two fifths of its life.
const QUALI_WEAR = 8.7;
// How much likelier a mistake on soaked tarmac, on top of the driver's rate.
const WET_SLIP = 3;
const LOAD = 0.5;
const FRONT = 0.2;
const BRAKING = 0.3;
const TRACTION = 0.1;
// Front-left, front-right, rear-left, rear-right.
export const CORNERS = ["front-left", "front-right", "rear-left", "rear-right"];
export type Tyre = "soft" | "medium" | "hard" | "inter" | "wet";
export const TYRES: Record<
  Tyre,
  {
    grip: number;
    last: number;
    warm: number;
    hot: number;
    // Which grip curve it's on (weather.ts); the heat a dry road adds and the degrees full water
    // takes off (heatTyres).
    kind: Kind;
    dry: number;
    cool: number;
    name: string;
  }
> = {
  soft: {
    grip: 1.035,
    last: 0.2,
    warm: 0.3,
    hot: 1.15,
    kind: "slick",
    dry: 0,
    cool: 40,
    name: "Softs",
  },
  medium: {
    grip: 1,
    last: 0.65,
    warm: 0.5,
    hot: 1,
    kind: "slick",
    dry: 0,
    cool: 40,
    name: "Mediums",
  },
  hard: {
    grip: 0.983,
    last: 1.4,
    warm: 0.7,
    hot: 0.9,
    kind: "slick",
    dry: 0,
    cool: 40,
    name: "Hards",
  },
  inter: {
    grip: 1,
    last: 0.6,
    warm: 0.5,
    hot: 1,
    kind: "inter",
    dry: 25,
    cool: 20,
    name: "Inters",
  },
  wet: { grip: 1, last: 0.8, warm: 0.6, hot: 0.9, kind: "wet", dry: 40, cool: 10, name: "Wets" },
};
// Whether a race's sets meet the rules: two compounds, or any wet tyre, which waives that as in F1.
export const legalSets = (sets: Tyre[]) =>
  new Set(sets).size > 1 || sets.some((t) => TYRES[t].kind !== "slick");
// How much quicker a tyre wears on this much water: a wet tyre up to three times on a dry road, and
// a slick up to half as fast once the water's cooling it.
const WET_ROAD = 0.2;
// What a lap on this much water leaves a set's grip at, as the strategist reckons: the curve, and
// the heat at a typical corner's load.
const expectedShare = (t: Tyre, water: number) => {
  const { cool, dry, hot, kind } = TYRES[t];
  if (!HEAT_ON) return wetGrip(kind, water);
  const temp = LOW_T + hot * 7 + dry * Math.max(0, 1 - water / WET_ROAD) - cool * water;
  return wetGrip(kind, water) * (1 - COLD * coldShare(temp) - HOT * hotShare(temp));
};
const waterWear = (t: Tyre, water: number) =>
  TYRES[t].kind === "slick"
    ? 1 - 0.5 * Math.min(1, water / 0.5)
    : 1 + 2 * Math.max(0, 1 - water / WET_ROAD);
// Each wheel has a temperature (see heatTyres). Below the window it's short of up to COLD of its
// grip, as a new set warms up; through the window, none; over it, HOT of its grip and HOT_WEAR more
// wear for each HOT_SPAN degrees.
// ponytail: heat's parked, so a set only warms up from cold, as before temperatures. Turn it back on
// here; the dry retune and the wet numbers were tuned with it on, so recheck both.
export const HEAT_ON = false;
export const COLD_T = 50;
export const LOW_T = 85;
export const HIGH_T = 110;
const HOT_SPAN = 25;
const HOT = 0.04;
const HOT_WEAR = 1;
const coldShare = (t: number) => Math.max(0, (LOW_T - t) / (LOW_T - COLD_T));
const hotShare = (t: number) => Math.min(2, Math.max(0, (t - HIGH_T) / HOT_SPAN));
export const tempGrip = (temps: number[]) =>
  temps.reduce((sum, t) => sum + 1 - COLD * coldShare(t) - HOT * hotShare(t), 0) / temps.length;
export const grip = (life: number, tyre: Tyre) =>
  TYRES[tyre].grip * (1 - DEG * (1 - life) - CLIFF * Math.max(0, 1 - life / CLIFF_AT) ** 2);
// Laps a set lasts to the cliff, in a race of `laps` (qualifying's is one).
export const stintLaps = (t: Tyre, laps: number, track: Track) =>
  (TYRES[t].last * Math.max(laps, laps > 1 ? SPRINT_WEAR : QUALI_WEAR)) / track.WEAR;
// The sprint's rules, as F1's: no stop needed and one compound allowed.
export const sprint = (laps: number) => laps <= SPRINT;
const lapWear = (t: Tyre, laps: number, track: Track) => (1 - CLIFF_AT) / stintLaps(t, laps, track);
const COMPOUNDS: Tyre[] = ["soft", "medium", "hard"];

// The rear wing, 1 to WINGS, 3 the car as tuned: each step up trades about 4 km/h of top speed
// (drag) for WING_GRIP more grip (downforce), and flattening it gains less each step (the rest of
// the car still drags), so each track has a quickest wing between: low at Monza, high at Monaco.
// ponytail: downforce as plain grip, so the corner profiles serve every wing; real downforce
// counts most in the fast corners. Tuned in race.check.ts so the wrong end costs up to about a
// second a lap. The computer's strategists
// aim for the track's quickest (track.WING), straying up to STRAY steps by level, by a fixed hash
// of driver and track: the dice are untouched, and a driver runs the same wing in qualifying and
// the race.
export const WINGS = 5;
const WING_TOP = 0.0154;
const WING_DRAG = 0.0028;
const WING_GRIP = 0.0063;
export const wingTop = (w: number) => 1 - WING_TOP * (w - 3) - WING_DRAG * (w - 3) ** 2;
export const wingGrip = (w: number) => 1 + WING_GRIP * (w - 3);
const STRAY: Record<Level, number> = { amateur: 2, intermediate: 1.5, pro: 0.4, legends: 0.4 };
const aiWing = (track: Track, lv: Level, id: number) => {
  const x = Math.sin(id * 12.9898 + track.LENGTH * 78.233) * 43758.5453;
  const w = Math.round(track.WING + STRAY[lv] * (2 * (x - Math.floor(x)) - 1));
  return Math.max(1, Math.min(WINGS, w));
};

// The strategist: every way to run the laps left with up to two more stops (three in the race),
// each stint at least two laps, scored in fresh-medium laps: a lap at its mid-lap grip, slowing as
// grip ^ -GRIP_POWER, plus the track's cost of a stop. A set is never run to within IN_HAND of the
// end of its life, and only plans that run two compounds over the race count, as the rules have it (the sprint
// plans one stint, on any compound). From the start (no `now`) every set is new
// ; mid-race the car is on `now.tyre` at `now.life` after `now.from` laps, can stop at the end of
// any lap from `now.first`, and a stop then costs `now.cheap` of one (under a Safety Car or VSC). Each
// plan is the laps it stops at the end of and the set for each stint from here; `visit` sees each.
// ponytail: an estimate from the tyre model, not raced out; race.check.ts races the picks. Past
// 25 laps a stop is only weighed every few laps (and at the first chance, and where one's already
// planned), so a long race's search stays the size of a 25-lap one.
const IN_HAND = 0.05;
// `n` laps on a set at `life` from lap `start`, in fresh-medium laps (see walkPlans), or Infinity if
// the set wouldn't last.
const runCost = (
  track: Track,
  laps: number,
  water: number[] | null,
  t: Tyre,
  life: number,
  n: number,
  start = 0,
) => {
  const { GRIP_POWER } = track;
  const per = lapWear(t, laps, track);
  if (!water && n && life - per * n < IN_HAND) return Infinity;
  let sum = 0;
  let left = life;
  for (let k = 0; k < n; k++) {
    const w = water?.[start + k] ?? 0;
    const lost = water ? per * waterWear(t, w) : per;
    if (water && left - lost < IN_HAND) return Infinity;
    const mid = water ? left - lost / 2 : life - per * (k + 0.5);
    const g = grip(Math.max(0, mid), t) * (water ? expectedShare(t, w) : 1);
    sum += g ** -GRIP_POWER;
    left -= lost;
  }
  return sum;
};
export type Plan = { at: number[]; tyres: Tyre[]; cost: number; custom?: true };
// A plan you wrote: the compound of each stint, and the lap each stop's at the end of.
export type Custom = { tyres: Tyre[]; at: number[] };
export type Stint = { tyre: Tyre; from: number; to: number; life: [start: number, end: number] };
type Now = {
  from: number;
  first: number;
  tyre: Tyre;
  life: number;
  used: Tyre[];
  cheap: number;
  keep: number[];
};
// With rain to plan for, `water` is the team's read of each lap's water (see teamWater): a lap costs
// its grip on that water and the heat that water would leave the tyre at, and wears at that water's
// rate, so wet tyres come into the search and the crossovers fall where the forecast puts them.
// ponytail: mean water and a typical corner's heat for the whole lap; no traffic, sections or dry
// line. The search weighs a stop every few laps past 12 in the wet, with five compounds to walk.
function walkPlans(
  laps: number,
  track: Track,
  now: Now | null,
  visit: (p: Plan) => void,
  water: number[] | null = null,
) {
  const { STOP_LAPS } = track;
  const run = (t: Tyre, life: number, n: number, start = 0) =>
    runCost(track, laps, water, t, life, n, start);
  const pool = water ? [...COMPOUNDS, "inter" as const, "wet" as const] : COMPOUNDS;
  // A new set's cost for n laps from lap `start`: one table when every lap's the same, and in the
  // wet one per start lap, made as they're asked for.
  const table = new Map<string, number[]>();
  const fresh = (t: Tyre, start: number, n: number) => {
    const key = `${t}${water ? start : 0}`;
    let costs = table.get(key);
    if (!costs) {
      costs = [...Array(laps + 1).keys()].map((m) => run(t, 1, m, water ? start : 0));
      table.set(key, costs);
    }
    return costs[n]!;
  };
  const used = now?.used ?? [];
  // The sprint plans no stop and needs no second compound, unless it rains. Otherwise a team
  // takes whatever's quickest, up to two stops, with one more when the rain has it on a third set.
  const done = Math.max(0, used.length - 1);
  const more = sprint(laps) && !water ? 0 : Math.min(2, 3 - done);
  // The set on the car for n more laps.
  const stay = (n: number) => run(now!.tyre, now!.life, n, now!.from);
  const legal = (sets: Tyre[]) => sprint(laps) || legalSets([...used, ...sets]);
  const every = Math.ceil(laps / (water ? 12 : 25));
  const weigh = (n: number) => n % every === 0 || n === now?.first || !!now?.keep.includes(n);
  // New sets from the end of lap `done`, after `at` stops so far.
  const walk = (done: number, at: number[], tyres: Tyre[], cost: number) => {
    for (const t of pool) {
      const all = [...tyres, t];
      if (legal(all)) visit({ at, tyres: all, cost: cost + fresh(t, done, laps - done) });
      if (at.length < more)
        for (let n = 2; n <= laps - done - 2; n++)
          if (weigh(done + n))
            walk(done + n, [...at, done + n], all, cost + fresh(t, done, n) + STOP_LAPS);
    }
  };
  if (!now) return walk(0, [], [], 0);
  const { from, first, tyre, cheap } = now;
  if (legal([tyre])) visit({ at: [], tyres: [tyre], cost: stay(laps - from) });
  for (let end = Math.max(first, from); more > 0 && end <= laps - 2; end++) {
    if (!weigh(end)) continue;
    const stop = STOP_LAPS * (end === first ? cheap : 1);
    walk(end, [end], [tyre], stay(end - from) + stop);
  }
}
export function strategies(laps: number, track: Track, water: number[] | null = null) {
  const all: Plan[] = [];
  walkPlans(laps, track, null, (p) => all.push(p), water);
  return all.sort((a, b) => a.cost - b.cost);
}
// The team's plan for a race started on `tyre`.
export const teamPlan = (laps: number, track: Track, tyre: Tyre, water: number[] | null = null) =>
  strategies(laps, track, water).find((p) => p.tyres[0] === tyre)!;
// Whether `c` can be run from here (`now`, or the grid with null) and what it costs: the plan and
// each stint's tyre life for the chart, or why not. A stint is at least two laps, a stop's at the end
// of a lap from the first chance, three stops at the most, a race runs two compounds (see legalSets)
// and no set is run past its life.
// ponytail: the same estimate the strategist uses, with the team's read of the water; the chart's
// tyre life is the dry wear.
export function evalPlan(
  laps: number,
  track: Track,
  now: Now | null,
  c: Custom,
  water: number[] | null = null,
): { plan: Plan; stints: Stint[] } | { why: string } {
  const { at, tyres } = c;
  const from = now?.from ?? 0;
  const first = now?.first ?? 1;
  if (tyres.length !== at.length + 1) return { why: "A stint for each stop and one more" };
  if (at.length > 3) return { why: "Three stops at the most" };
  if (now && tyres[0] !== now.tyre) return { why: "The first stint's the set you're on" };
  const ends = [...at, laps];
  for (let k = 0; k < ends.length; k++) {
    const len = ends[k]! - (k ? at[k - 1]! : from);
    // (The stint you're on, part run, can end as soon as the first chance.)
    if (len < (now && !k ? 1 : 2)) return { why: "A stint's two laps at least" };
  }
  if (at.length && at[0]! < first) return { why: `The first stop is lap ${first} at the earliest` };
  if (!sprint(laps) && !legalSets([...(now?.used ?? []), ...tyres])) {
    return { why: "Run two different compounds" };
  }
  let cost = 0;
  const stints: Stint[] = [];
  for (let k = 0; k < tyres.length; k++) {
    const t = tyres[k]!;
    const start = k ? at[k - 1]! : from;
    const n = ends[k]! - start;
    const life = k || !now ? 1 : now.life;
    const part = runCost(track, laps, water, t, life, n, start);
    if (part === Infinity) return { why: `${TYRES[t].name} won't last ${n} laps` };
    const cheap = now && k === 1 && at[0] === now.first ? now.cheap : 1;
    cost += part + (k ? track.STOP_LAPS * cheap : 0);
    const per = lapWear(t, laps, track);
    stints.push({ tyre: t, from: start, to: ends[k]!, life: [life, life - per * n] });
  }
  return { plan: { at, tyres, cost, custom: true }, stints };
}
// How far a level's strategists misread a far-off cell, as a share of it (weather.ts forecast).
const MISREAD: Record<Level, number> = {
  amateur: 0.9,
  intermediate: 0.6,
  pro: 0.12,
  legends: 0.12,
};
// An average lap so far, near enough for how far ahead a forecast's laps fall.
const lapMs = (race: Pick<Race, "fastest" | "track">) =>
  race.fastest?.ms ?? (race.track.LENGTH * 1000) / 55;
// A team's read of the water on each lap of the race (null with no rain to plan for). Your team reads
// as well as the level's do.
export const teamWater = (race: Race, team: number, done = 0, seed = team): number[] | null => {
  const w = race.weather;
  if (!w || (!w.cells.length && !w.any)) return null;
  const left = forecast(w, lapMs(race), race.laps - done, seed + 1, MISREAD[race.level]);
  return [...Array<number>(done).fill(0), ...left];
};
// How far off the best a level's strategists stray, in laps (about 8 seconds, 5, and half a second
// for pro and legends).
const CALL: Record<Level, number> = {
  amateur: 0.09,
  intermediate: 0.055,
  pro: 0.006,
  legends: 0.006,
};

// 2026 power, all as a higher drag-limited top speed: Straight Mode (flat wings in the zones,
// every car, every lap) about 10 km/h, deploying the battery at 350 kW 18 more, so 370 in a zone,
// and Overtake Mode 14 on top (F1's is nearer 9; more, so a pass gets done). Super clipping,
// harvesting flat out, costs about 2: 350 in a zone.
const STRAIGHT_TOP = 2.8;
const DEPLOY_TOP = 5;
const OT_TOP = 3.9;
const CLIP_TOP = -0.6;
// The battery in MJ: the 4 usable of the 2026 rules. It deploys by itself flat out above 40 m/s,
// at up to 350 kW (0.35 MJ a second, about 11 s from full) in the zones, in Overtake Mode and on
// Boost, and 250 kW elsewhere, for less speed. Near top speed the rules taper it away (deployKw).
// It harvests HARVEST MJ a second on the brakes, half that coasting, and CLIP flat out on an empty
// battery (super clipping) until it's back to CLIP_TO; up to 8.5 MJ a lap, the pit lane's charge
// included, or 9 MJ, a quarter faster, the lap after a car was within a second at a detection line.
export const CAP = 4;
const KW350 = 0.35;
const KW250 = 0.25;
const HARVEST = 0.65;
const CLIP = 0.2;
const CLIP_TO = 1.5;
const LAP_HARVEST = 8.5;
const OT_HARVEST = 0.5;
const RECHARGE = 1.3;
// The most the rules let the motor deploy at this speed (kW), from FIA 2026 Technical Regulations
// C5.2: it falls away from 290 km/h to nothing at 345, and in Overtake Mode holds full power to
// 337.5 km/h and is gone at 355.
export const deployKw = (v: number, overtake: boolean) => {
  const kmh = v * 3.6;
  const ramp = overtake ? 7100 - 20 * kmh : kmh < 340 ? 1800 - 5 * kmh : 6900 - 20 * kmh;
  return Math.max(0, Math.min(350, ramp));
};

// The pit limiter and the stop at the box. ponytail: 120 km/h, not F1's 80, so a stop costs
// little enough to be worth making in five laps.
export const PIT_V = 120 / 3.6;
export const STOP = 2.5;
const BOX_BRAKE = 12;

// Incidents, at about 2026's rates whatever the distance. A breakdown: the car coasts off the
// tarmac and stops, or limps to its box if the pit entry's within LIMP m. A hit costing more than
// CRASH m/s of speed on a wall (about 150 km/h head on), or SMASH m/s car to car (running into one
// about 90 km/h slower), is a crash out; harder than DENT m/s leaves lasting damage, up to
// DAMAGE. ponytail: SMASH is set from race.check.ts's whole races, about one crash out in two.
// A puncture, from contact or a set run to nothing, costs grip (carGrip), not top speed.
const FAIL = 0.04;
const FAULTS = ["Engine", "Gearbox", "Hydraulics", "Power unit", "Brakes"];
const LIMP = 800;
const LIMP_V = 30;
const CRASH = 50;
const SMASH = 25;
const DENT = 10;
const DAMAGE = 0.15;
// A front wing: the share of grip a missing one costs (about 2 s a lap, as 1 s is 2% of a car's
// grip: PER_S), the speed (m/s) a hit has to cost it to hurt, the loss that tears it off, and the
// seconds a new one adds to a stop. ponytail: a guess at F1's, a few seconds; tune by feel.
const FW_GRIP = 0.04;
const FW_HIT = 7;
const FW_OFF = 18;
const FW_FIX = 3;
// Cutting a track: a trip off that saves this many seconds is a shortcut, and a position taken on
// it is owed back within this many corners. It's judged LIFT m after rejoining, so lifting until
// the time's given back costs nothing.
const CUT = 0.3;
const LIFT = 200;
const GIVE_CORNERS = 3;
// A time penalty for causing a severe collision (a hit costing the car over DENT m/s): 5 s, or
// 10 s if the other car punctured or was put out. Minor contact is a racing incident.
const FOUL = 5000;
const LIMP_BRAKE = 6;
// The worst grip the corner profiles go down to (track.ts).
const MOST_WORN = 0.55;
// The VSC: every car held to VSC_V for VSC_LAPS of a lap. The Safety Car drives at SC_PACE of the
// corner speeds, up to SC_TOP, and comes in at the first pit entry after three quarters of a lap. Under either a
// stop costs about this share of one, the field being slow.
const VSC_V = 40;
const VSC_LAPS = 0.6;
const SC_PACE = 0.7;
const SC_TOP = 50;
// Its speed down the pit lane and while it waits for the leader, how close behind counts as
// picked up, the delta the field catches it at, and the laps it'll wait.
const SC_JOIN = 22;
const SC_WAIT = 18;
const SC_PICK = 60;
const CATCH_V = 65;
const SC_LOST = 2;
// With the Safety Car in this lap the leader drops SC_BUFFER m further back from it than it follows
// (F1 lets it, within ten car lengths); the rest stay bunched up behind, as in F1, where a restart
// is a tight queue and not a stretched one. The leader then decides when to go: a computer one, GO_BASE m
// before the line and GO_AGG more for each point of aggression, as it's down the pit lane.
const SC_BUFFER = 30;
const GO_BASE = 60;
const GO_AGG = 2.5;
const SC_STOP = 0.45;
const VSC_STOP = 0.6;
// The slowest a blue flag holds a car to, and how long its closing speed is averaged over (see
// the blue flags below).
const BLUE_V = 20;
const CLOSE_T = 2;
// Under the Safety Car, lapped cars are waved through from half a lap behind it, with more than
// UNLAP_LAPS to go, at UNLAP_PACE of the corner speeds, and back in the queue once within
// REJOIN m of its tail. ponytail: should one never get back, it rejoins where it is after
// UNLAP_MAX laps behind the Safety Car.
const UNLAP_LAPS = 3;
const UNLAP_PACE = 1;
const REJOIN = 150;
const UNLAP_MAX = 4;
export type Racer = {
  // Driver index into the level's roster: 0 is you, and id >> 1 is the team (and its box).
  id: number;
  car: Car;
  lap: Lap;
  // Laps completed, race distance in metres (negative on the grid), and the best clean lap.
  laps: number;
  dist: number;
  p: number;
  best: number;
  life: number;
  // The compound on the car, the one going on at the stop (null until the team picks), and
  // every set run so far and the lap each went on, for the results, and the lap the set on the
  // car went on.
  tyre: Tyre;
  fit: Tyre | null;
  stints: Tyre[];
  sets: number[];
  set: number;
  // Seconds left at the box, whether this visit's stop is done, and whether in the lane now.
  stop: number;
  served: boolean;
  pit: boolean;
  // Computer cars (and you, while the team drives you down the pit lane): share of the corner
  // limit they drive to, the laps they stop at the end of and the set for each stint, whether on
  // the way in, when they react to the lights, and how far off their line they are to overtake,
  // held until laneT (race ms) so they don't weave.
  pace: number;
  stops: number[];
  plan: Tyre[];
  pitting: boolean;
  launch: number;
  lane: number;
  laneT: number;
  // Race time at the flag; the last checkpoint passed and when; seconds facing the wrong way.
  finish: number | null;
  cp: number;
  cpT: number;
  wrong: number;
  // Track limits: excursions so far, whether off now, time still to serve (ms; added at the flag
  // if not at a stop), time served at the box, and the last contact with another car, which
  // excuses the next excursion for a second.
  strikes: number;
  off: boolean;
  penalty: number;
  paid: number;
  touchT: number;
  // When a car last caused a collision (so one contact is one penalty), and its front wing: 1 whole,
  // 0 gone (a hit from behind breaks it, a stop fits a new one).
  foulT: number;
  frontWing: number;
  // A trip off the track (see cutting): where it began, when, who was ahead, and where it's judged;
  // and a place taken off it that's owed back: whose, until what distance, and from when.
  cut: { from: number; t: number; ahead: number[]; until: number } | null;
  owe: { id: number; until: number; t: number } | null;
  // 2026 power: whether the wings are flat (Straight Mode); the battery (MJ), what it's harvested
  // this lap, and whether it's super clipping; Overtake Mode for the zone it was last eligible in
  // (null, ready, or on) and the lap its harvest bonus is for.
  straight: boolean;
  charge: number;
  harvested: number;
  clipping: boolean;
  // The recharge switch: deploy only in the zones, Overtake and Boost, and harvest more.
  recharge: boolean;
  ot: null | "ready" | "on";
  otZone: number;
  bonusLap: number;
  // Computer cars: this lap's form (FORM), the chance of overcooking each corner, the corner
  // they'll overcook (-1 none) and the last corner they rolled for.
  form: number;
  slip: number;
  mistake: number;
  rolled: number;
  // Turning a spun car round (see turnRound): since when, whether it has pulled out, and backing
  // up or not, since when.
  spun?: { since: number; going: boolean; back: boolean; t: number; way: number };
  // A pass in progress into the braking zone it's rolled for, pressed on with (see aiInput).
  commit: boolean;
  zoned: boolean;
  // Defending: the lane (offset from the line) moved to, or 0, and the lap and corner the one
  // move before it was decided on; the lap of the last move made.
  defend: number;
  defendAt: number;
  covered: number;
  // Your steering assist: off until the corner you are in, or steered into braking for, is done.
  assistOff: boolean;
  // In another car's wake: the top speed its tow adds and the share of grip its dirty air takes.
  tow: number;
  dirty: number;
  // What the steering asked of the grip last frame, over 1 at the limit (track.ts step): the
  // tyres' squeal.
  slide: number;
  // You: whether the team has already called you in on these tyres, and whether you've asked to
  // box while it drives you (see teamDriving); on auto drive, that you've called a stop off.
  boxCall: boolean;
  box: boolean;
  stay: boolean;
  // You and the pit wall: the best plan of each shape from the last look, cheapest first; the
  // compounds of the plan you've chosen (null: the team's best); the better one it's suggesting;
  // the lap you've said stay out until, and the lap you've asked to box on; and the stop lap the
  // radio's last told you about.
  options: Plan[];
  // Your three plans' edits (null: the engineer's), and the one in force when you've picked it: the
  // wall keeps to it to the letter (see lockPlan).
  slots: (Custom | null)[];
  slot: number;
  custom: Custom | null;
  choice: Tyre[] | null;
  // The set you've picked for your next stop, over any the team has out.
  own: Tyre | null;
  offer: Plan | null;
  hold: number;
  asked: number;
  told: number;
  // You: whether the team has driven any of this lap, so it can't be your record.
  teamLap: boolean;
  // In the lane with no stop planned on this visit: a computer car that strayed in, or any car
  // after the flag. It drives straight through in the fast lane.
  through: boolean;
  // Each tyre's temperature (degrees), in CORNERS' order, and whether your engineer has called
  // them hot since they last came back into the window.
  temps: number[];
  hotCall: boolean;
  // Each tyre's life, in CORNERS' order: `life` is their average.
  wear: number[];
  // The rear wing on the car, and the one going on at the next stop.
  wing: number;
  nextWing: number;
  // Incidents (see race.incidents): why the car's out of the race (null while it's running) and
  // whether its wreck is still out there; how far into the race (m) its mechanical failure comes
  // (Infinity for none) and what fails; lasting damage, a share off its grip and top speed; and a
  // puncture, and the wheel it's on (in CORNERS' order).
  out: string | null;
  wreck: boolean;
  failAt: number;
  fault: string;
  damage: number;
  puncture: boolean;
  flat: number;
  // Queued behind the Safety Car until it crosses the line at the restart, or lapped and waved
  // through to the back of the queue; the top speed a Safety Car, VSC or blue flag holds it to;
  // the blue flag: 0, or the side (+1 right of the faster car) to move over to; and how fast the
  // car a lap up behind is closing (m/s, averaged).
  held: boolean;
  unlap: boolean;
  // Waved past by a Safety Car that picked it up before the leader, round to the queue's back.
  waved: boolean;
  cap: number;
  blue: number;
  close: number;
};

// Race Control and your team radio, queued for the HUD. Chatter goes unsaid if it's waited
// CHATTER ms behind other messages (`at` is when it was queued).
export type Msg = {
  kind: "limits" | "flag" | "penalty" | "fastest" | "radio" | "sc" | "out";
  id: number;
  text: string;
  at?: number;
  chatter?: boolean;
  // Jumps the queue ahead of anything not urgent.
  urgent?: boolean;
};
export const CHATTER = 4000;

export type Race = {
  track: Track;
  level: Level;
  laps: number;
  racers: Racer[];
  // Each team's car (see drawCars), for the weekend, and the grid as driver ids front to back.
  cars: number[];
  grid: number[];
  // Milliseconds since the lights went out, and the first car's time at each checkpoint.
  t: number;
  cps: number[];
  done: boolean;
  msgs: Msg[];
  // Every radio call to you, with your lap, for the pit wall's log.
  log: { lap: number; text: string }[];
  fastest: { id: number; ms: number } | null;
  // The quickest clean time through each sector by anyone, 0 until someone sets one.
  sectors: number[];
  // When any car last crossed each Overtake Mode detection line.
  crossed: number[];
  // Whether computer cars make mistakes (off for the strategy check), and the dice.
  slips: boolean;
  rand: () => number;
  // Whether cars fail, crash out and puncture (the game's races; not qualifying or the checks).
  incidents: boolean;
  // A Safety Car or VSC: which, when a VSC ends, and whether it's ending (the Safety Car is in
  // this lap); and the Safety Car itself while it's on track, with how far it's driven.
  // A VSC or Safety Car: when a VSC ends, whether it's ending, whether lapped cars have been
  // waved through, and the handover call held for you while you were boxing (see handover).
  neutral: {
    kind: "sc" | "vsc";
    end: number;
    ending: boolean;
    wave: boolean;
    owed?: string;
  } | null;
  // It leaves down the pit lane ("out"), is on track (null) until it comes back in ("in"), and
  // has caught the leader once they're queued behind it; `run` counts from then, `out` from
  // when it left.
  sc: {
    car: Car;
    p: number;
    run: number;
    driven: number;
    lane: "out" | "in" | null;
    caught: boolean;
  } | null;
  // What your engineer last said, so it's said once (see engineer).
  eng: Engineer;
  // Full qualifying (see newSession), or null, and the grip the track's rubbered in by.
  session: Session | null;
  rubber: number;
  // Your car simulated: the team drives it, with a computer car's edge.
  sim?: boolean;
  // Auto drive: you've given the team your car for the race, until you take it back (see toggleAuto).
  auto?: boolean;
  // The team handing your car back: Infinity while it drives, then the countdown's ms (see HAND).
  hand: number;
  // Who drives each car (see REAL).
  seats: number[];
  // The weekend's weather, or null for a dry race with none to run; your team's read of it as the
  // HUD shows it; the rain call last made, and the computer cars still to re-plan at the line, a few
  // a frame, the wet search being the bigger.
  weather: Weather | null;
  outlook: Outlook | null;
  rainCall: number;
  planning: Racer[];
  // Whether the track's too wet for Overtake Mode, as Race Control has it.
  otOff: boolean;
  // A quick-qualifying lap that shares the first's weather rather than run it.
  passenger?: boolean;
};

// The coming laps: each one's water in your team's read, and the chance of rain in the next few.
export type Outlook = { lap: number; water: number[]; chance: number; next: number };
export function newRace(
  track: Track,
  grid: number[],
  rand = Math.random,
  tyre: Tyre = "medium",
  lv: Level = "intermediate",
  laps = SPRINT,
  incidents = false,
  cars = drawCars(lv, rand),
  seats = [...Array(grid.length).keys()],
  weather: Weather | null = null,
  form: number[] = [],
): Race {
  // Computer paces spread across the level's range by pace rating, and mistakes around its rate
  // by awareness, from half for the most aware to one and a half for the least. Everyone lines up
  // in `grid`'s order.
  const { pace, slip } = LEVELS[lv];
  const roster = seats.slice(0, carsIn(seats)).map((k) => LEVELS[lv].drivers[k]!);
  const drivers = roster.map((d, id) => ({ ...d, pace: d.pace + (form[seats[id]!] ?? 0) }));
  const { HALF, LENGTH, atDist, dirAt, pointAt, ZONES } = track;
  // Every team reads the weather its own way, so with rain about they plan apart.
  const planFor = (water: number[] | null) => {
    const options = strategies(laps, track, water);
    return options.filter((o) => o.cost <= options[0]!.cost + CALL[lv]);
  };
  const close = planFor(null);
  const reads = new Map<number, Plan[]>();
  const closeFor = (id: number) => {
    if (!weather || (!weather.cells.length && !weather.any)) return close;
    const team = id >> 1;
    if (!reads.has(team)) {
      const lap = (LENGTH * 1000) / 55;
      reads.set(team, planFor(forecast(weather, lap, laps, team + 1, MISREAD[lv])));
    }
    return reads.get(team)!;
  };
  // Over the listed computer drivers' ratings, not this field's, so a career's ratings mean what
  // they do in season 1; past either end counts as that end.
  const spread = (k: "pace" | "aware", id: number) => {
    const xs = listed(lv)
      .slice(1)
      .map((d) => d[k]);
    const [lo, hi] = [Math.min(...xs), Math.max(...xs)];
    return Math.min(1, Math.max(0, (drivers[id]![k] - lo) / (hi - lo)));
  };
  const racers = roster.map((_, id): Racer => {
    // Too short a race for a stop (qualifying), and you, plan nothing here. You run the car as
    // tuned until the grid screen sets your wing.
    const from = id ? closeFor(id) : close;
    const strat = (id && from[Math.floor(rand() * from.length)]) || { at: [], tyres: [tyre] };
    const s = grid.indexOf(id);
    const m = gridAt(s);
    const [x, y] = pointAt(m, (s % 2 ? 1 : -1) * (HALF[atDist(m)]! / 2.5));
    const planned = strat.tyres;
    const on = planned[0]!;
    return {
      id,
      car: { x, y, h: dirAt((m + LENGTH) / LENGTH), v: 0 },
      lap: newLap(),
      laps: 0,
      dist: m,
      p: (m + LENGTH) / LENGTH,
      best: 0,
      life: 1,
      tyre: on,
      fit: null,
      stints: [on],
      sets: [0],
      set: 0,
      stop: 0,
      served: false,
      pit: false,
      pace:
        id === 0
          ? pace[0]
          : (pace[1] + (pace[0] - pace[1]) * spread("pace", id)) * titled(drivers[id]!.titles),
      stops: strat.at,
      plan: planned,
      pitting: false,
      launch: 180 + rand() * 140,
      lane: 0,
      laneT: 0,
      finish: null,
      cp: -1,
      cpT: 0,
      wrong: 0,
      strikes: 0,
      off: false,
      penalty: 0,
      paid: 0,
      touchT: -Infinity,
      foulT: -Infinity,
      frontWing: 1,
      cut: null,
      owe: null,
      straight: false,
      charge: CAP,
      harvested: 0,
      recharge: false,
      clipping: false,
      ot: null,
      otZone: 0,
      bonusLap: -1,
      slip: slip * (1.5 - spread("aware", id)),
      form: id ? 1 + FORM * (2 * rand() - 1) : 1,
      mistake: -1,
      rolled: -1,
      commit: false,
      zoned: false,
      defend: 0,
      defendAt: -1,
      covered: -1,
      assistOff: false,
      tow: 0,
      dirty: 0,
      slide: 0,
      boxCall: false,
      stay: false,
      options: [],
      slots: [null, null, null],
      slot: -1,
      custom: null,
      choice: null,
      own: null,
      offer: null,
      hold: 0,
      asked: 0,
      told: 0,
      teamLap: false,
      box: false,
      through: false,
      temps: [LOW_T, LOW_T, LOW_T, LOW_T],
      hotCall: false,
      wear: [1, 1, 1, 1],
      wing: id ? aiWing(track, lv, id) : 3,
      nextWing: id ? aiWing(track, lv, id) : 3,
      out: null,
      wreck: false,
      failAt: Infinity,
      fault: "",
      damage: 0,
      puncture: false,
      flat: 0,
      held: false,
      unlap: false,
      waved: false,
      cap: Infinity,
      blue: 0,
      close: 0,
    };
  });
  for (const r of racers) r.lap.start = 0;
  // About one car in twenty-five breaks down, somewhere in the race.
  if (incidents)
    for (const r of racers)
      if (rand() < FAIL) {
        r.failAt = (0.1 + 0.9 * rand()) * laps * LENGTH;
        r.fault = FAULTS[Math.floor(rand() * FAULTS.length)]!;
      }
  return {
    track,
    level: lv,
    laps,
    racers,
    cars,
    grid,
    t: 0,
    cps: [],
    done: false,
    msgs: [],
    log: [],
    fastest: null,
    sectors: [0, 0, 0],
    crossed: ZONES.map(() => -Infinity),
    slips: true,
    rand,
    incidents,
    neutral: null,
    sc: null,
    session: null,
    rubber: 0,
    hand: 0,
    seats,
    weather,
    outlook: null,
    rainCall: -1,
    planning: [],
    otOff: false,
    eng: {
      next: 0,
      pos: 0,
      seen: 0,
      since: 0,
      near: [],
      back: -1,
      slow: 0,
      spun: false,
      worn: 0,
      stopped: -1,
      owed: 0,
      touch: 0,
      blue: -1,
      hurt: 0,
      gaps: {},
      gapLap: 0,
    },
  };
}

// A computer driver: aims down its line (between the centreline and the racing line, by level),
// brakes to its share of the corner limit, pulls out to pass a slower car ahead, and on its stop
// lap follows the pit lane, turning into its box and back out.
export function aiInput(r: Racer, race: Race): Input {
  const { car } = r;
  const { BOXES, CORNERS, HALF, LENGTH, PIT_FROM, PIT_IN, PIT_SIDE, PIT_TO, RACING } = race.track;
  const { ahead: fwd, atDist, lateral, limitAt, pitOffset, pointAt, signed } = race.track;
  if (race.t < r.launch) return { gas: false, brake: false, steer: 0 };
  const s = signed(r.p);
  // Broken down, and not limping to the box: coast off the tarmac on the nearer side (away from
  // the pit wall along the pit straight) and stop there, short of a close wall.
  if (r.dist >= r.failAt && !r.pitting && !r.stops.includes(r.laps + 1)) {
    const { PIT_OUT, RUNOFF } = race.track;
    const now = lateral(car.x, car.y, r.p);
    const side = s > PIT_IN - 50 && s < PIT_OUT + 50 ? -PIT_SIDE : Math.sign(now) || 1;
    const off = Math.min(6, RUNOFF - 1.5);
    const far = r.p * LENGTH + 10 + car.v * 0.25;
    const steer = aim(car, pointAt(far, side * (HALF[atDist(far)]! + off)));
    return {
      gas: false,
      brake: Math.abs(now) > HALF[atDist(r.p * LENGTH)]! + Math.min(2, off - 1),
      steer,
    };
  }
  // Spun: the nose well off the way the track goes.
  const e = race.track.dirAt(r.p) - car.h;
  const astray = Math.atan2(Math.sin(e), Math.cos(e));
  const spun = Math.abs(car.v) < 10 || Math.abs(car.slip ?? 0) > 0.8;
  // Or stopped off the tarmac at an angle, nose to a wall, where there's no steering out forwards.
  const walled =
    Math.abs(car.v) < 1 &&
    Math.abs(astray) > 0.5 &&
    Math.abs(lateral(car.x, car.y, r.p)) > HALF[atDist(r.p * LENGTH)]!;
  if (!r.pit && (r.spun ? Math.abs(astray) > 0.5 : (Math.abs(astray) > 1.2 && spun) || walled))
    return turnRound(r, race, astray);
  r.spun = undefined;
  const look = r.p * LENGTH + 10 + Math.abs(car.v) * 0.25;
  const i = atDist(look);
  const g = carGrip(race, r);
  const m = r.p * LENGTH;
  const { line, slip } = LEVELS[race.level];
  // Mistakes: rolled once per braking zone, likelier on worn tyres. A mistake drives into the
  // corner on grip the car doesn't have and no margin, so it runs wide or cuts.
  const k = CORNERS.findIndex((c) => fwd(c.turnIn - 250, m) < 50);
  const fresh = k >= 0 && r.rolled !== k;
  if (fresh) {
    r.rolled = k;
    // Nobody overcooks one under a Safety Car or VSC.
    // Nor does the team, driving yours.
    const risk = race.slips && r.slip > 0 && r.cap === Infinity && r.id > 0;
    const wet = WET_SLIP * waterUnder(race, r) * r.slip;
    r.mistake = risk && race.rand() < r.slip + 0.08 * (1 - r.life) + wet ? k : -1;
  }
  if (r.mistake >= 0 && fwd(CORNERS[r.mistake]!.at, m) < 200) r.mistake = -1;
  const at = atDist(m + 5);
  const wetNow = !!race.weather?.any;
  // How far ahead on track another car is (behind, less than 0), so cars a lap apart are traffic
  // to each other too.
  const gap = (o: Racer) => {
    const d = fwd(m, o.p * LENGTH);
    return d > LENGTH / 2 ? d - LENGTH : d;
  };
  // The profiles stop at TOP, so a car the 2026 power has taken past it looks down the road for
  // the first point under TOP and brakes for that in time; with none in sight, flat out.
  // Off the pace, grip stops counting at the worn tyres' floor in the dry: the out-lap's pace was
  // tuned on it. Only the wet goes lower.
  const floor = wetNow ? 0 : MOST_WORN;
  const gp = Math.max(floor, g * (r.mistake >= 0 ? 1.08 : r.pace * r.form));
  const paced = Math.max(floor, g * r.pace * r.form);
  let want = limitAt(at, gp, line);
  if (r.finish !== null) want = 0.8 * Math.min(want, TOP);
  else if (want >= TOP) {
    want = Infinity;
    for (let d = 10; d <= 400; d += 10) {
      const l = limitAt(atDist(m + 5 + d), gp, line);
      if (l >= TOP) continue;
      want = Math.sqrt(l * l + 2 * gp * brakeAt(l) * d);
      break;
    }
  }
  // In the wet the grip changes round the lap, so the profile for the grip here says nothing of a
  // corner in wetter water up ahead: look down the road and brake for it on that grip.
  if (wetNow && r.finish === null)
    for (let d = 20; d <= 300; d += 20) {
      const j = atDist(m + 5 + d);
      const gj = (gripAhead(race, r, j) * gp) / g;
      const l = limitAt(j, gj, line);
      if (l < TOP) want = Math.min(want, Math.sqrt(l * l + 2 * gj * brakeAt(l) * d));
    }

  // Where a car is across the track from this level's line. Cars on a line that swings across
  // the track, through a chicane, keep their offsets from it, so traffic is judged in these.
  const off = (o: Racer) => lateral(o.car.x, o.car.y, o.p) - line * RACING[atDist(o.p * LENGTH)]!;
  // A car in a lane (an offset) up to `to` m ahead, or from `from` m back (and a second further
  // for each m/s it's closing at), overlapping a car there: the rearmost, so from 0 the nearest.
  const ahead = (lane: number, from: number, to = 30) =>
    race.racers
      .filter((o) => {
        const ds = gap(o);
        const back = from < 0 ? from - Math.max(0, o.car.v - car.v) : from;
        return (
          o !== r &&
          !o.out &&
          ds > back &&
          ds < to &&
          Math.abs(off(o) - lane) < 2 * CAR_HALF_WIDTH + 0.2
        );
      })
      .sort((a, b) => gap(a) - gap(b))[0];
  const now = lateral(car.x, car.y, r.p);
  const mine = off(r);
  // A braking zone's coming, from 150 m before turn-in to just past it: no one pulls out for
  // a pass, and one in progress is given up for the line, unless the driver presses on. That's
  // rolled on the way into the zone by aggression, and only for a car that's level with the one it's passing
  // (up to a car's length ahead of it), never one still behind. ponytail: the lane it's in stays
  // whichever side that is, and the roll's a hash of driver, corner and lap, not race.rand, so
  // it leaves a seeded race's dice alone.
  const zone = CORNERS.findIndex((c) => {
    const d = fwd(m, c.turnIn);
    // Qualifying and practice have no tow to sit in, and give a pass up sooner.
    return d < (race.session ? 250 : 150) || d > LENGTH - 30;
  });
  const inZone = zone >= 0;
  const entering = inZone && !r.zoned;
  r.zoned = inZone;
  if (!inZone) r.commit = false;
  else if (entering) {
    const level = (o: Racer) =>
      o !== r &&
      !o.out &&
      gap(o) < 2 * CAR_HALF_LENGTH &&
      gap(o) > -4 * CAR_HALF_LENGTH &&
      Math.abs(off(o) - mine) < 2 * SPACE;
    const roll =
      ((Math.imul(r.id + 1, 2654435761) ^
        Math.imul(zone + 1, 40503) ^
        Math.imul(r.laps + 1, 9973)) >>>
        0) %
      100;
    r.commit =
      !!r.lane &&
      !r.unlap &&
      !race.sc &&
      race.racers.some(level) &&
      roll < driver(race, r.id).aggression + PRESS_NERVE;
  }
  // Defending, as F1 allows it: one move on the straight (and on only one straight a lap), to the
  // side a car close behind for the same place has pulled out to, never across one already
  // alongside (which gets a car's width below), and never under braking: back to the line before
  // the corner.
  const racing =
    race.laps > 1 && !race.session && !race.neutral && !r.held && !r.pitting && !r.blue;
  if (!racing || inZone || r.lane || r.finish !== null) r.defend = 0;
  else {
    const next = CORNERS.findIndex((c) => c.turnIn > m);
    // The lap of the corner ahead, so the straight across the line is one straight.
    const lap = r.laps + (next < 0 ? 1 : 0);
    const key = lap * 100 + Math.max(0, next);
    if (key !== r.defendAt) {
      r.defend = 0;
      const threat = race.racers.find((o) => {
        if (r.covered === lap) return false;
        const d = gap(o);
        return (
          o !== r &&
          !o.out &&
          !o.pit &&
          !o.unlap &&
          Math.abs(o.dist - r.dist) < LENGTH / 2 &&
          d > -THREAT &&
          d < -2 * CAR_HALF_LENGTH &&
          Math.abs(off(o) - mine) > CAR_HALF_WIDTH
        );
      });
      if (threat) {
        const roll =
          ((Math.imul(r.id + 7, 2246822519) ^ Math.imul(key + 1, 3266489917)) >>> 0) % 100;
        r.defendAt = key;
        if (roll < driver(race, r.id).aggression + COVER_NERVE)
          [r.defend, r.covered] = [Math.max(-SPACE, Math.min(SPACE, off(threat))), lap];
      }
    }
  }
  // Lanes are offsets from the line, kept on the tarmac.
  const room = HALF[i]! - 1.5;
  const base = line * RACING[i]!;
  const lat = (l: number) => Math.max(-room, Math.min(room, base + l));
  let to: number;
  if (r.pitting) {
    // Into the lane: brake for the limiter as late as for a corner, and stop short of anyone in
    // the way rather than go through them. Along the boxes, turn into the working lane for its
    // own box and back out after the stop.
    const brake = g * brakeAt(PIT_V);
    if (s < PIT_TO)
      want = Math.min(want, Math.sqrt(PIT_V ** 2 + 2 * brake * Math.max(0, PIT_IN + 40 - s)));
    const block = ahead(mine, 0);
    if (block && block.car.v < car.v)
      want = Math.min(want, block.car.v + Math.sqrt(16 * Math.max(0, gap(block) - 7)));
    // And for its box from the way in: a first box can be only metres past where the lane's out.
    const box = BOXES[r.id >> 1]!.s;
    if (!r.served && !r.through && Math.abs(box - s) < 60)
      want = Math.min(want, Math.sqrt(2 * BOX_BRAKE * Math.max(0, toBox(BOXES[r.id >> 1]!, car))));
    // In once the point it aims at is past the box before, so it's straight by the box and a car
    // waiting for its teammate's stop is out of the fast lane; out within 6 m.
    const k = r.through
      ? 0
      : r.served
        ? 1 - (s - box) / 6
        : (Math.max(s + look - m, PIT_FROM) - box + 21) / 10;
    // The working lane only counts as far as the lane has opened: a first box is close to where
    // the lane starts, and aiming for it before then is off the tarmac.
    const open = Math.abs(pitOffset(i)) / (HALF[i]! + 8);
    to = pitOffset(i) + PIT_SIDE * WORK * Math.max(0, Math.min(1, k)) * open;
    // No unsafe release: at the box until nothing's coming down the fast lane from 20 m back.
    const fast = (o: Racer) => Math.abs(lateral(o.car.x, o.car.y, o.p) - pitOffset(i)) < 2.5;
    const traffic = race.racers.some(
      (o) => o !== r && !o.out && o.pit && o.car.v > 2 && fast(o) && gap(o) > -20 && gap(o) < 4,
    );
    if (r.served && s - box < 3 && traffic) want = 0;
  } else {
    // Off the line the corners are tighter than the line's speeds, so a driver who never makes
    // a mistake only pulls out with no corner coming, and is back on the line for the next. Under
    // the Safety Car nobody pulls out but the lapped cars waved through, past anything but each
    // other, and kept off the Safety Car's line while near it.
    // A car waved past goes by the Safety Car only, not the cars it comes across.
    const clear =
      !r.waved &&
      (r.unlap ||
        (!r.held &&
          (!inZone || r.commit) &&
          (slip > 0 || limitAt(at, paced, line) > car.v + PASS)));
    if (!clear) r.lane = 0;
    const sc = race.sc && !race.sc.lane && r.unlap ? fwd(m, race.sc.p * LENGTH) : Infinity;
    const bySc = sc < 150 || (sc < LENGTH && sc > LENGTH - 30);
    if (bySc && !r.lane) r.lane = SPACE;
    // On a straight, in behind the car ahead and with it should it move over, for its tow; back
    // to the line for a braking zone.
    const racingOn =
      !inZone &&
      !r.held &&
      !r.waved &&
      !race.neutral &&
      !race.session &&
      r.finish === null &&
      onStraight(race.track, at, paced, line, car.v);
    const tow = racingOn && !r.blue && !r.defend ? towCar(race, r) : undefined;
    // Sat in the tow until close enough to pull out and go by: from further back it'd only lose
    // the tow and have to drop in behind again.
    const block = ahead(tow && !r.lane ? off(tow) : lat(r.lane) - base, 0, PULL);
    if (block && block.car.v < car.v + 1 && !(r.unlap && block.unlap)) {
      // A blue-flagged car is passed whatever's coming.
      const free =
        clear || (block.blue && !r.held)
          ? [SPACE, -SPACE, 0].find((l) => !ahead(lat(l) - base, -8))
          : undefined;
      if (free !== undefined && race.t > r.laneT) [r.lane, r.laneT] = [free, race.t + 2000];
    } else if (r.lane && race.t > r.laneT && !bySc && !r.commit && !ahead(lat(0) - base, -10))
      // Not back into the tow with the pass still to do.
      if (!tow || gap(tow) > PULL) r.lane = 0;
    // Shown the blue flag, over to the side away from the faster car.
    to = lat(r.blue ? r.blue * SPACE : r.lane || r.defend);
    // Further in from the edge than a lane, as it's only after the wake, which is wide.
    if (tow && !r.lane)
      to = Math.max(1 - room, Math.min(room - 1, lateral(tow.car.x, tow.car.y, tow.p)));
    // Behind a car where it is now, at a safe distance: looking far enough ahead to stop for a
    // queue at a hairpin.
    // Not pulled out to pass, also behind whatever's where it's steering, and in a tow on the line
    // it'll be back on: cutting back across, a slow car there would be on it too late.
    for (const lane of tow && !r.lane ? [mine, to - base, 0] : [mine]) {
      const front = ahead(lane, 0, 120);
      if (!front) continue;
      const held = behind(front.car.v, gap(front), g);
      if (race.session && held < want) impeding(race, r, front, gap(front));
      want = Math.min(want, held);
    }
  }
  let held = false;
  if (r.pitting) {
    // In the lane, don't turn into a car alongside: hold the line until one of you is clear. A
    // car heading for the pit entry (before the line) has the line over any car it leads, or one
    // tucked in on its right shuts it out; rejoining after the line it doesn't, or the cars
    // rejoining together all squeeze onto one line and lean on each other to a stop.
    held = race.racers.some((o) => {
      const d = lateral(o.car.x, o.car.y, o.p) - now;
      const ds = gap(o);
      return (
        o !== r &&
        !o.out &&
        Math.abs(ds) < 6 &&
        !(s < 0 && ds < 0) &&
        d * (to - now) > 0 &&
        Math.abs(d) < 3
      );
    });
    if (held) to = now;
  } else
    // On track, a car's width for any car alongside, moving over to make it. With no room on its
    // side, the car further back lifts and drops in behind; the one ahead keeps what room it can.
    for (const o of race.racers) {
      const ds = gap(o);
      const lo = off(o) + base;
      if (o === r || o.out || Math.abs(ds) > 2 * CAR_HALF_LENGTH + 1 || Math.abs(to - lo) >= SPACE)
        continue;
      held = true;
      const side = Math.sign(mine - off(o)) || 1;
      to = Math.max(-room, Math.min(room, lo + side * SPACE));
      if (Math.abs(to - lo) < SPACE - 0.1 && ds > 0) want = Math.min(want, o.car.v - 2);
    }
  // A wreck ahead, or a car stopped on track (one that never left the grid, say): round it on the
  // side with more room, whatever's coming.
  if (!r.pitting)
    for (const o of race.racers) {
      // One spinning or turning round is as good as stopped, whatever its speed reads.
      const spun = !!o.spun || o.car.yaw !== undefined;
      const stopped = o !== r && !o.out && !o.pit && (o.car.v < 1 || spun) && !r.held && car.v > 5;
      const d = fwd(m, o.p * LENGTH);
      if (!(o.wreck || stopped) || d > 150) continue;
      const lo = lateral(o.car.x, o.car.y, o.p);
      // A car across the track takes more of it.
      const across = Math.abs(Math.sin(o.car.h - race.track.dirAt(o.p)));
      const room = SPACE + (CAR_HALF_LENGTH - CAR_HALF_WIDTH) * across;
      if (Math.abs(to - lo) < room) to = lo + (lo > 0 ? -1 : 1) * room;
      // And slowing for a spun one until clear of it to the side.
      if (spun && Math.abs(now - lo) < room - 1) want = Math.min(want, behind(0, d, g));
    }
  // Held off the line, a legend backs off to the centreline's speed rather than run wide.
  if (held && !slip) want = Math.min(want, limitAt(at, paced));
  // Giving a place back: easing off until its car's through.
  const owed = r.owe && race.racers.find((o) => o.id === r.owe!.id);
  if (owed && gap(owed) < 0) want = Math.min(want, owed.car.v - 3);
  want = Math.min(want, r.cap);

  // Energy, for the computer's cars (yours is yours): with a rival within a second ahead it Boosts
  // while the battery's over half.
  // ponytail: a gap in metres at race speed, not the timing gap. No recharge rule for them: on
  // their own it cost lap time and put the field's tuned pace out.
  const boost =
    r.id !== 0 &&
    race.laps > 1 &&
    !race.session &&
    r.charge > CAP / 2 &&
    // To attack, not to hold off a car behind.
    race.racers.some((o) => o !== r && !o.out && !o.pit && gap(o) > 0 && gap(o) < car.v);

  const over = car.v > want;
  return {
    gas: !over,
    brake: over && car.v > want + 1,
    steer: aim(car, pointAt(look, to)),
    ot: true,
    boost,
  };
}

// A spun car stops, waits for a gap in the traffic coming (a shorter one the longer it's waited),
// then turns round under full lock, backing up when something's in the way. `off` is how far the
// nose is from the way the track goes, positive with the track to its right.
function turnRound(r: Racer, race: Race, off: number): Input {
  const { LENGTH, ahead, lateral } = race.track;
  const { car } = r;
  const s = (r.spun ??= { since: race.t, going: false, back: false, t: race.t, way: 0 });
  // Still sliding: brake, steering into it.
  // Each pedal brakes against one way of rolling, and drives the other once stopped.
  if (Math.abs(car.v) > 10)
    return { gas: car.v < 0, brake: car.v > 0, steer: -Math.sign(car.slip ?? 0) };
  if (!s.going) {
    const secs = Math.max(1, 3 - (race.t - s.since) / 10000);
    const coming = race.racers.some(
      (o) =>
        o !== r &&
        !o.out &&
        !o.pit &&
        o.car.v > 5 &&
        ahead(o.p * LENGTH, r.p * LENGTH) < 10 + o.car.v * secs,
    );
    if (coming || Math.abs(car.v) > 0.5) return { gas: car.v < -0.5, brake: car.v > 0.5, steer: 0 };
    [s.going, s.t] = [true, race.t];
    // Facing nearly dead backwards, turn through the middle of the track.
    s.way = Math.sign(lateral(car.x, car.y, r.p)) || 1;
  }
  // Backs up after a second getting nowhere forwards, and for 1.5 s at most.
  if (!s.back && Math.abs(car.v) > 2) s.t = race.t;
  if (race.t - s.t > (s.back ? 1500 : 1000)) [s.back, s.t] = [!s.back, race.t];
  const way = Math.abs(off) < 2.6 ? Math.sign(off) : s.way;
  return s.back
    ? { gas: false, brake: car.v > -6, steer: -way }
    : { gas: car.v < 7, brake: false, steer: way };
}

// Qualifying: one flying lap each on fresh softs, from a rolling start RUN_UP m before the line
// at the centreline's speed there. Every car is alone in a race of its own, yours first, all ticked
// together so they start the lap at about the same moment. No stops, and mistakes still happen.
const RUN_UP = 500;
// Every car's run on the weekend's cars.
export function newQuali(
  track: Track,
  lv: Level,
  rand = Math.random,
  cars = drawCars(lv, rand),
  seats = realOf(lv),
  weather: Weather | null = null,
  form: number[] = [],
): Race[] {
  const { LENGTH, atDist, dirAt, limitAt, pointAt } = track;
  const m = -RUN_UP;
  const p = (m + LENGTH) / LENGTH;
  // The team fits what's quickest for the water, one weather for every car's lap, which the first
  // race runs.
  const tyre = weather ? quickest(meanWater(weather)) : "soft";
  const grid = gridOf(carsIn(seats));
  return grid.map((_, id) => {
    const race = newRace(track, grid, rand, "soft", lv, 1, false, cars, seats, weather, form);
    race.passenger = id > 0;
    const r = race.racers[id]!;
    const [x, y] = pointAt(m, 0);
    const water = weather ? meanWater(weather) : 0;
    const v = Math.min(TOP, limitAt(atDist(m), grip(1, tyre) * wetGrip(TYRES[tyre].kind, water)));
    Object.assign(r, {
      car: { x, y, h: dirAt(p), v },
      lap: { ...newLap(), p, halfway: true },
      dist: m,
      p,
      tyre,
      stints: [tyre],
      stops: [],
      plan: [tyre],
      launch: 0,
    });
    race.racers = [r];
    return race;
  });
}
// The classification: each car's lap (0 for none) and its sectors (0 for none, from its own
// race's), quickest first and no time last.
export const qualiOrder = (q: Race[]) =>
  q
    .map(({ racers: [r], sectors }) => ({ id: r!.id, best: r!.best, sectors }))
    .sort((a, b) => (a.best || Infinity) - (b.best || Infinity) || a.id - b.id);
// Your gap in seconds to the quickest car through the last checkpoint anyone else has reached,
// each timed from its own line crossing (checkpoint 0); negative when you're quicker. Null until
// there's one to compare.
export function qualiDelta([mine, ...rest]: Race[]) {
  const lap = (race: Race, k: number) => race.cps[k]! - race.cps[0]!;
  for (let k = mine!.cps.length - 1; k > 0; k--) {
    const theirs = rest.filter((race) => race.cps[k] !== undefined).map((race) => lap(race, k));
    if (theirs.length) return (lap(mine!, k) - Math.min(...theirs)) / 1000;
  }
  return null;
}

// Full qualifying, as the F1 games run it: Q1, Q2 and Q3 on the clock, the whole field on track
// together. Each segment's clock runs SEGMENTS average laps; the slowest go out after Q1 and Q2,
// leaving cutsOf through, and the grid is Q3's order, then Q2's and Q1's for those out. A lap
// counts only if it starts before the flag. Every car waits in its garage (out of the race as
// GARAGE, so nothing on track sees it), goes out on a set of softs from its SETS for the session,
// drives an out-lap at COOL of its pace, pushes, and back in at its box is in the garage again.
// The computer goes out at times planned per segment: its last run to push just before the flag,
// and an early one where a whole run (RUN average laps) fits before that; a new set each run while
// it has one. The track rubbers in, up to RUBBER more grip by the end of Q3. A car stopped on
// track brings the red flag: the clock stops, every car's back in its garage, and after RED ms
// the session goes on; the car that stopped is out for the segment, repaired for the next. Hold
// up a computer car's push lap on yours that isn't for IMPEDE s, within 30 m, and that's
// impeding: a warning, then each time DROP places on the grid.
export const SEGMENTS = [6, 5, 4];
export const cutsOf = (cars: number) => [(cars + 10) / 2, 10];
export const GARAGE = "Garage";
export const SETS = 5;
// With rain about, wet sets on top: four inters and three wets.
const WET_SETS: Tyre[] = ["inter", "inter", "inter", "inter", "wet", "wet", "wet"];
const COOL = 0.85;
const RUN = 3.1;
export const RUBBER = 0.015;
const RED = 10_000;
const IMPEDE = 1;
const DROP = 3;
export type Phase = "garage" | "out" | "push" | "in";
export type TyreSet = { tyre: Tyre; wear: number[]; used: boolean };
export type Session = {
  // The segment (0 for Q1), the clock (ms; under 0 after the flag), an average lap (ms), whether
  // it's running, between segments or over, and the red flag's ms still to run (0 for none).
  seg: number;
  left: number;
  lap: number;
  state: "running" | "break" | "done";
  red: number;
  // The cars in each segment so far, and in this one; by id, each car's phase, when (ms into the
  // segment) the computer goes out, its pace on a push lap, the sectors of the lap it's on, its
  // sets, the one on the car (-1 none) and the one you've picked for your next run.
  reached: number[][];
  in: number[];
  phase: Phase[];
  go: number[][];
  pace: number[];
  now: number[][];
  sets: TyreSet[][];
  on: number[];
  pick: number;
  // By segment and id, each car's best lap (0 for none) and that lap's sectors.
  best: number[][];
  sectors: number[][][];
  // Impeding: whether a push lap's lifting for you this frame, for how long (-1 once it's called,
  // until you're clear), the warning, and the places you drop on the grid.
  lifting: boolean;
  held: number;
  // Your speed as a share of the car's limit, smoothed over a couple of seconds: under SLOW you're
  // on a slow lap, whatever the timing says.
  effort: number;
  // Simulated: the team runs your car's session as the computer's. And the team driving your
  // out-lap, asked for (see toggleTeam) and handed back at the line.
  auto: boolean;
  team: boolean;
  warned: boolean;
  drop: number;
};
export const inGarage = (r: Racer) => r.out === GARAGE;
const pushing = (race: Race, r: Racer) => race.session!.phase[r.id] === "push";
// On a push lap for traffic and impeding: yours only while you're on the pace.
const SLOW = 0.85;
const onPush = (race: Race, r: Racer) =>
  pushing(race, r) && (r.id > 0 || race.session!.auto || race.session!.effort >= SLOW);
const lifeOf = (set: TyreSet) => set.wear.reduce((a, b) => a + b, 0) / set.wear.length;
// The set to go out on, of this compound if there's one: a new one while there's one left, else
// the one with the most life.
export const bestSet = (all: TyreSet[], tyre: Tyre = "soft") => {
  const sets = all.some((t) => t.tyre === tyre) ? tyre : all[0]!.tyre;
  const fresh = all.findIndex((t) => t.tyre === sets && !t.used);
  if (fresh >= 0) return fresh;
  return all.reduce(
    (k, t, i) => (t.tyre === sets && (k < 0 || lifeOf(t) > lifeOf(all[k]!)) ? i : k),
    -1,
  );
};
// The fastest compound for water this deep, softs for slicks: qualifying's for one lap.
const quickest = (water: number): Tyre => {
  const kind = bestKind(water);
  return kind === "slick" ? "soft" : kind;
};
// What a team would run on the next couple of laps, on its read of the weather.
const runTyre = (race: Race, id: number) => {
  const w = race.weather;
  if (!w || (!w.cells.length && !w.any)) return "soft";
  const read = forecast(w, lapMs(race), 2, (id >> 1) + 1, MISREAD[race.level]);
  return quickest(read.at(-1)!);
};
// About a lap on new softs on the racing line, from the track's speed limits. ponytail: they
// leave out the time a car takes to get up to them, so 4% on, as pole at Monza comes out.
const lapGuess = ({ CUM, PATH, limitAt }: Track) =>
  1040 * PATH.reduce((t, _, i) => t + (CUM[i + 1]! - CUM[i]!) / limitAt(i, grip(1, "soft"), 1), 0);
export function newSession(
  track: Track,
  lv: Level,
  rand = Math.random,
  cars = drawCars(lv, rand),
  auto = false,
  seats = realOf(lv),
  weather: Weather | null = null,
  form: number[] = [],
) {
  const race = newRace(
    track,
    gridOf(carsIn(seats)),
    rand,
    "soft",
    lv,
    1,
    true,
    cars,
    seats,
    weather,
    form,
  );
  const ids = race.racers.map((r) => r.id);
  const wet = !!weather && (weather.cells.length > 0 || weather.any);
  const allocation = [...Array<Tyre>(SETS).fill("soft"), ...(wet ? WET_SETS : [])];
  const lap = lapGuess(track);
  // Half a race's breakdowns, each somewhere in the session's dozen-odd laps, not on the first.
  for (const r of race.racers) r.failAt *= rand() < 0.5 ? 12 : Infinity;
  race.session = {
    seg: 0,
    left: SEGMENTS[0]! * lap,
    lap,
    state: "running",
    red: 0,
    reached: [ids],
    in: ids,
    phase: ids.map(() => "garage"),
    go: ids.map(() => []),
    pace: race.racers.map((r) => r.pace),
    now: ids.map(() => []),
    sets: ids.map(() => allocation.map((tyre) => ({ tyre, wear: [1, 1, 1, 1], used: false }))),
    on: ids.map(() => -1),
    pick: 0,
    best: SEGMENTS.map(() => ids.map(() => 0)),
    sectors: SEGMENTS.map(() => ids.map(() => [])),
    lifting: false,
    held: 0,
    effort: 1,
    auto,
    team: false,
    warned: false,
    drop: 0,
  };
  for (const r of race.racers) toGarage(race, r);
  plan(race, 0);
  return race;
}
// The computer's runs from `from` ms into the segment: its last to push just before the flag (or
// straight away, if that's past), and an early one where a whole run fits before it. None that
// can't reach the line before the flag: OUT average laps from the garage, with a little to spare.
const OUT = 1.6;
function plan(race: Race, from: number) {
  const s = race.session!;
  const end = SEGMENTS[s.seg]! * s.lap;
  s.go = s.go.map(() => []);
  for (const id of s.in) {
    if ((!id && !s.auto) || end - from < OUT * s.lap) continue;
    const last = Math.min(
      end - OUT * s.lap,
      Math.max(from + 0.3 * race.rand() * s.lap, end - (OUT + 0.6 * race.rand()) * s.lap),
    );
    const early = last - RUN * s.lap;
    s.go[id] = early > from ? [from + race.rand() * (early - from), last] : [last];
  }
}
// Back in the garage: the set comes off, as worn as it is, and the lap in progress is lost.
function toGarage(race: Race, r: Racer) {
  const s = race.session!;
  const b = race.track.BOXES[r.id >> 1]!;
  const k = s.on[r.id]!;
  if (k >= 0 && !r.out) s.sets[r.id]![k]!.wear = r.wear.slice();
  s.on[r.id] = -1;
  Object.assign(r.car, { x: b.x, y: b.y, h: b.h, v: 0, slip: 0, load: 0, yaw: undefined });
  Object.assign(r, {
    out: r.out && r.out !== GARAGE ? r.out : GARAGE,
    wreck: false,
    p: race.track.nearest(b.x, b.y).p,
    pit: true,
    pitting: false,
    stop: 0,
    served: false,
    stops: [],
    box: false,
    lap: newLap(),
    cap: Infinity,
    blue: 0,
  });
  s.phase[r.id] = "garage";
  s.now[r.id] = [];
  if (r.id === 0) s.pick = bestSet(s.sets[0]!, runTyre(race, 0));
}
// Out of the garage on set k and a full battery, the team driving down the lane. Not while the
// teammate's still pulling out of the shared box.
function leave(race: Race, r: Racer, k: number) {
  const s = race.session!;
  const box = race.track.BOXES[r.id >> 1]!;
  const mate = race.racers[r.id ^ 1];
  if (mate && !inGarage(mate) && mate.pit && Math.abs(toBox(box, mate.car)) < 15) return false;
  const set = s.sets[r.id]![k]!;
  set.used = true;
  s.on[r.id] = k;
  Object.assign(r, {
    out: null,
    pitting: true,
    served: true,
    tyre: set.tyre,
    wear: set.wear.slice(),
    life: lifeOf(set),
    temps: [COLD_T, COLD_T, COLD_T, COLD_T],
    charge: CAP,
    harvested: 0,
    damage: 0,
    frontWing: 1,
    cut: null,
    owe: null,
    puncture: false,
    pace: s.pace[r.id]! * COOL,
  });
  s.phase[r.id] = "out";
  return true;
}
// Your set for the next run, and out of the garage on it: while the clock's running, you're still
// in, and there's no red flag.
export function pickSet(race: Race, k: number) {
  const s = race.session!;
  if (s.sets[0]![k]) s.pick = k;
}
export function goOut(race: Race) {
  const s = race.session!;
  const me = race.racers[0]!;
  if (s.state === "running" && !s.red && s.left > 0 && inGarage(me) && s.in.includes(0))
    leave(race, me, s.pick);
}
// E: the team drives your out-lap to the line (asked in the garage, for the next run), or takes
// you in off a push lap; again to take it back.
export function toggleTeam(race: Race) {
  const s = race.session;
  const me = race.racers[0];
  if (!s || !me || s.state !== "running" || s.auto) return;
  const phase = s.phase[0];
  if (phase === "garage" || phase === "out") s.team = !s.team;
  else if (phase === "push") goIn(race, me);
  else if (s.left > 0 && !me.pit)
    [s.phase[0], me.pace, me.box, me.pitting] = ["push", s.pace[0]!, false, false];
}
// A lap's sectors as they come, and at the line its time if it was a push lap. A lap starting
// after the flag, or the computer's push lap done, is the in-lap: you're driven in.
function timeLap(race: Race, r: Racer, split: Split | null, started: boolean) {
  const s = race.session!;
  const { phase, now, best, sectors, seg } = s;
  if (split && split.lap === null) now[r.id]!.push(split.valid ? split.ms : 0);
  if (split?.lap) {
    const secs = [...now[r.id]!, split.valid ? split.ms : 0];
    now[r.id] = [];
    const b = best[seg]![r.id]!;
    if (pushing(race, r) && split.valid && (!b || split.lap < b))
      [best[seg]![r.id], sectors[seg]![r.id]] = [split.lap, secs];
    started = true;
  }
  if (!started || phase[r.id] === "in") return;
  if (s.left <= 0 || ((r.id || s.auto) && pushing(race, r))) goIn(race, r);
  else [phase[r.id], r.pace] = ["push", s.pace[r.id]!];
}
// The in-lap: back to the box at the first chance, the team driving yours.
function goIn(race: Race, r: Racer) {
  const s = race.session!;
  [s.phase[r.id], r.pace] = ["in", s.pace[r.id]! * COOL];
  if (r.id) r.stops = [firstChance(race, r)];
  else [r.box, s.team] = [true, false];
}
// A car stopped on track before the flag: the red flag. Every car's back in its garage.
function redFlag(race: Race) {
  const s = race.session!;
  if (s.left <= 0 || s.red) return;
  s.red = RED;
  for (const r of race.racers) toGarage(race, r);
  say(race, "flag", -1, `Red flag · Q${s.seg + 1}`);
}
// Whether a computer car on a push lap is lifting for you, from aiInput: you're the car ahead
// it's held to, within 30 m, not on a push lap yourself.
function impeding(race: Race, r: Racer, front: Racer, gap: number) {
  const { auto } = race.session!;
  const yours = !auto && !teamDriving(race, front);
  if (front.id === 0 && r.id && yours && gap < 30 && pushing(race, r) && !onPush(race, front))
    race.session!.lifting = true;
}
// The segment's ids, quickest first and no time last.
export const segmentOrder = (s: Session, seg: number) =>
  s.reached[seg]!.slice().sort(
    (a, b) => (s.best[seg]![a] || Infinity) - (s.best[seg]![b] || Infinity) || a - b,
  );
// The grid: Q3's order, then the rest of Q2's, then of Q1's, and you down the places you've
// dropped for impeding.
export function sessionGrid(s: Session) {
  const grid: number[] = [];
  for (let seg = s.reached.length - 1; seg >= 0; seg--)
    for (const id of segmentOrder(s, seg)) if (!grid.includes(id)) grid.push(id);
  const k = grid.indexOf(0);
  grid.splice(k, 1);
  grid.splice(Math.min(grid.length, k + s.drop), 0, 0);
  return grid;
}
// A frame of qualifying: the clock (stopped under a red flag), the track rubbering in, the
// computer's runs, then every car, and whether you held a push lap up. Once the flag's out and
// nobody's on a lap that can still count (or three laps on, should one never finish), the
// segment's done and every car's back in its garage, as the F1 games skip the in-laps.
export function tickSession(race: Race, you: Input, dt: number) {
  const s = race.session!;
  if (s.state !== "running") return null;
  const end = SEGMENTS[s.seg]! * s.lap;
  if (s.red) {
    race.t += dt * 1000;
    s.red = Math.max(0, s.red - dt * 1000);
    if (!s.red) {
      say(race, "sc", -1, "Green flag");
      plan(race, end - s.left);
    }
    return null;
  }
  const was = s.left;
  s.left -= dt * 1000;
  if (was > 0 && s.left <= 0) say(race, "flag", -1, `Chequered flag · Q${s.seg + 1}`);
  const at = end - s.left;
  const all = SEGMENTS.reduce((a, b) => a + b, 0) * s.lap;
  const done = SEGMENTS.slice(0, s.seg).reduce((a, b) => a + b, 0) * s.lap;
  race.rubber = (RUBBER * Math.min(all, done + at)) / all;
  for (const r of race.racers) {
    const go = s.go[r.id]!;
    if ((r.id || s.auto) && s.left > 0 && inGarage(r) && go.length && at >= go[0]!) {
      if (leave(race, r, bestSet(s.sets[r.id]!, runTyre(race, r.id)))) go.shift();
    }
  }
  s.lifting = false;
  // Your out-lap: the team hands it back to be yours from the line.
  const me = race.racers[0]!;
  const short = (1 - me.p) * race.track.LENGTH < (me.car.v * HAND) / 1000;
  if (s.team && s.phase[0] === "out" && me.lap.halfway && short) s.team = false;
  const split = tick(race, you, dt);
  if (!me.out) {
    const { LENGTH, atDist, limitAt } = race.track;
    const limit = Math.min(TOP, limitAt(atDist(me.p * LENGTH), carGrip(race, me), 1));
    s.effort += (Math.min(1, me.car.v / limit) - s.effort) * Math.min(1, dt / 2);
  } else s.effort = 1;
  if (!s.lifting) s.held = 0;
  else if (s.held >= 0) s.held += dt;
  if (s.held > IMPEDE) {
    s.held = -1;
    if (!s.warned) {
      s.warned = true;
      say(race, "flag", 0, `Warning · ${driver(race, 0).code} · Impeding`);
      radio(race, pick(LINES.impedeWarn));
    } else {
      s.drop += DROP;
      say(race, "penalty", 0, `${DROP}-place grid penalty · ${driver(race, 0).code} · Impeding`);
      radio(race, pick(LINES.impede));
    }
  }
  const running = race.racers.some((r) => !r.out && s.phase[r.id] !== "in");
  if (s.left <= 0 && (!running || -s.left > 3 * s.lap)) {
    for (const r of race.racers) toGarage(race, r);
    const cuts = cutsOf(race.racers.length);
    if (s.seg < cuts.length) {
      s.in = segmentOrder(s, s.seg).slice(0, cuts[s.seg]);
      s.state = "break";
    } else s.state = "done";
  }
  return split;
}
// On to the next segment, everyone in the garage and the cars that stopped repaired.
export function nextSegment(race: Race) {
  const s = race.session!;
  if (s.state !== "break") return;
  s.seg++;
  [s.left, s.state] = [SEGMENTS[s.seg]! * s.lap, "running"];
  s.reached.push(s.in);
  for (const r of race.racers)
    if (r.out !== GARAGE) [r.out, r.failAt, s.phase[r.id]] = [GARAGE, Infinity, "garage"];
  plan(race, 0);
}

// How far a car is short of a box, down the box's heading: exact at the box, where the lane can
// be far enough out on a bend that the distance round the lap is off by a metre or two.
const toBox = (b: Track["BOXES"][number], car: Car) =>
  (b.x - car.x) * Math.cos(b.h) + (b.y - car.y) * Math.sin(b.h);
// The limiter in the lane and the stop at the box, for any car. Teammates share a box, so one
// that gets there second waits 8 m short of it until the first has gone (a double stack). A car
// that rolls a little past its marks still stops there. A time penalty is served first, like F1:
// the car sits out its seconds before the crew touches it.
function pitStop(race: Race, r: Racer, dt: number) {
  const { car } = r;
  const { BOXES } = race.track;
  if (r.stop > 0) {
    car.v = 0;
    r.stop -= dt;
    if (r.stop <= 0) {
      [r.life, r.served, r.boxCall, r.box, r.puncture, r.frontWing] = [
        1,
        true,
        false,
        false,
        false,
        1,
      ];
      r.temps = [COLD_T, COLD_T, COLD_T, COLD_T];
      [r.tyre, r.fit] = [r.fit ?? nextSet(race, r), null];
      r.stints.push(r.tyre);
      r.own = null;
      r.choice = r.choice?.[1] === r.tyre ? r.choice.slice(1) : null;
      [r.offer, r.asked, r.told] = [null, 0, 0];
      // A box before the line: the in-lap was on the old set, as F1 counts a stint.
      r.sets.push(r.laps + (race.track.signed(r.p) < 0 ? 1 : 0));
      [r.set, r.wear, r.wing] = [r.laps, [1, 1, 1, 1], r.nextWing];
    }
    return;
  }
  // A stop's done for the visit: out where the lane merges, a car can read as on track for a
  // moment and back in the lane after, and that's not another stop.
  if (!r.pit) {
    if (!r.pitting) r.served = false;
    return;
  }
  // The limit ends with the working lane; after it the car is out in the exit lane to get up to speed.
  if (car.v > PIT_V && race.track.signed(r.p) < race.track.PIT_TO)
    car.v = Math.max(PIT_V, car.v - 40 * dt);
  const box = BOXES[r.id >> 1]!;
  const d = toBox(box, car);
  if (r.served || r.through || d < -2 || d > 30) return;
  const mate = race.racers.find((o) => o.id === (r.id ^ 1) && !o.out);
  const md = mate && toBox(box, mate.car);
  const wait = mate?.pit && !mate.served && (mate.stop > 0 || (md! >= 0 && md! < d));
  const to = wait ? d - 8 : d;
  car.v = Math.min(car.v, Math.sqrt(2 * BOX_BRAKE * Math.max(0, to)));
  if (to < 0.25) car.v = 0;
  // A car that limped in broken down retires here.
  if (!wait && d < 0.25) {
    if (r.dist >= r.failAt) retire(race, r, r.fault);
    else {
      r.stop = STOP + r.penalty / 1000 + (r.frontWing < 1 ? FW_FIX : 0);
      if (r.penalty)
        say(race, "penalty", r.id, `${r.penalty / 1000} s penalty served · ${code(race, r)}`);
      [r.paid, r.penalty] = [r.paid + r.penalty, 0];
    }
  }
}

const say = (race: Race, kind: Msg["kind"], id: number, text: string) =>
  race.msgs.push({ kind, id, text });
const code = (race: Race, r: Racer) => driver(race, r.id).code;

// Your race engineer. Every call has a few ways of saying it, picked with Math.random so the
// radio never touches the race's dice. Praise is straight; sarcasm is earned: track limits after
// the first, spins, lost places, slow laps and a long time last.
const said = new WeakMap<object, number>();
// Never the same line twice running.
const pick = <T>(xs: T[]) => {
  const last = said.get(xs) ?? -1;
  let k = Math.floor(Math.random() * (xs.length - (last >= 0 && xs.length > 1 ? 1 : 0)));
  if (last >= 0 && xs.length > 1 && k >= last) k++;
  said.set(xs, k);
  return xs[k]!;
};
const radio = (race: Race, text: string, chatter = false, urgent = false) => {
  race.log.push({ lap: (race.racers.find((r) => r.id === 0)?.laps ?? 0) + 1, text });
  const msg: Msg = { kind: "radio", id: 0, text, at: race.t, chatter, urgent };
  if (!urgent) return void race.msgs.push(msg);
  const k = race.msgs.findIndex((m) => !m.urgent);
  race.msgs.splice(k < 0 ? race.msgs.length : k, 0, msg);
};
const cap = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;
const LINES = {
  soon: ["Box in two laps.", "Two laps, then box.", "We stop in two laps."],
  stayOut: ["Stay out, stay out. Plan's changed.", "Negative box. Stay out."],
  suggest: (letter: string) => [
    `Plan ${letter} looks quicker now. Your call.`,
    `We'd go plan ${letter}. Confirm if you want it.`,
  ],
  planned: (letter: string) => [`Copy, plan ${letter}.`, `Understood, going plan ${letter}.`],
  planGone: ["That plan's gone. We're on our best one.", "Can't run that plan now. Switching."],
  asked: ["Copy, box this lap.", "Understood. Box, box."],
  staying: ["Copy, staying out.", "Understood, stay out."],
  tooLate: [
    "Negative, not enough laps to get it back. Stay out.",
    "Too late to stop now. Bring it home.",
  ],
  noChange: ["Copy, we see it. Stay with them for now.", "Understood. Not yet, look after them."],
  second: ["Reminder, we still need a second compound.", "Don't forget, one stop to make yet."],
  box: [
    "Box this lap.",
    "Box, box.",
    "Box this lap, box this lap.",
    "In this lap. Crew's ready.",
    "Box, box. Confirm.",
  ],
  // Why you're called in, before the set the crew has out (see boxCall).
  neutral: [
    (k: string) => `${k}. Box, box.`,
    (k: string) => `${k} out. Box this lap.`,
    (k: string) => `${k}, cheap stop. Box, box.`,
    (k: string) => `Box under the ${k}. Box, box.`,
  ],
  // Lapped under the Safety Car: the team takes you through, then hands you back.
  wavedBy: [
    "Safety Car's waving us by. Go round and join the back.",
    "Go past it, then catch the queue.",
  ],
  unlap: [
    "You're lapped, we'll take you through to the back of the queue.",
    "Lapped cars may overtake. We'll take you round to the back of the queue.",
    "You can unlap yourself. We've got it, back of the queue.",
    "Lapped cars through. Sit back, we'll drive you round.",
    "We're getting the lap back. Leave it with us.",
  ],
  // Under a Safety Car or VSC the team drives you (see teamDriving): taking the car, unless it's
  // calling you in, and handing it back as it ends.
  drive: [
    (k: string) => `${k}. We've got the car, the box is your call.`,
    (k: string) => `${k}. We stay out for track position, unless you want to box.`,
    (k: string) => `${k}, we'll drive. Box is there if you want it.`,
    (k: string) => `${k}. Staying out. Say the word and we'll box.`,
  ],
  auto: ["We've got the car.", "Car's ours, sit tight.", "OK, we'll drive from here."],
  yours: ["Your car in three.", "Handing it back in three.", "Three seconds, then it's yours."],
  handover: [
    (k: string) => `${k}. Your car.`,
    (k: string) => `${k}. Over to you, get ready.`,
    (k: string) => `${k}. It's yours, tyres up to temperature.`,
    (k: string) => `${k}. Your car, be ready for the restart.`,
  ],
  rejoin: [
    "Back of the queue. It's yours.",
    "That's the lap back. You have control.",
    "In the queue now, over to you.",
    "Lap back, you're in the queue. Your car.",
    "Back where we belong. Over to you.",
  ],
  rain: [
    (n: number, s: number) =>
      `Rain in about ${n} lap${n > 1 ? "s" : ""}. Looks heavier in sector ${s}.`,
    (n: number) => `Radar's got rain about ${n} lap${n > 1 ? "s" : ""} out. We'll call the tyre.`,
    (n: number) => `Rain coming, maybe ${n} lap${n > 1 ? "s" : ""}. Stay on these for now.`,
  ],
  hot: [
    (w: string) => `The ${w} is running hot. Give it some clean air.`,
    (w: string) => `Tyre temps are high on the ${w}. Back out of the dirty air.`,
    (w: string) => `We're overheating the ${w}. Look after it for a lap.`,
  ],
  collision: [
    "That's a time penalty for the contact. Keep it clean.",
    "Stewards have given you time for that. Let's put it behind us.",
  ],
  lift: [
    "You gained time off track. Lift and give it back.",
    "That was quicker than the track. Ease off, give the time back.",
  ],
  giveBack: [
    (c: string) => `You gained that off track. Give the position back to ${c}, now.`,
    (c: string) => `Let ${c} past. Give it back within three corners or it's ten seconds.`,
  ],
  gaveBack: ["Position given back. Thank you.", "That's the place returned. Good."],
  wing: ["Front wing's damaged. Mind the grip in the corners.", "We've got front wing damage."],
  wingOff: [
    "Your front wing's gone. We'll fit a new one at the stop.",
    "Front wing has come off. Box when you can.",
  ],
  wingBox: ["Box this lap for a front wing.", "Box, box. New front wing."],
  damage: [
    "We've got damage. Car feel OK?",
    "Damage on the car. We'll keep an eye on it.",
    "That cost us some downforce. Drive round it.",
    "Damage. Bit less grip from here.",
  ],
  // Qualifying: holding up a push lap, the first time and after.
  impedeWarn: [
    "That's a warning for impeding. Watch the mirrors on the slow laps.",
    "Warning for impeding. Next one costs us grid places.",
    "We've got a warning, impeding. Out of the way on the out-lap, please.",
  ],
  impede: [
    "Three-place grid penalty for impeding. Mirrors, please.",
    "Grid penalty, impeding. That's three places gone.",
    "Impeding again. Three places. The stewards are not amused.",
  ],
  // Qualifying: a car on a push lap closing on you.
  push: [
    (c: string) => `${c} behind on a push lap. Let them by.`,
    (c: string) => `Push lap coming, ${c}. Give them room.`,
    (c: string) => `${c} on a flyer behind. Off the line, please.`,
    (c: string) => `Car behind on a push lap, ${c}. Don't impede.`,
  ],
  blue: [
    (c: string) => `Blue flags. Let ${c} through.`,
    (c: string) => `${c}'s lapping us. Let them by.`,
    (c: string) => `Blue flag, ${c} behind. Don't fight it.`,
    (c: string) => `${c} coming through, blue flags. Give them room.`,
  ],
  gainedStart: [
    (n: string, p: number) => `Gained ${n} off the start. P${p}.`,
    (n: string, p: number) => `P${p}, ${n} up on lap one. Lovely.`,
    (n: string, p: number) => `Up ${n} already. P${p}, keep it going.`,
    (n: string, p: number) => `Great start, ${n} gained. P${p}.`,
  ],
  lostStart: [
    (n: string, p: number) => `Lost ${n} at the start, P${p}. Plenty of time.`,
    (n: string, p: number) => `P${p}, down ${n}. Long way to go.`,
    (n: string, p: number) => `Dropped ${n} on lap one. Settle in, P${p}.`,
    (n: string, p: number) => `P${p}. ${cap(n)} lost, we'll get them back.`,
  ],
  heldStart: [
    (_: string, p: number) => `P${p}, held position. Settle in.`,
    (_: string, p: number) => `P${p}, same as we started. Now push.`,
    (_: string, p: number) => `Clean start, P${p}. Tyres are in, go.`,
  ],
  puncture: [
    "Puncture. Box, box.",
    "You've got a puncture. Bring it in.",
    "Puncture! Easy on it, box this lap.",
    "Tyre's gone. Nurse it back to us.",
  ],
  cliff: [
    "Box, box.",
    "Tyres are gone. Box this lap.",
    "That's the cliff. Box, box.",
    "Nothing left on those. Box this lap.",
  ],
  compound: [
    "Box, box. We still need the second compound.",
    "Box this lap, we need the other compound.",
    "Box, box. Two compounds, remember?",
    "Box. The rules say two compounds, and so do I.",
  ],
  overtake: [
    "Within a second. Overtake ready.",
    "Overtake's armed. Use it.",
    "You've got Overtake for the next straight.",
    "Overtake available. Go get the place.",
    "Overtake's yours. Send it.",
  ],
  last: [
    "Last lap. Bring it home.",
    "Last lap, keep it clean.",
    "One more lap. Everything you've got.",
    "Last lap. No heroics, no mistakes.",
    "Last lap. Make it count.",
  ],
  retire: [
    "Sorry, we have to retire the car.",
    "That's it, retire the car. Sorry.",
    "Retire the car. Sorry, mate.",
    "Bring it in and park it. We're done today.",
  ],
  problem: [
    "We have a problem.",
    "We're seeing a problem on the car.",
    "Problem on the car, problem on the car.",
    "Something's failed. Sorry.",
  ],
  // After the problem: the box if it's close, else off the track.
  limp: ["Box, box.", "Bring it in.", "Get it back to the pits.", "Limp it in, we're waiting."],
  pullOver: [
    "Pull over, pull over.",
    "Stop the car, stop the car.",
    "Find somewhere safe and pull over.",
    "Park it, somewhere safe.",
  ],
  unannounced: [
    "Coming in unannounced? Fine.",
    "Nice of you to let us know.",
    "Surprise stop, then.",
    "Oh, you're pitting. Great. Love that for us.",
  ],
  fastest: [
    "Fastest lap of the race!",
    "That's purple, fastest lap!",
    "Fastest lap. Get in there!",
    "Purple lap! Nobody's been quicker.",
  ],
  pb: ["Personal best,", "Good lap, personal best,", "That's a PB,", "Quickest yet,", "Nice lap,"],
  stop: [
    "Good stop,",
    "Nice work from the crew,",
    "Clean stop,",
    "Great stop from the crew,",
    "Smooth stop,",
  ],
  served: [
    (s: string) => `${s} with the penalty. Go get it back.`,
    (s: string) => `Penalty served, ${s}. Clean from here, please.`,
    (s: string) => `${s}, penalty's done. Let's not do that again.`,
    (s: string) => `${s}. Penalty paid, slate's clean.`,
  ],
  held: [
    (s: string) => `${s} there. Traffic in the lane, sorry.`,
    (s: string) => `Held for traffic, ${s}. Go get it back.`,
    (s: string) => `${s}. Had to hold you for a car coming through.`,
    (s: string) => `${s}, unsafe release otherwise. Sorry.`,
  ],
  // Tyres near the cliff with the stop to come, and in the sprint, with only the flag to come.
  worn: [
    (t: string) => `${cap(t)}'s going off. The stop's coming.`,
    (t: string) => `The ${t} is fading. Hang on, box soon.`,
    (t: string) => `Tyres are going, ${t} worst. Not long now.`,
    (t: string) => `${cap(t)}'s nearly done. Stop's coming.`,
  ],
  nurse: [
    (t: string) => `${cap(t)}'s going. Nurse it to the flag.`,
    (t: string) => `The ${t} is fading. Hang on, nearly there.`,
    (t: string) => `Tyres are going off, ${t} worst. Manage it to the end.`,
    (t: string) => `${cap(t)}'s done, but so is the race nearly. Bring it home.`,
  ],
  gained: [
    (p: number) => `P${p}. Nice move.`,
    (p: number) => `Up to P${p}. Keep it going.`,
    (p: number) => `P${p}. Good job.`,
    (p: number) => `P${p}! Lovely move.`,
    (p: number) => `That's P${p}. Next one.`,
  ],
  lost: [
    (c: string, p: number) => `${c} got through. P${p}.`,
    (c: string, p: number) => `That was ${c}. Just so you know. P${p}.`,
    (c: string, p: number) => `${c} says thanks for the space. P${p}.`,
    (_: string, p: number) => `P${p}. The mirrors are on the car for a reason.`,
    (c: string, p: number) => `${c}'s by. P${p}. Get that one back.`,
  ],
  // By strike, at the corner: the first, the second, the black and white flag, then penalties.
  // What counts in a race is the strikes, not the deleted lap.
  limits: [
    [
      (c: string) => `Track limits at ${c}, that's one.`,
      (c: string) => `That's one for track limits, ${c}. Two more and it's the flag.`,
      (c: string) => `Strike one at ${c}. Keep it inside the lines.`,
      (c: string) => `Track limits, ${c}. First one, they're counting.`,
    ],
    [
      (c: string) => `Two now, ${c}. One more and it's the black and white flag.`,
      (c: string) => `Second strike at ${c}. The track is the grey bit.`,
      (c: string) => `That's two, ${c}. The white lines are a suggestion we follow.`,
      (c: string) => `Strike two, ${c}. Next one's the flag.`,
    ],
    [
      (c: string) => `Black and white flag for ${c}. One more and it's a penalty.`,
      (c: string) => `Three, at ${c}. That's the black and white. Next one costs us five seconds.`,
      (c: string) => `Black and white flag. ${c} again? Next one costs time.`,
      (c: string) => `Third strike, ${c}. Black and white flag. Please.`,
    ],
    [
      (c: string) => `Penalty for ${c}. Was it worth it?`,
      (c: string) => `Another penalty, ${c}. The stewards are enjoying this more than we are.`,
      (c: string) => `${c}, penalty. I'll stop telling you where the lines are.`,
      (c: string) => `Penalty at ${c}. At this point it's a lifestyle.`,
    ],
  ],
  spun: [
    "We saw that. Get it pointed the right way.",
    "Wrong way round. Happens. Not usually to us.",
    "Interesting line. Let's not do it again.",
    "Facing the wrong way. Bold strategy.",
  ],
  slow: [
    "Was that a cool-down lap? We're still racing.",
    "Lap time's dropping. Everything OK, or just sightseeing?",
    "That one was slow. The car's fine, I checked.",
    "Slow lap. Are we saving the tyres or the scenery?",
  ],
  back: [
    "Good news: nobody's holding you up.",
    "Last. On the bright side, you can see everyone from there.",
    "Still last. Think of it as a long-term project.",
    "Last. Plenty of cars to pass, at least.",
  ],
  rival: [
    (c: string, t: string) => `${c} has boxed. ${t}.`,
    (c: string, t: string) => `${c}'s in. Going to ${t.toLowerCase()}.`,
    (c: string, t: string) => `${c} is pitting, ${t.toLowerCase()} going on.`,
    (c: string, t: string) => `Box for ${c}. ${t}.`,
  ],
  gaps: [
    (g: string) => `Gap: ${g}.`,
    (g: string) => `Gaps: ${g}.`,
    (g: string) => `Here's the picture: ${g}.`,
    (g: string) => `${g}. Keep at it.`,
  ],
};
// What the engineer's said, so each call's made once: when it next looks at the order, the place
// it last called, the place now and since when, the cars either side, the lap you went last (-1
// when you're not, -2 once it's said so), the lap of the last slow-lap call, whether you're
// spun, the stint the worn-tyres call was for, when you stopped at the box (-1 when not) and the
// seconds of penalty that stop served; the last lap you were in the pit lane or under a Safety
// Car or VSC (not one to call slow), the car the last blue flag call was for, the damage it last
// called, and the gaps either side at the last gaps call, with its lap.
type Engineer = {
  next: number;
  pos: number;
  seen: number;
  since: number;
  near: number[];
  back: number;
  slow: number;
  spun: boolean;
  worn: number;
  stopped: number;
  owed: number;
  touch: number;
  blue: number;
  hurt: number;
  gaps: Record<number, number>;
  gapLap: number;
};
// Every tick in a race: a spin, the stop, tyres going off, and twice a second the order, for
// places won and lost (once held for two seconds, not side by side) and a long time last. Places
// change through the stops without a call. Chatter goes if Race Control's busy (see CHATTER).
function engineer(race: Race) {
  const me = race.racers.find((r) => r.id === 0);
  const e = race.eng;
  if (!me || me.out || me.finish !== null || race.laps < 2) return;
  if (me.pit || race.neutral) e.touch = me.laps + 1;
  // Tyres over the window: said once, until they're back in it.
  const hottest = Math.max(...me.temps);
  if (hottest < HIGH_T) me.hotCall = false;
  else if (hottest > HIGH_T + HOT_SPAN / 2 && !me.hotCall && !me.pit) {
    me.hotCall = true;
    radio(race, pick(LINES.hot)(CORNERS[me.temps.indexOf(hottest)]!), true);
  }
  if (me.damage - e.hurt >= 0.02) {
    e.hurt = me.damage;
    radio(race, pick(LINES.damage));
  }
  const spun = me.wrong > 0.5;
  if (spun && !e.spun) radio(race, pick(LINES.spun), true);
  e.spun = spun;
  if (me.stop > 0 && e.stopped < 0) [e.stopped, e.owed] = [race.t, Math.round(me.stop - STOP)];
  if (me.served && e.stopped >= 0 && me.car.v > 2) {
    const secs = ((race.t - e.stopped) / 1000).toFixed(1);
    const corner = race.track.nextCorner(me.p);
    radio(
      race,
      +secs > STOP + e.owed + 1.5
        ? pick(LINES.held)(secs)
        : e.owed
          ? pick(LINES.served)(secs)
          : `${pick(LINES.stop)} ${secs}. Cold tyres, careful into ${corner}.`,
    );
    e.stopped = -1;
  }
  if (
    me.life < CLIFF_AT + 0.15 &&
    e.worn !== me.stints.length &&
    (sprint(race.laps) || me.stops.some((l) => l > me.laps))
  ) {
    e.worn = me.stints.length;
    radio(race, pick(sprint(race.laps) ? LINES.nurse : LINES.worn)(worst(me)));
  }

  if (race.t < e.next) return;
  e.next = race.t + 500;
  const run = order(race).filter((r) => !r.out);
  const at = run.indexOf(me);
  const pos = at + 1;
  e.near = [run[at - 1], run[at + 1]].filter((r) => r !== undefined).map((r) => r.id);
  if (pos !== e.seen) [e.seen, e.since] = [pos, race.t];
  const stopping = me.pit || (me.stints.length > 1 && me.laps === me.set);
  if (!e.pos || stopping) e.pos = pos;
  else if (pos !== e.pos && race.t - e.since >= 2000) {
    if (pos < e.pos) radio(race, pick(LINES.gained)(pos), true);
    else radio(race, pick(LINES.lost)(code(race, run[at - 1]!), pos), true);
    e.pos = pos;
  }
  if (pos < run.length || run.length < 2) e.back = -1;
  else if (e.back === -1) e.back = me.laps;
  else if (e.back >= 0 && me.laps - e.back >= 3) {
    e.back = -2;
    radio(race, pick(LINES.back), true);
  }
}
// At the line, one call at most: the last lap, the race's fastest lap, a personal best, a slow
// lap, or every third lap the gaps either side.
function lapCall(race: Race, r: Racer, lap: number, valid: boolean) {
  if (race.laps < 2 || r.laps >= race.laps) return;
  if (r.laps === race.laps - 1) return radio(race, pick(LINES.last));
  // Lap one: the places against your grid slot.
  if (r.laps === 1) {
    const pos =
      order(race)
        .filter((o) => !o.out)
        .indexOf(r) + 1;
    const n = race.grid.indexOf(r.id) + 1 - pos;
    const places = `${Math.abs(n)} place${Math.abs(n) > 1 ? "s" : ""}`;
    return radio(
      race,
      pick(n > 0 ? LINES.gainedStart : n < 0 ? LINES.lostStart : LINES.heldStart)(places, pos),
    );
  }
  if (race.fastest?.id === 0 && race.fastest.ms === lap)
    return radio(race, `${pick(LINES.fastest)} ${fmt(lap)}.`);
  if (valid && r.laps > 1 && r.best === lap)
    return radio(race, `${pick(LINES.pb)} ${fmt(lap)}.`, true);
  // Not the start, nor a lap any of which was in the pit lane or under a Safety Car or VSC.
  const racing = r.laps > 1 && race.eng.touch < r.laps;
  if (racing && valid && r.best && lap > r.best * 1.04 && r.laps - race.eng.slow >= 4) {
    race.eng.slow = r.laps;
    return radio(race, pick(LINES.slow), true);
  }
  if (r.laps % 3) return;
  const run = order(race);
  const k = run.indexOf(r);
  const e = race.eng;
  const was = e.gaps;
  e.gaps = {};
  const by = (o: Racer | undefined, ahead: boolean) => {
    if (!o || o.out || o.cp < 0 || r.cp < 0) return "";
    const g = Math.abs(gap(race, o) - gap(race, r));
    e.gaps[o.id] = g;
    const then = was[o.id];
    const how = then === undefined ? "" : trend(ahead, then, g, r.laps - e.gapLap);
    return `${code(race, o)} ${ahead ? "ahead" : "behind"} ${g.toFixed(1)}${how}`;
  };
  const gaps = [by(run[k - 1], true), by(run[k + 1], false)].filter(Boolean);
  e.gapLap = r.laps;
  if (gaps.length) radio(race, pick(LINES.gaps)(gaps.join("; ")), true);
}
// How a gap's moved since the last gaps call `laps` ago, a tenth a lap or more, from your side:
// to the car ahead you're taking time or it's pulling away, to the one behind it's closing or
// you're pulling away.
export function trend(ahead: boolean, then: number, now: number, laps: number) {
  const per = (now - then) / Math.max(1, laps);
  if (Math.abs(per) < 0.1) return "";
  const by = `${Math.abs(per).toFixed(1)} a lap`;
  if (ahead) return per < 0 ? `, you're taking ${by}` : `, pulling away ${by}`;
  return per < 0 ? `, closing ${by}` : `, you're pulling ${by}`;
}

// The tyre that's worn most.
const worst = (r: Racer) => CORNERS[r.wear.indexOf(Math.min(...r.wear))]!;
// Word ahead of the stop, at the line: two laps' notice, a stay-out if a stop you were told of
// has gone, and at half distance the second compound you still owe.
function stopCalls(race: Race, r: Racer) {
  const next = r.stops.find((n) => n > r.laps);
  if (r.told > r.laps && !r.stops.includes(r.told)) {
    radio(race, pick(LINES.stayOut), false, true);
    [r.told, r.boxCall, r.fit] = [0, false, r.own];
  }
  if (next === r.laps + 3 && r.told !== next) {
    r.told = next;
    radio(race, pick(LINES.soon));
  }
  if (!sprint(race.laps) && !legalSets(r.stints) && r.laps === Math.ceil(race.laps / 2))
    radio(race, pick(LINES.second));
}
// The first lap a car can stop at the end of: this one while the pit entry's still ahead.
const firstChance = (race: Race, r: Racer) => {
  const s = race.track.signed(r.p);
  return r.laps + (s > race.track.PIT_IN - 250 && s < 0 ? 2 : 1);
};
const nowOf = (race: Race, r: Racer, first: number, cheap: number) => ({
  from: r.laps,
  first,
  tyre: r.tyre,
  life: r.life,
  used: r.stints,
  cheap,
  keep: r.stops,
});
// The team re-plans the race from where the car is, a stop at the first chance costing `cheap`
// of one: the best plan, if it beats the one the car's on by more than the level's margin
// (always, for you) or that one can't be run any more. Returns whether it now stops at the first
// chance.
function replan(race: Race, r: Racer, cheap = 1) {
  const first = Math.max(firstChance(race, r), r.hold + 1);
  if (!r.id && r.custom && !race.neutral && lockPlan(race, r)) return r.stops.includes(first);
  const water = teamWater(race, r.id >> 1, r.laps);
  const k = r.stops.findIndex((n) => n >= first);
  const mine = (k < 0 ? [] : r.stops.slice(k)).join();
  const sets = [r.tyre, ...(k < 0 ? [] : r.plan.slice(k + 1))].join();
  let best: Plan | null = null;
  let cost = Infinity;
  const shapes = new Map<string, Plan>();
  walkPlans(
    race.laps,
    race.track,
    nowOf(race, r, first, cheap),
    (p) => {
      if (!best || p.cost < best.cost) best = p;
      if (p.at.join() === mine && p.tyres.join() === sets) cost = p.cost;
      if (!r.id) keepShape(shapes, p);
    },
    water,
  );
  let pick = best as Plan | null;
  if (!r.id && pick) pick = weigh(race, r, shapes, pick);
  // Your chosen plan is kept to, even as its stop laps move.
  if (pick && (r.choice || pick.cost < cost - (r.id ? CALL[race.level] : 0)))
    [r.stops, r.plan] = [pick.at, pick.tyres];
  return r.stops.includes(first);
}
// Your own plan, kept to the letter: what's left of it from here, as the stops made so far (by
// whoever made them) count off. The wall doesn't re-plan it, offer another or call you in; it
// lets go only when the plan can't be run any more (a set past its life, a stop's window gone).
function lockPlan(race: Race, r: Racer) {
  const c = r.custom!;
  const made = r.stints.length - 1;
  const at = c.at.slice(made);
  const gone = at.filter((n) => n <= r.laps).length;
  const rest: Custom = {
    at: at.slice(gone),
    tyres: [r.tyre, ...c.tyres.slice(made + 1 + gone)],
  };
  // A stop you've planned stays where it is, even this lap's, in the last metres before the pit entry.
  const first = Math.max(firstChance(race, r), r.hold + 1);
  const res = evalPlan(
    race.laps,
    race.track,
    nowOf(race, r, rest.at.length ? Math.min(first, rest.at[0]!) : first, 1),
    rest,
    teamWater(race, 0, r.laps),
  );
  if ("why" in res) {
    [r.custom, r.slot, r.choice] = [null, -1, null];
    radio(race, pick(LINES.planGone), false, true);
    return false;
  }
  [r.stops, r.plan, r.choice, r.offer] = [rest.at, rest.tyres, rest.tyres, null];
  return true;
}
// The cheapest plan of each shape (the compounds it runs, in order).
const keepShape = (shapes: Map<string, Plan>, p: Plan) => {
  const key = p.tyres.join();
  const was = shapes.get(key);
  if (!was || p.cost < was.cost) shapes.set(key, p);
};
// Plans A, B and C: the three cheapest shapes, the chosen one among them.
const PLANS = "ABC";
// Your edit of plan `k`, as the race stands, or null with none or when it can't be run any more.
const slotPlan = (race: Race, r: Racer, k: number) => {
  const c = r.slots[k];
  const res = c && evalFor(race, c);
  return res && "plan" in res ? res.plan : null;
};
// Whether `c` can be run as the race stands, and what it comes to (see evalPlan).
export function evalFor(race: Race, c: Custom) {
  const r = race.racers.find((r) => r.id === 0)!;
  const now = race.t ? nowOf(race, r, firstChance(race, r), 1) : null;
  return evalPlan(race.laps, race.track, now, c, teamWater(race, 0, r.laps));
}
// Your own plans in the slots you saved them, the engineer's cheapest of the other shapes in the
// rest, `keep`'s among them. No shape twice, so a slot is left empty (a hole) when they run out.
const fill = (shapes: Map<string, Plan>, own: (Plan | null)[], keep?: Tyre[] | null) => {
  const out: Plan[] = [];
  const used = new Set<string>();
  const open: number[] = [];
  for (let k = 0; k < PLANS.length; k++) {
    const p = own[k];
    if (p && !used.has(p.tyres.join())) {
      out[k] = p;
      used.add(p.tyres.join());
    } else open.push(k);
  }
  const rest = [...shapes.values()]
    .filter((p) => !used.has(p.tyres.join()))
    .sort((a, b) => a.cost - b.cost);
  const top = rest.slice(0, open.length);
  const kept = keep && rest.find((p) => p.tyres.join() === keep.join());
  if (kept && top.length && !top.includes(kept)) top[top.length - 1] = kept;
  top.forEach((p, i) => (out[open[i]!] = p));
  return out;
};
const listPlans = (race: Race, r: Racer, shapes: Map<string, Plan>) =>
  fill(
    shapes,
    [0, 1, 2].map((k) => slotPlan(race, r, k)),
    r.choice,
  );
// Why plan `c` can't be saved in slot `k`: another of your own plans, in `own`, runs its tyres.
export const clash = (own: (Custom | null)[], k: number, c: Custom) => {
  const i = own.findIndex((o, i) => i !== k && o?.tyres.join() === c.tyres.join());
  return i < 0 ? null : `Plan ${planName(i)} already runs those tyres`;
};
export const planName = (k: number) => PLANS[k]!;
// Seconds plan `p` gives away to the best of your options.
export const planLoss = (race: Race, p: Plan) => {
  const { options } = race.racers.find((r) => r.id === 0)!;
  // (reduce skips an empty slot.)
  const best = options.reduce((min, o) => Math.min(min, o.cost), p.cost);
  return ((p.cost - best) * lapMs(race)) / 1000;
};
// How much of a lap your chosen plan may give away before the wall suggests another.
const SWITCH = 0.08;
// Which plan your car runs: the one you chose while it's close to the best, else the team asks
// (or, driving for you, switches).
function weigh(race: Race, r: Racer, shapes: Map<string, Plan>, best: Plan) {
  r.options = listPlans(race, r, shapes);
  const mine = r.choice && shapes.get(r.choice.join());
  if (!r.choice) return best;
  if (mine && mine.cost - best.cost <= SWITCH) {
    r.offer = null;
    return mine;
  }
  if (!mine || race.auto || race.sim) {
    if (!mine) radio(race, pick(LINES.planGone), false, true);
    r.choice = mine ? best.tyres : null;
    return best;
  }
  if (r.offer?.tyres.join() !== best.tyres.join()) {
    const k = r.options.findIndex((p) => p?.tyres.join() === best.tyres.join());
    radio(race, pick(LINES.suggest(planName(Math.max(0, k)))), false, true);
  }
  r.offer = best;
  return mine;
}
// Your options as the race stands, for the pit wall, without changing the plan (see replan, which
// keeps them up to date at the line).
export function planOptions(race: Race) {
  const r = race.racers.find((r) => r.id === 0)!;
  const shapes = new Map<string, Plan>();
  walkPlans(
    race.laps,
    race.track,
    race.t ? nowOf(race, r, firstChance(race, r), 1) : null,
    (p) => {
      if (race.t || p.tyres[0] === r.tyre) keepShape(shapes, p);
    },
    teamWater(race, 0, r.laps),
  );
  r.options = listPlans(race, r, shapes);
  return r.options;
}
// The plans the grid screen offers on `tyre`: what planOptions will give once you're lined up.
export function gridPlans(
  laps: number,
  track: Track,
  tyre: Tyre,
  water: number[] | null = null,
  slots: (Custom | null)[] = [],
) {
  const shapes = new Map<string, Plan>();
  walkPlans(
    laps,
    track,
    null,
    (p) => {
      if (p.tyres[0] === tyre) keepShape(shapes, p);
    },
    water,
  );
  const own = slots.map((c) => {
    const res = c && evalPlan(laps, track, null, c, water);
    return res && "plan" in res ? res.plan : null;
  });
  return fill(shapes, own);
}
// A plan's projected race time in ms, from its cost and a lap's.
export const planTime = (race: Pick<Race, "fastest" | "track">, p: Plan) => p.cost * lapMs(race);
// Writing plan `k` (null: back to the engineer's) while racing, or on the grid: returns why it can't
// be, or null. If it's the plan you're on, you're on the new one.
export function editSlot(race: Race, k: number, c: Custom | null) {
  const r = race.racers.find((r) => r.id === 0);
  if (!r || r.out || r.finish !== null) return "Your car's out";
  if (c) {
    const res = evalFor(race, c);
    if ("why" in res) return res.why;
    const own = [0, 1, 2].map((i) => slotPlan(race, r, i));
    const why = clash(own, k, c);
    if (why) return why;
  }
  // Saving your own version of the plan you're on puts you on it.
  const on = r.slot === k || (c && r.choice?.join() === c.tyres.join());
  r.slots[k] = c;
  planOptions(race);
  if (on) {
    if (c) choosePlan(race, k);
    else [r.slot, r.custom] = [-1, null];
  }
  return null;
}
// Choosing plan k of your options (or taking the one suggested).
export function choosePlan(race: Race, k: number) {
  const r = race.racers.find((r) => r.id === 0);
  const p = r?.options[k];
  if (!r || !p || r.pit || r.out || r.finish !== null) return;
  [r.choice, r.offer, r.stops, r.plan, r.hold, r.asked] = [p.tyres, null, p.at, p.tyres, 0, 0];
  [r.boxCall, r.fit, r.own] = [false, null, null];
  [r.slot, r.custom] = p.custom ? [k, r.slots[k] ?? null] : [-1, null];
  radio(race, pick(LINES.planned(planName(k))), false, true);
  if (race.t && p.at.includes(firstChance(race, r))) boxCall(race, r, pick(LINES.box));
}
// The set you want at your next stop.
export const fitNext = (r: Racer, t: Tyre) => {
  [r.fit, r.own] = [t, t];
};
// What you tell the pit wall: your tyres are gone (it weighs them more worn than it reads), you
// want to box (it won't, this late, without damage), or you're staying out.
export function reply(race: Race, say: "tyres" | "box" | "stay") {
  const r = race.racers.find((r) => r.id === 0);
  if (!r || r.pit || r.out || r.finish !== null || race.session || !race.t) return;
  [r.slot, r.custom] = [-1, null];
  if (say === "stay") {
    [r.hold, r.asked, r.boxCall, r.box, r.fit] = [firstChance(race, r), 0, false, false, r.own];
    [r.choice, r.offer, r.stay, r.told] = [null, null, !!race.auto, 0];
    [r.stops, r.plan] = [[], [r.tyre]];
    replan(race, r);
    return radio(race, pick(LINES.staying), false, true);
  }
  if (!worthStopping(race, r) && !r.puncture && r.frontWing >= 1)
    return radio(race, pick(LINES.tooLate), false, true);
  if (say === "box") {
    const first = firstChance(race, r);
    [r.hold, r.choice, r.offer] = [0, null, null];
    r.fit = r.own ?? nextSet(race, r);
    [r.stops, r.plan, r.asked] = [[first], [r.tyre, r.fit], first];
    if (teamDriving(race, r)) r.box = true;
    return boxCall(race, r, pick(LINES.asked), true);
  }
  const life = r.life;
  r.life = Math.max(CLIFF_AT / 2, life - 0.2);
  const stop = replan(race, r);
  r.life = life;
  if (stop) boxCall(race, r, pick(LINES.box));
  else radio(race, pick(LINES.noChange), false, true);
}
// The set for a stop now: the next in the best plan that stops here, or this late in the race,
// a compound the car hasn't run yet. In the sprint, the quickest set to the flag.
function nextSet(race: Race, r: Racer): Tyre {
  // Qualifying runs softs, and its race is a lap long.
  if (race.session) return "soft";
  const water = teamWater(race, r.id >> 1, r.laps);
  if (sprint(race.laps) && !water)
    return strategies(race.laps - r.laps, race.track)[0]?.tyres[0] ?? "soft";
  let best: Plan | null = null;
  walkPlans(
    race.laps,
    race.track,
    nowOf(race, r, r.laps, 1),
    (p) => {
      if (p.at[0] === r.laps && (!best || p.cost < best.cost)) best = p;
    },
    water,
  );
  return (best as Plan | null)?.tyres[1] ?? COMPOUNDS.find((t) => !r.stints.includes(t)) ?? "soft";
}

// Out of the race where it is. A wreck in the pit lane is wheeled away; on track it brings out
// the Safety Car if it's a crash (there's debris) or stopped on the tarmac, else the VSC.
function retire(race: Race, r: Racer, why: string, crash = false) {
  const { HALF, LENGTH, atDist, lateral } = race.track;
  [r.out, r.wreck, r.car.v, r.puncture] = [why || "Retired", !r.pit, 0, false];
  if (r.id === 0) radio(race, pick(LINES.retire));
  say(race, "out", r.id, `${crash ? "Crash" : "Car stopped"} · ${code(race, r)} · ${why}`);
  if (!r.wreck) return;
  if (race.session) return redFlag(race);
  const on = Math.abs(lateral(r.car.x, r.car.y, r.p)) < HALF[atDist(r.p * LENGTH)]!;
  deploy(race, crash || on ? "sc" : "vsc");
}
// Neutralises the race (once anyone's taken the flag it's run). A second incident extends a VSC
// or keeps the Safety Car out longer, and one that needs the Safety Car upgrades a VSC. Then
// every team looks at a cheap stop.
function deploy(race: Race, kind: "sc" | "vsc") {
  const rs = race.racers.filter((r) => !r.out && r.finish === null);
  if (rs.length < race.racers.filter((r) => !r.out).length || !rs.length) return;
  const n = race.neutral;
  const k = kind === "sc" ? "Safety Car" : "VSC";
  const lap = race.fastest?.ms ?? 90_000;
  if (kind === "vsc") {
    if (n?.kind === "sc") return;
    if (n) n.end = Math.max(n.end, race.t + VSC_LAPS * lap);
    else {
      race.neutral = { kind, end: race.t + VSC_LAPS * lap, ending: false, wave: false };
      say(race, "sc", -1, "Virtual Safety Car deployed");
    }
  } else if (n?.kind === "sc" && race.sc && race.sc.lane !== "in")
    [race.sc.run, n.ending] = [0, false];
  else {
    race.neutral = { kind, end: Infinity, ending: false, wave: false };
    // From the end of the working lane, down the exit lane and out.
    const { LENGTH, PIT_TO, atDist, dirAt, pitOffset, pointAt, nearest } = race.track;
    const m = (PIT_TO + LENGTH) % LENGTH;
    const [x, y] = pointAt(m, pitOffset(atDist(m)));
    const p = nearest(x, y).p;
    const car = { x, y, h: dirAt(p), v: SC_JOIN };
    race.sc = { car, p, run: 0, driven: 0, lane: "out", caught: false };
    for (const r of rs) [r.held, r.lane] = [true, 0];
    say(race, "sc", -1, "Safety Car deployed");
  }
  for (const r of rs) {
    const busy = r.dist >= r.failAt || r.puncture || r.pitting;
    const stop = !busy && replan(race, r, kind === "sc" ? SC_STOP : VSC_STOP);
    if (r.id) continue;
    if (stop) boxCall(race, r, pick(LINES.neutral)(k));
    else if (race.neutral !== n && teamDriving(race, r)) radio(race, pick(LINES.drive)(k));
  }
}
// Whether a stop at the end of this lap (or the next, past the pit entry) still leaves the two
// laps to run that make it worth making, as the strategist plans them.
const worthStopping = (race: Race, r: Racer) => firstChance(race, r) <= race.laps - 2;
// The radio calls you in, with the set the team has out (yours if you've picked one). Never too
// late to be worth it, unless it's `urgent`: a puncture or a broken wing.
function boxCall(race: Race, r: Racer, why: string, urgent = false) {
  if (!urgent && !worthStopping(race, r)) return;
  const k = r.stops.indexOf(firstChance(race, r));
  r.fit ??= (k >= 0 && r.plan[k + 1]) || nextSet(race, r);
  r.boxCall = true;
  r.stay = false;
  r.told = firstChance(race, r);
  const owed = r.penalty ? ` ${r.penalty / 1000} seconds to serve first.` : "";
  radio(race, `${why} ${TYRES[r.fit].name} ready.${owed}`, false, true);
}

// One more excursion: the lap's deleted (lapTick does that), and in a race the third brings the
// black and white flag, and every one after that costs time, 5 s and then 10 s each, like F1.
function strike(race: Race, r: Racer) {
  const who = driver(race, r.id).code;
  const at = race.track.cornerAt(r.p);
  say(race, "limits", r.id, `Track limits · ${who} · ${at} · Lap ${r.laps + 1} time deleted`);
  // In qualifying that's all: no strikes, no flag, no penalty.
  if (race.laps === 1) return;
  r.strikes++;
  if (r.strikes === 3) say(race, "flag", r.id, `Black and white flag · ${who} · Track limits`);
  if (r.id === 0 && race.laps > 1) radio(race, pick(LINES.limits[Math.min(r.strikes, 4) - 1]!)(at));
  if (r.strikes < 4) return;
  const add = r.strikes === 4 ? 5000 : 10000;
  r.penalty += add;
  say(race, "penalty", r.id, `${add / 1000} s time penalty · ${who} · Track limits`);
}

// 2026 power for a frame from `from` to `to` m round the lap (`moved`: a small step forward).
// Overtake Mode is ready within a second of whoever last crossed a detection line, from lap 2,
// with a harvest bonus for the next lap; fired (computer cars at once), it's on to the end of the
// zone that follows, and lapses there either way. Straight Mode opens on entering a zone and shuts on the brakes (or in the pit
// lane) until the next.
// Returns the top speed.
function power(race: Race, r: Racer, from: number, to: number, moved: boolean, input: Input) {
  const { ZONES, ahead: fwd, inZone } = race.track;
  if (moved)
    ZONES.forEach((z, k) => {
      if (fwd(from, z.detect) > fwd(from, to) || fwd(from, to) > 50) return;
      if (r.laps >= 1 && !race.otOff && race.t - race.crossed[k]! < 1000) {
        [r.ot, r.otZone, r.bonusLap] = ["ready", k, r.laps + 1];
        if (r.id === 0) radio(race, pick(LINES.overtake), true);
      }
      race.crossed[k] = race.t;
    });
  if (race.otOff) r.ot = null;
  if (r.ot === "ready" && input.ot) r.ot = "on";
  const z = ZONES[r.otZone]!;
  if (r.ot && inZone(from, z) && !inZone(to, z)) r.ot = null;
  const flat = (m: number) => ZONES.some((z) => inZone(m, z));
  if (flat(to) && !flat(from)) r.straight = true;
  if (!flat(to) || input.brake || r.pit) r.straight = false;
  return TOP + (r.straight ? STRAIGHT_TOP : 0) + (r.ot === "on" ? OT_TOP : 0);
}

// The battery for a frame (see CAP). Returns the top speed it adds, or takes away clipping.
function battery(race: Race, r: Racer, input: Input, dt: number) {
  const { LENGTH, PIT_IN, PIT_TO, ZONES, inZone, signed } = race.track;
  const v = r.car.v;
  const bonus = r.laps === r.bonusLap;
  const room = LAP_HARVEST + (bonus ? OT_HARVEST : 0) - r.harvested;
  const harvest = (mj: number) => {
    const got = Math.max(0, Math.min(mj * (bonus ? 1.25 : 1), room, CAP - r.charge));
    r.charge += got;
    r.harvested += got;
  };
  // Clipping until back to CLIP_TO, unless the lap's allowance runs out first. In qualifying the
  // battery only deploys on a push lap: out and in laps save it, harvesting still.
  const flat = input.gas && v > 40 && (!race.session || race.session.phase[r.id] === "push");
  if (!flat || r.charge >= CLIP_TO || room <= 0) r.clipping = false;
  else if (r.charge <= 0) r.clipping = true;
  if (r.clipping) {
    harvest(CLIP * dt);
    return CLIP_TOP;
  }
  const zone = ZONES.some((z) => inZone(r.p * LENGTH, z));
  const full = r.ot === "on" || !!input.boost;
  if (flat && (!r.recharge || zone || full)) {
    const want = full || (zone && !r.recharge) ? KW350 : KW250;
    const kw = Math.min(want, deployKw(v, r.ot === "on") / 1000);
    r.charge = Math.max(0, r.charge - kw * dt);
    return (DEPLOY_TOP * kw) / KW350;
  }
  // Charging ends with the limiter, at the end of the working lane.
  if (r.pit && signed(r.p) < PIT_TO) harvest((2 * dt) / ((PIT_TO - PIT_IN) / PIT_V + STOP));
  else if (v > 10 && (input.brake || !input.gas))
    harvest((input.brake ? 1 : 0.5) * HARVEST * (r.recharge ? RECHARGE : 1) * dt);
  return 0;
}

// Slipstream: the nearest car up to TOW_M ahead, within WAKE of the same line, tows up to TOW_TOP
// more top speed, and inside DIRTY_M its dirty air takes up to DIRTY of the grip, both fading
// with the gap. Nothing in the pit lane. ponytail: a gap along the lap and a lateral band, not
// real wake geometry.
const TOW_M = 40;
const TOW_TOP = 20 / 3.6;
// How much of the full tow a car is getting, 0 to 1.
export const towShare = (r: Racer) => r.tow / TOW_TOP;
const DIRTY_M = 25;
const DIRTY = 0.05;
const WAKE = 2;
// The car to sit in the tow of: the nearest on the tarmac up to TOW_M ahead and not alongside,
// wherever across the track.
export function towCar(race: Race, r: Racer) {
  const { HALF, LENGTH, ahead, atDist, lateral } = race.track;
  let best: Racer | undefined;
  let gap = TOW_M;
  for (const o of race.racers) {
    const d = ahead(r.p * LENGTH, o.p * LENGTH);
    // Nor one moving over for a blue flag, or it'd be followed rather than passed, nor one much
    // slower, which is to be got round.
    if (
      o === r ||
      o.out ||
      o.pit ||
      o.pitting ||
      o.blue ||
      o.car.v < Math.max(10, r.car.v - 10) ||
      d >= gap
    )
      continue;
    if (d <= 2 * CAR_HALF_LENGTH) continue;
    if (Math.abs(lateral(o.car.x, o.car.y, o.p)) > HALF[atDist(o.p * LENGTH)]!) continue;
    [best, gap] = [o, d];
  }
  return best;
}
function wake(race: Race, r: Racer) {
  const { LENGTH, ahead, lateral } = race.track;
  const at = lateral(r.car.x, r.car.y, r.p);
  let gap = Infinity;
  if (!r.pit)
    for (const o of race.racers) {
      const d = ahead(r.p * LENGTH, o.p * LENGTH);
      if (
        o !== r &&
        !o.out &&
        !o.pit &&
        d > 0 &&
        d < gap &&
        Math.abs(lateral(o.car.x, o.car.y, o.p) - at) < WAKE
      )
        gap = d;
    }
  r.tow = TOW_TOP * Math.max(0, 1 - gap / TOW_M);
  r.dirty = DIRTY * Math.max(0, 1 - gap / DIRTY_M);
}

// Contact between cars: the one behind (not alongside, with the cars' centres over half a car
// apart along the track) is at fault, a racing incident otherwise. It breaks its front wing, and
// in a race a severe one is a time penalty, double if the car ahead punctured or was put out. Not behind the
// Safety Car or in the pit lane.
function collision(race: Race, x: Racer, y: Racer, loss: number[], flat: boolean[]) {
  if (!race.incidents) return;
  const gap = (((x.p - y.p + 1.5) % 1) - 0.5) * race.track.LENGTH;
  if (Math.abs(gap) < CAR_HALF_LENGTH) return;
  const [rear, ahead, hit, was] = gap > 0 ? [y, x, loss[1]!, flat[0]!] : [x, y, loss[0]!, flat[1]!];
  if (rear.pit || ahead.pit || rear.finish !== null) return;
  if (hit > FW_HIT) rearWing(race, rear, hit);
  if (hit <= DENT || race.session || race.laps === 1 || race.neutral || race.t - rear.foulT < 3000)
    return;
  rear.foulT = race.t;
  penalise(
    race,
    rear,
    ahead.out || (ahead.puncture && !was) ? 2 * FOUL : FOUL,
    "Causing a collision",
  );
  if (rear.id === 0) radio(race, pick(LINES.collision));
}
const penalise = (race: Race, r: Racer, add: number, why: string) => {
  r.penalty += add;
  say(race, "penalty", r.id, `${add / 1000} s time penalty · ${code(race, r)} · ${why}`);
};
// How far ahead of `m` (metres) the `n`th corner from there is.
const cornersEnd = ({ CORNERS, LENGTH }: Track, m: number, n: number) =>
  CORNERS.map((c) => (c.at - m + LENGTH) % LENGTH).sort((a, b) => a - b)[n - 1]!;
// The seconds a clean car takes from `from` to `to` m of race distance, on the racing line.
// ponytail: capped at TOP, so the 2026 power's extra speed counts as a little time gained.
function cleanTime({ atDist, limitAt }: Track, from: number, to: number, g: number) {
  let secs = 0;
  for (let m = from; m < to; m += 5) secs += Math.min(5, to - m) / limitAt(atDist(m), g, 1);
  return secs;
}
// Leaving the track and coming back (called each frame with whether all four wheels are off, in a
// race, not behind the Safety Car or in the pit lane, and not when pushed off). Getting LIFT m past
// the rejoin CUT seconds sooner than a clean car could is a shortcut, unless the track limits have
// already cost time: 5 s, or, if it took a place from a car that was ahead at the start, that
// place is owed back (see owing). `g` is the grip the clean car has.
function cutting(race: Race, r: Racer, off: boolean, g: number) {
  if (off && !r.off && !r.cut) {
    if (race.session || race.laps === 1 || race.neutral || r.pit || race.t - r.touchT <= 1000)
      return;
    const ahead = race.racers.filter((o) => o !== r && !o.out && !o.pit && o.dist > r.dist);
    r.cut = { from: r.dist, t: race.t, ahead: ahead.map((o) => o.id), until: Infinity };
    return;
  }
  if (!r.cut) return;
  const { from, t, ahead } = r.cut;
  const gained = () => cleanTime(race.track, from, r.dist, g) - (race.t - t) / 1000;
  if (off) r.cut.until = Infinity;
  else if (r.off) {
    r.cut.until = r.dist + LIFT;
    if (r.id === 0 && r.strikes < 4 && gained() >= CUT) radio(race, pick(LINES.lift), false, true);
  }
  // Judged early at the flag or the pit lane, before there's nowhere left to give it back.
  if (off || (r.dist < r.cut.until && r.finish === null && !r.pit)) return;
  r.cut = null;
  if (race.neutral || r.strikes >= 4 || gained() < CUT) return;
  const passed = race.racers
    .filter((o) => ahead.includes(o.id) && !o.out && o.dist < r.dist)
    .sort((a, b) => b.dist - a.dist)[0];
  if (!passed) {
    r.strikes--;
    return penalise(race, r, FOUL, "Gaining an advantage off track");
  }
  const end = r.dist + cornersEnd(race.track, r.p * race.track.LENGTH, GIVE_CORNERS);
  r.owe = { id: passed.id, until: end, t: race.t };
  say(race, "flag", r.id, `${code(race, r)} · Give the position back to ${code(race, passed)}`);
  if (r.id === 0) radio(race, pick(LINES.giveBack)(code(race, passed)));
}
// A place owed back is given once the car has passed again (or is gone, or the Safety Car's out);
// otherwise, once it's through GIVE_CORNERS corners, the car takes 10 s instead.
function owing(race: Race, r: Racer) {
  if (!r.owe) return;
  const o = race.racers.find((x) => x.id === r.owe!.id);
  if (!o || o.out || o.dist > r.dist || race.neutral || r.finish !== null) {
    if (o && !o.out && o.dist > r.dist && r.id === 0) radio(race, pick(LINES.gaveBack));
    r.owe = null;
  } else if (r.dist > r.owe.until) {
    r.owe = null;
    r.strikes--;
    penalise(race, r, 2 * FOUL, "Gaining an advantage off track");
  }
}
// A hit from behind took `hit` m/s off a car: its front wing's damaged, or torn off by a big one.
// Over half gone, the team calls it in at the first chance, as for a puncture.
function rearWing(race: Race, r: Racer, hit: number) {
  if (r.out) return;
  const was = r.frontWing;
  r.frontWing = hit > FW_OFF ? 0 : Math.max(0, was - (hit - FW_HIT) / FW_OFF);
  if (r.frontWing === was) return;
  if (r.id === 0) radio(race, pick(r.frontWing ? LINES.wing : LINES.wingOff));
  if (
    r.frontWing >= 0.5 ||
    race.session ||
    r.puncture ||
    r.pitting ||
    r.pit ||
    r.stops.some((n) => n > r.laps)
  )
    return;
  [r.stops, r.plan] = [[firstChance(race, r)], [r.tyre, nextSet(race, r)]];
  if (r.id === 0) boxCall(race, r, pick(LINES.wingBox), true);
}
// A hit that cost a car `loss` m/s: out of the race over `limit`, lasting damage over DENT, and car
// to car it can puncture a tyre. Nudges queueing in the pit lane don't count.
function impact(race: Race, r: Racer, loss: number, limit: number) {
  if (!race.incidents || r.out || r.pit || r.finish !== null) return;
  if (loss >= limit) return retire(race, r, "Crash", true);
  if (loss > DENT) r.damage = Math.min(DAMAGE, r.damage + (0.05 * (loss - DENT)) / (limit - DENT));
  if (limit === SMASH && loss > 8 && race.rand() < 0.08) puncture(race, r);
}
// A puncture, on a wheel picked at random by a hit (with Math.random: it's only shown, so it
// leaves the race's dice alone) or the most worn as a set runs out: with damage too it's the end,
// else the car boxes at the first chance.
function puncture(race: Race, r: Racer, worn = false) {
  if (r.puncture) return;
  r.puncture = true;
  r.flat = worn ? r.wear.indexOf(Math.min(...r.wear)) : Math.floor(Math.random() * 4);
  say(race, "out", r.id, `Puncture · ${code(race, r)}`);
  if (r.damage > 0.1) {
    [r.failAt, r.fault] = [r.dist + 1, "Puncture damage"];
    return;
  }
  if (race.session) {
    if (r.id === 0) radio(race, pick(LINES.puncture));
    return goIn(race, r);
  }
  [r.stops, r.plan] = [[firstChance(race, r)], [r.tyre, nextSet(race, r)]];
  if (r.id === 0) boxCall(race, r, pick(LINES.puncture), true);
}
// Covering the undercut: a rival within about two seconds that has just stopped brings a car in
// this lap, if its own stop's within three laps anyway. ponytail: "two seconds" is 150 m either
// side of where it was before its stop.
function cover(race: Race, r: Racer) {
  const { LENGTH, STOP_LAPS } = race.track;
  const k = r.stops.findIndex((n) => n > r.laps);
  const next = r.stops[k];
  if (next === undefined || next - r.laps > 3 || next === r.laps + 1) return;
  const near = race.racers.some((o) => {
    const d = o.dist - r.dist;
    return (
      o !== r &&
      !o.out &&
      o.stints.length > 1 &&
      o.set >= r.laps - 1 &&
      o.set > r.set &&
      d < 150 &&
      d > -STOP_LAPS * LENGTH - 150
    );
  });
  if (near) r.stops[k] = r.laps + 1;
}
// Racing again: the wrecks are cleared away.
function green(race: Race) {
  race.neutral = null;
  for (const r of race.racers) [r.wreck, r.unlap, r.waved] = [false, false, false];
  say(race, "sc", -1, "Green flag");
}
// Under a Safety Car or VSC the team drives your car, until it's ending (the Safety Car's in this
// lap, or the VSC's last seconds) or, if you've asked to box, until the stop's done; in qualifying
// your out-lap if you've asked, and the in-lap. Then HAND ms more, counting down, as it hands
// your car back; down the pit lane too.
const HAND = 3000;
const teamHas = (race: Race, r: Racer) =>
  r.box ||
  !!race.auto ||
  !!race.session?.team ||
  (!!race.neutral && (!race.neutral.ending || (!!race.neutral.owed && !!race.sc)));
export const teamDriving = (race: Race, r: Racer) =>
  r.id === 0 && r.finish === null && !r.out && (teamHas(race, r) || race.hand > 0);
// The seconds to go before your car's yours, or 0.
export const handingBack = (race: Race) => (race.hand < Infinity ? Math.ceil(race.hand / 1000) : 0);
// A simulated session: the team drives your car as the computer drives its own, boxing on the
// laps the plan stops at.
export function simInput(race: Race) {
  const me = race.racers[0]!;
  if (me.stops.includes(me.laps + 1) && !me.pitting) me.box = true;
  return aiInput(me, race);
}
// Asking the team to box, or not, while it drives you: until you're in the lane.
export function toggleBox(race: Race) {
  const me = race.racers.find((r) => r.id === 0);
  if (!me || me.pit || !teamDriving(race, me)) return;
  me.box = !me.box;
  me.stay = !!race.auto && !me.box;
  if (!me.box) me.pitting = false;
}
// E in a race: the team drives your car until you press it again, boxing as it calls (B calls a
// stop off, until its next call). Taking it back drops a stop not yet started, unless it's for a
// Safety Car or VSC, where the team has the car anyway.
export function toggleAuto(race: Race) {
  const me = race.racers.find((r) => r.id === 0);
  if (!me || me.out || me.finish !== null) return;
  race.auto = !race.auto;
  me.stay = false;
  if (race.auto) return radio(race, pick(LINES.auto));
  if (!race.neutral && !me.pitting) me.box = false;
  // The call that goes with the Safety Car's ending has been and gone.
  if (race.neutral?.ending && !race.neutral.owed) radio(race, pick(LINES.yours));
}
// The Safety Car or VSC is ending: the team hands your car back, unless it's taking you in. Then
// the call waits: it drives you out of the pits and on until the Safety Car's gone, and says it
// as it hands back.
function handover(race: Race, why: string) {
  const me = race.racers.find((r) => r.id === 0);
  const driving = me && teamDriving(race, me);
  const n = race.neutral!;
  n.ending = true;
  n.owed = driving && me.box && !race.auto ? why : undefined;
  if (driving && !me.box && !race.auto) radio(race, pick(LINES.handover)(why));
}
// The Safety Car, VSC and blue flags for a frame: drives the Safety Car, ends a VSC, and sets
// every car's cap and blue flag.
function neutralise(race: Race, dt: number) {
  const { LENGTH, PIT_IN, ahead: fwd, atDist, lateral, limitAt, nearest, pointAt } = race.track;
  const rs = race.racers.filter((r) => !r.out);
  const m0 = (r: Racer) => r.p * LENGTH;
  for (const r of rs) [r.cap, r.blue] = [Infinity, 0];
  const n = race.neutral;
  const pace = (m: number) => Math.min(SC_TOP, SC_PACE * limitAt(atDist(m + 5), 1));
  if (n?.kind === "vsc") {
    if (!n.ending && race.t > n.end - 5000) {
      handover(race, "VSC ending");
      say(race, "sc", -1, "VSC ending");
    }
    if (race.t >= n.end) green(race);
    else for (const r of rs) r.cap = VSC_V;
  }
  const sc = race.sc;
  if (sc && n) {
    const { PIT_FROM, PIT_OUT, PIT_TO, atDist, pitOffset } = race.track;
    const m = sc.p * LENGTH;
    // Down the lane at its own speed; out on track it dawdles until the leader's caught it.
    const want = sc.lane ? SC_JOIN : sc.caught || n.ending ? pace(m) : SC_WAIT;
    const look = m + 10 + sc.car.v * 0.25;
    const steer = aim(sc.car, pointAt(look, sc.lane ? pitOffset(atDist(look)) : 0));
    step(sc.car, { gas: sc.car.v < want, brake: sc.car.v > want + 1, steer }, dt, false, 1, TOP);
    const p = nearest(sc.car.x, sc.car.y, sc.p).p;
    sc.driven += fwd(m, p * LENGTH);
    if (sc.caught) sc.run += fwd(m, p * LENGTH);
    sc.p = p;
    if (sc.lane === "out" && race.track.signed(p) > PIT_OUT) sc.lane = null;
    // Whoever it picks up that isn't the leader is waved past. ponytail: should the leader never
    // get there (stuck in the pits), the queue counts as formed after SC_LOST laps.
    if (!sc.caught && !sc.lane) {
      const queue = rs.filter((r) => r.held && !r.pit);
      const gapTo = (r: Racer) => fwd(r.p * LENGTH, p * LENGTH);
      const near = queue.filter((r) => gapTo(r) < SC_PICK).sort((a, b) => gapTo(a) - gapTo(b))[0];
      const first = queue.slice().sort((a, b) => b.dist - a.dist)[0];
      if ((near && near === first) || sc.driven > SC_LOST * LENGTH) sc.caught = true;
      else if (near) {
        if (!rs.some((o) => o.waved)) say(race, "sc", -1, "Safety Car waving cars past");
        [near.unlap, near.waved, near.held] = [true, true, false];
        if (near.id === 0) radio(race, pick(LINES.wavedBy), false, true);
      }
    }
    // Lapped cars may overtake, F1's way: half a lap in, every lapped car goes by the queue and
    // the Safety Car and round to the back of the queue, and it's in once the last is back.
    const lead = rs.reduce((a, b) => (b.dist > a.dist ? b : a));
    const down = (r: Racer) =>
      Math.round((lead.dist - r.dist - fwd(r.p * LENGTH, lead.p * LENGTH)) / LENGTH);
    if (!n.wave && sc.run > LENGTH / 2) {
      n.wave = true;
      const lapped = rs.filter((r) => r.finish === null && down(r) > 0);
      if (race.laps - lead.laps > UNLAP_LAPS && lapped.length) {
        for (const r of lapped) [r.unlap, r.held] = [true, false];
        say(race, "sc", -1, "Lapped cars may overtake");
        if (lapped.some((r) => r.id === 0)) radio(race, pick(LINES.unlap));
      }
    }
    for (const r of rs) {
      if (!r.unlap) continue;
      const tail = rs.some((o) => o.held && !o.pit && fwd(m0(r), o.p * LENGTH) < REJOIN);
      const back = r.waved ? sc.caught && tail : down(r) <= 0 && tail;
      if (back || sc.run > UNLAP_MAX * LENGTH) {
        [r.unlap, r.waved, r.held] = [false, false, true];
        if (r.id === 0) radio(race, pick(LINES.rejoin));
      }
    }
    if (!n.ending && sc.run > 0.75 * LENGTH && !rs.some((r) => r.unlap)) {
      handover(race, "Safety Car's in this lap");
      say(race, "sc", -1, "Safety Car in this lap");
    }
    // Back in down the lane, gone once it's at the boxes.
    const s = race.track.signed(p);
    if (n.ending && !sc.lane && s > PIT_IN - 30 && s < PIT_IN) sc.lane = "in";
    if (sc.lane === "in" && s > PIT_FROM && s < PIT_TO) race.sc = null;
  }
  // In the queue nobody passes: each car keeps its distance to the one ahead on track (the Safety
  // Car, for the leader). With the Safety Car in, whoever has nothing close ahead (the leader)
  // runs at its pace to the line.
  const lead = race.sc && !race.sc.lane ? race.sc : null;
  // Still on its way to them: catching up is held to a delta, as F1 holds them.
  const forming = !!race.sc && (race.sc.lane === "out" || (!race.sc.lane && !race.sc.caught));
  for (const r of rs) {
    if (!r.held || r.pit) continue;
    const m = r.p * LENGTH;
    let [gap, v] = lead ? [fwd(m, lead.p * LENGTH), lead.car.v] : [Infinity, 0];
    // Only the leader, with the Safety Car ahead of it, drops back: the rest stay bunched up.
    let toSc = !!lead;
    for (const o of rs) {
      const d = fwd(m, o.p * LENGTH);
      if (o !== r && !o.pit && !o.unlap && d < gap) [gap, v, toSc] = [d, o.car.v, false];
    }
    // The leader, with the Safety Car in the lane, goes when it chooses: you when you're driving,
    // a computer car at its point before the line.
    const go =
      n?.ending &&
      (r.id === 0 && !teamDriving(race, r)
        ? true
        : fwd(m, 0) < GO_BASE + GO_AGG * driver(race, r.id).aggression);
    const queued =
      lead || gap < 300
        ? behind(v, gap - (n?.ending && toSc ? SC_BUFFER : 0), carGrip(race, r))
        : forming
          ? CATCH_V
          : go
            ? Infinity
            : pace(m);
    r.cap = forming ? Math.min(CATCH_V, queued) : queued;
  }
  for (const r of rs)
    if (r.unlap)
      r.cap = Math.min(
        r.waved ? CATCH_V : Infinity,
        UNLAP_PACE * limitAt(atDist(m0(r) + 5), carGrip(race, r)),
      );
  if (race.neutral || rs.some((r) => r.held)) return;
  // Blue flags: a car a lap or more up, up to 60 m behind on track and closing (over CLOSE_T s,
  // so not just braking later), is let by, lifting to BLUE_V at the least: held to the car
  // behind's speed alone, it stops when that car slows behind it, and the pair stop dead in a
  // corner. A lapped car pulling away from it, having unlapped itself, keeps the place.
  for (const r of rs) {
    let near: Racer | undefined;
    let gap = 60;
    if (!r.pit && r.finish === null)
      for (const o of rs) {
        // In qualifying, any car on a push lap when this one isn't.
        const up = race.session
          ? onPush(race, o) && !onPush(race, r)
          : o.dist - r.dist > LENGTH / 2;
        const d = fwd(o.p * LENGTH, r.p * LENGTH);
        if (up && !o.pit && o.finish === null && d <= gap) [near, gap] = [o, d];
      }
    if (!near) {
      r.close = 0;
      if (r.id === 0) race.eng.blue = -1;
      continue;
    }
    r.close += (near.car.v - r.car.v - r.close) * Math.min(1, dt / CLOSE_T);
    if (r.close <= 0) continue;
    const side = lateral(r.car.x, r.car.y, r.p) - lateral(near.car.x, near.car.y, near.p);
    r.blue = Math.sign(side) || 1;
    if (r.id === 0 && race.eng.blue !== near.id) {
      race.eng.blue = near.id;
      radio(race, pick(race.session ? LINES.push : LINES.blue)(code(race, near)));
    }
    // In qualifying getting out of the way is up to you, unless the team's driving.
    if (r.id || !race.session || race.session.auto || teamDriving(race, r))
      r.cap = Math.min(r.cap, Math.max(BLUE_V, near.car.v - 6));
  }
}

// How hard a frame works tyre k, 1 as a set's average: `turn` is what the steering asked of the
// grip (step), turning right with the left tyres on the outside.
const tyreLoad = (k: number, input: Input, turn: number) => {
  const u = Math.min(1, Math.abs(turn));
  const pedal = (input.brake ? BRAKING : 0) - (input.gas ? TRACTION : 0);
  const [front, left] = [k < 2 ? 1 : -1, k % 2 === 0];
  return 1 + (left === turn > 0 ? LOAD : -LOAD) * u + front * (FRONT * u + pedal);
};
// A frame's wear over `ds` m (see TYRES), with `edge` how far past the tarmac the car is. A tyre
// over its window wears quicker, and wet tyres on a dry road much quicker.
function wearTyres(
  race: Race,
  r: Racer,
  input: Input,
  turn: number,
  edge: number,
  ds: number,
  water: number,
) {
  const base =
    (lapWear(r.tyre, race.laps, race.track) / race.track.LENGTH) * ds * waterWear(r.tyre, water);
  const grass = allFourOff(edge) ? GRASS * ds : 0;
  let lost = 0;
  r.wear = r.wear.map((w, k) => {
    const d = base * tyreLoad(k, input, turn) * (1 + HOT_WEAR * hotShare(r.temps[k]!)) + grass;
    lost += d / 4;
    return Math.max(0, w - d);
  });
  r.life = Math.max(0, r.life - lost);
}

// A frame's heat over `ds` m. A cold tyre climbs to the window over a share of a lap, softs
// quickest. In it, each tyre heads over TAU m for LOW_T plus what's heating it: cornering and
// braking load (at most 2 of CORNER_HEAT, so clean driving can't take even the hottest compound
// out of the window, and dry pace is as tuned), dirty air (DIRTY_HEAT at the car's bumper) and
// going into a corner over its limit, by more than OVER of it (OVER_HEAT for all of it); wheelspin
// heats the rears, and a dry road heats wet tyres. Water cools every tyre, slicks most, so a slick on
// a wet track falls out of its window from below while a wet tyre needs the water to stay in it.
// ponytail: tyre temperature as one number a wheel, no surface or carcass; add those if heat ever
// needs to come and go on two timescales.
const TAU = 800;
const CORNER_HEAT = 10;
const DIRTY_HEAT = 70;
const OVER = 0.05;
const OVER_HEAT = 2000;
const SPIN_HEAT = 40;
export function heatTyres(
  race: Race,
  r: Racer,
  input: Input,
  turn: number,
  g: number,
  ds: number,
  water = 0,
  spin = 0,
) {
  const { LENGTH, atDist, limitAt } = race.track;
  const { cool, dry, hot, warm } = TYRES[r.tyre];
  if (!HEAT_ON) {
    r.temps = r.temps.map((t) => Math.min(LOW_T, t + ((LOW_T - COLD_T) * ds) / (warm * LENGTH)));
    return;
  }
  const limit = limitAt(atDist(r.p * LENGTH), g, LEVELS[race.level].line);
  const over = Math.abs(turn) < 1 ? 0 : Math.min(0.2, Math.max(0, r.car.v / limit - 1 - OVER));
  // Nobody's working the tyres queueing behind a Safety Car or under a VSC, however close.
  const dirty = r.cap === Infinity ? r.dirty / DIRTY : 0;
  const road = dry * Math.max(0, 1 - water / WET_ROAD) - cool * water;
  const heat = hot * (DIRTY_HEAT * dirty + OVER_HEAT * over) + road;
  const u = Math.min(1, Math.abs(turn));
  r.temps = r.temps.map((t, k) => {
    const load = hot * CORNER_HEAT * Math.max(0, u + tyreLoad(k, input, turn) - 1);
    const want = LOW_T + load + heat + (k > 1 ? SPIN_HEAT * spin : 0);
    if (t < LOW_T && want >= LOW_T)
      return Math.min(LOW_T, t + ((LOW_T - COLD_T) * ds) / (warm * LENGTH));
    return t + ((want - t) * Math.min(ds, TAU)) / TAU;
  });
}

// Overtake Mode's off while the track's wet, as DRS is in F1, and Race Control says when it changes.
function overtakeRule(race: Race) {
  const off = !!race.weather?.any && meanWater(race.weather) >= RAIN;
  if (off === race.otOff) return;
  race.otOff = off;
  if (!race.session)
    say(race, "flag", -1, off ? "Overtake disabled · Wet track" : "Overtake enabled");
}

// Your team's forecast, every LOOK_EVERY ms: the water it reads on the coming laps, the chance of
// rain over the next OUTLOOK from how often a few reads of it agree, and the call on the radio when
// rain first looks close, once a spell.
const LOOK_EVERY = 4000;
const OUTLOOK = 4;
const READS = 5;
const RAIN = 0.08;
function outlook(race: Race) {
  const w = race.weather;
  if (!w || (!w.cells.length && !w.any)) return;
  if (race.outlook && race.t - race.outlook.lap < LOOK_EVERY) return;
  const me = race.racers.find((r) => r.id === 0) ?? race.racers[0]!;
  const done = Math.min(me.laps, race.laps - 1);
  const coming = (seed: number) =>
    forecast(
      w,
      lapMs(race),
      // Qualifying counts as a lap long, but its forecast is what the next run's tyre rides on.
      race.laps > 1 ? Math.min(OUTLOOK, race.laps - done) : OUTLOOK,
      seed,
      MISREAD[race.level],
    );
  const water = coming(1);
  let wet = 0;
  for (let k = 0; k < READS; k++) wet += +coming(k + 1).some((x) => x > RAIN);
  const next = water.findIndex((x) => x > RAIN);
  race.outlook = { lap: race.t, water, chance: wet / READS, next };
  const dryNow = meanWater(w) < RAIN;
  if (dryNow && next > 0 && race.rainCall < 0) {
    race.rainCall = done;
    const rains = w.rain.map((_, k) => k);
    const sectors = [0, 1, 2].map((s) =>
      rains.slice(s * 10, s * 10 + 10).reduce((sum, k) => sum + w.water[k]!, 0),
    );
    const worst = sectors.indexOf(Math.max(...sectors)) + 1;
    radio(race, pick(LINES.rain)(next, worst));
  } else if (!dryNow) race.rainCall = -1;
}

// Your split, and whether the team drove any of the lap so far.
export type YourSplit = Split & { team: boolean };
// One frame for every car. `you` is the player's input, or null to hold them (before the lights).
// Returns the player's split, if this frame made one.
export function tick(race: Race, you: Input, dt: number): YourSplit | null {
  race.t += dt * 1000;
  if (race.weather && !race.passenger) tickWeather(race.weather, dt * 1000);
  outlook(race);
  overtakeRule(race);
  // One computer car's plan a frame; it may have stopped or finished by its turn.
  const turn = race.planning.shift();
  if (turn && !turn.out && turn.finish === null && !turn.pitting && !turn.puncture) {
    replan(race, turn);
    cover(race, turn);
  }
  engineer(race);
  const { LENGTH, PIT_IN, PIT_OUT, PIT_SIDE } = race.track;
  const { collide, dirAt, inPit, lateral, nearest, signed } = race.track;
  // Race distance between the checkpoints the gaps are timed at.
  const CP = LENGTH / 50;
  let mine: YourSplit | null = null;
  neutralise(race, dt);
  for (const r of race.racers) {
    // Out of the race: a wreck sits where it stopped, until it's cleared away.
    if (r.out) continue;
    const { car } = r;
    const { edge: e, p } = nearest(car.x, car.y, r.p);
    // Progress only counts small steps, so a jump to another part of the lap doesn't.
    let dp = p - r.p;
    dp -= Math.round(dp);
    const was = r.dist;
    if (Math.abs(dp) < 0.02) r.dist += dp * LENGTH;
    const from = r.p * LENGTH;
    r.p = p;
    r.pit = inPit(car.x, car.y, p);
    const edge = r.pit ? -1 : e;
    const s = signed(p);
    // A breakdown, called on the radio if it's yours: near the pit entry the car limps to its box.
    if (r.finish === null && was < r.failAt && r.dist >= r.failAt) {
      const limp = s > PIT_IN - LIMP && s < PIT_IN - 10;
      if (limp) [r.stops, r.plan] = [[r.laps + 1], [r.tyre, r.tyre]];
      if (r.id === 0)
        radio(race, `${pick(LINES.problem)} ${pick(limp ? LINES.limp : LINES.pullOver)}`);
    }
    const failed = r.dist >= r.failAt;
    // A computer car (or a broken-down one) heads in at the end of a lap it planned to stop on,
    // with that stint's set.
    const due = r.stops.indexOf(r.laps + 1);
    if ((r.id || failed) && due >= 0 && s > PIT_IN - 200 && s < PIT_IN && !r.pitting) {
      r.pitting = true;
      r.fit = r.own ?? r.plan[due + 1] ?? null;
      // The cars either side of you, boxing.
      if (r.id && race.eng.near.includes(r.id) && r.fit)
        radio(race, pick(LINES.rival)(code(race, r), TYRES[r.fit].name), true);
    }
    // On auto drive the team takes its own calls and planned stops, unless you've said stay out.
    if (r.id === 0 && race.auto && !r.stay && r.finish === null && !failed)
      r.box ||= r.boxCall || (due >= 0 && s > PIT_IN - 200 && s < PIT_IN);
    // You, boxing while the team drives you, with the set the crew has out.
    if (r.id === 0 && r.box && s > PIT_IN - 200 && s < PIT_IN && !r.pitting) {
      r.pitting = true;
      r.fit ??= nextSet(race, r);
    }
    if (s > PIT_OUT || s < PIT_IN - 200) r.pitting = false;

    // Anyone in the lane is driven down it: you to your box when the team takes over, and a
    // computer car that strays in without a stop planned, or any car after the flag, straight
    // through. After the flag the team drives you round too, and once you've broken down.
    if (!r.pit) r.through = false;
    else if (!r.pitting && (r.id || r.finish !== null)) r.through = true;
    if (r.pit) r.pitting = true;
    if (r.id === 0) {
      if (r.pitting || r.unlap || teamHas(race, r)) race.hand = Infinity;
      else if (race.hand === Infinity) {
        race.hand = HAND;
        // The Safety Car's or VSC's ending has its own call (see handover), held if you boxed.
        const owed = race.neutral?.owed;
        if (race.neutral) race.neutral.owed = undefined;
        if (r.finish === null && !failed && (owed || !race.neutral?.ending))
          radio(race, owed ? pick(LINES.handover)(owed) : pick(LINES.yours));
      } else race.hand = Math.max(0, race.hand - dt * 1000);
    }
    if (r.id === 0) r.teamLap ||= !!race.sim || teamDriving(race, r);
    const input =
      r.id === 0 && race.hand <= 0 && r.finish === null && !failed ? you : aiInput(r, race);
    // Yours again: no longer turning round.
    if (input === you) r.spun = undefined;
    const moved = Math.abs(dp) < 0.02 && dp > 0;
    // Over the line once the Safety Car's in: racing again, the first across bringing the green.
    if (r.held && (!race.sc || race.sc.lane === "in") && moved && p * LENGTH < from) {
      r.held = false;
      if (race.neutral?.kind === "sc") green(race);
    }
    wake(race, r);
    const top =
      power(race, r, from, p * LENGTH, moved, input) + battery(race, r, input, dt) + r.tow;
    const g = carGrip(race, r);
    const v0 = car.v;
    const water = waterUnder(race, r);
    const drive = water ? traction(wetGrip(TYRES[r.tyre].kind, water) * (1 - 0.35 * water), v0) : 1;
    const turn = step(
      car,
      input,
      dt,
      onGrass(edge),
      g,
      top * (1 - r.damage) * r.form * wingTop(r.wing) * race.cars[team(race.seats, r.id >> 1)]!,
      drive,
    );
    r.slide = Math.abs(turn);
    // Held to a Safety Car, the VSC or a blue flag, braking down to it; broken down and limping,
    // slowing gently so nobody runs into the back of it.
    if (car.v > r.cap) car.v = Math.max(0, r.cap, Math.min(car.v, v0 - brakeAt(v0) * g * dt));
    if (failed && car.v > LIMP_V) car.v = Math.max(LIMP_V, Math.min(car.v, v0 - LIMP_BRAKE * dt));
    pitStop(race, r, dt);
    // In qualifying a car at its box is back in the garage.
    if (race.session && r.stop > 0) toGarage(race, r);
    if (r.out) continue;
    const hit = car.v;
    collide(car);
    impact(race, r, hit - car.v, CRASH);
    // Broken down and rolled to a stop.
    if (failed && !r.out && !r.pit && car.v < 0.5) retire(race, r, r.fault);
    if (r.out) continue;
    const v = Math.abs(car.v);
    // ponytail: in qualifying only a push lap wears the set, so the push starts on the new set the
    // quick lap was tuned on (QUALI_WEAR); out-laps really do cost little.
    if (!race.session || race.session.phase[r.id] === "push")
      wearTyres(race, r, input, turn, edge, dt * v, water);
    heatTyres(race, r, input, turn, g, dt * v, water, input.gas ? 1 - drive : 0);
    // On its line, a car clears a little of the water.
    if (race.weather?.any) {
      const m = p * LENGTH;
      const off =
        lateral(car.x, car.y, p) -
        LEVELS[race.level].line * race.track.RACING[race.track.atDist(m)]!;
      if (Math.abs(off) < 2)
        clearLine(race.weather, sectionOf(m, LENGTH), (dt * v * SECTIONS) / LENGTH);
    }
    if (race.incidents && r.life <= 0 && r.finish === null && race.rand() < 0.05 * dt)
      puncture(race, r, true);
    r.wrong = Math.cos(car.h - dirAt(p)) < -0.5 && car.v > 4.2 ? r.wrong + dt : 0;
    // Track limits, once per trip off. The pit lane's side doesn't count, to 30 m past the exit
    // for a car rejoining alongside another, nor being pushed off: contact in the last second
    // excuses it.
    const entry = s > PIT_IN && s < PIT_OUT + 30 && PIT_SIDE * lateral(car.x, car.y, p) > 0;
    const off = allFourOff(edge) && !entry && r.finish === null && r.lap.start !== null;
    if (off && !r.off && race.t - r.touchT > 1000) strike(race, r);
    cutting(race, r, off, grip(1, r.tyre) * wetGrip(TYRES[r.tyre].kind, water));
    owing(race, r);
    r.off = off;
    // On a set near the cliff with no stop planned, the team calls you in anyway.
    const planned = r.stops.some((n) => n > r.laps);
    // Not in the sprint: the set's to last to the flag.
    const cliff = r.life < CLIFF_AT + 0.05 && !sprint(race.laps);
    if (r.id === 0 && cliff && !r.boxCall && !planned && r.laps >= r.hold && r.finish === null)
      boxCall(race, r, pick(LINES.cliff));
    // Into the lane without the call: the team still has a set out.
    if (r.id === 0 && r.pit && !r.served && r.fit === null) {
      r.fit = nextSet(race, r);
      radio(race, `${pick(LINES.unannounced)} ${TYRES[r.fit].name} ready.`);
    }

    // Laps after the flag are cool-down laps and count for nothing.
    // A qualifying out-lap from the garage: past halfway, the line starts its clock.
    if (race.session && r.lap.start === null && r.p > 0.5 && r.p < 0.75) r.lap.halfway = true;
    const unstarted = r.lap.start === null;
    const split = r.finish === null ? lapTick(r.lap, p, edge, race.t, dt * 1000) : null;
    const sec = split?.sector ?? 0;
    if (split?.valid && (!race.sectors[sec] || split.ms < race.sectors[sec]!))
      race.sectors[sec] = split.ms;
    if (split?.lap) {
      r.laps++;
      r.harvested = 0;
      if (r.id) r.form = 1 + FORM * (2 * race.rand() - 1);
      if (split.valid && (!r.best || split.lap < r.best)) r.best = split.lap;
      if (split.valid && (!race.fastest || split.lap < race.fastest.ms)) {
        race.fastest = { id: r.id, ms: split.lap };
        say(race, "fastest", r.id, `Fastest lap · ${driver(race, r.id).code} · ${fmt(split.lap)}`);
      }
      if (r.id === 0) lapCall(race, r, split.lap, split.valid);
      const leaderDone = race.racers.some((o) => o.finish !== null);
      if (r.finish === null && !race.session && (r.laps >= race.laps || leaderDone))
        r.finish = race.t;
      // The team re-plans at the line (not with the car on its way to a stop), and calls you in on
      // the lap you're to stop.
      if (r.finish === null && !race.session && !failed && !r.puncture && !r.pitting) {
        if (r.id && race.weather?.cells.length) race.planning.push(r);
        else if (r.id || r.laps >= r.asked) replan(race, r);
        if (r.id) cover(race, r);
        else if (r.stops.includes(r.laps + 1))
          boxCall(
            race,
            r,
            !legalSets(r.stints) && r.laps >= race.laps - 3
              ? pick(LINES.compound)
              : pick(LINES.box),
          );
        if (!r.id) stopCalls(race, r);
      }
    }
    if (race.session) timeLap(race, r, split, unstarted && r.lap.start !== null);
    if (r.id === 0) {
      mine = split && { ...split, team: r.teamLap };
      // A new lap's the next driver's: at the line, or a clock started from the garage.
      if (split?.lap || (unstarted && r.lap.start !== null)) r.teamLap = false;
    }
    const cp = Math.floor(r.dist / CP);
    if (cp > r.cp && r.finish === null) {
      [r.cp, r.cpT] = [cp, race.t];
      race.cps[cp] ??= race.t;
    }
  }
  const rs = race.racers;
  for (let a = 0; a < rs.length; a++)
    for (let b = a + 1; b < rs.length; b++) {
      // ponytail: wrecks aren't solid, so nobody piles into one; the computer steers round them.
      const [x, y] = [rs[a]!, rs[b]!];
      if (x.out || y.out) continue;
      // Cars far apart round a crossover lap are one over the other, not touching.
      const round = Math.abs(((x.p - y.p + 1.5) % 1) - 0.5) * LENGTH;
      if (race.track.CROSSOVER && round > 300) continue;
      // How fast they were closing, along the line between them.
      const [vx, vy] = [x.car.v, y.car.v];
      if (!bump(x.car, y.car, !x.pit && !y.pit)) continue;
      x.touchT = y.touchT = race.t;
      const flat = [x.puncture, y.puncture];
      impact(race, x, vx - x.car.v, SMASH);
      impact(race, y, vy - y.car.v, SMASH);
      collision(race, x, y, [vx - x.car.v, vy - y.car.v], flat);
    }
  // Done once every car has taken the flag or is out, or, should one never get there, three
  // average laps after the winner.
  const won = Math.min(...rs.map((r) => r.finish ?? Infinity));
  if (race.session) return mine;
  if (rs.every((r) => r.finish !== null || r.out) || race.t - won > (3 * won) / race.laps)
    race.done = true;
  return mine;
}

export const wrongWay = (r: Racer) => r.wrong > 1;

// Running order: finishers by time with penalties added, then everyone else by distance, and
// the cars out of the race last.
// Once the flag's out, by laps first, as the classification has it, so a lapped car taking the
// flag just behind the winner doesn't pass one with a penalty: a car still running finishes on
// the lap it's on.
const flagLaps = (r: Racer) => (r.finish !== null ? r.laps : r.laps + 1);
export const order = (race: Race) =>
  race.racers
    .slice()
    .sort(
      (a, b) =>
        +!!a.out - +!!b.out ||
        (a.finish !== null || b.finish !== null
          ? flagLaps(b) - flagLaps(a) ||
            (a.finish ?? Infinity) + a.penalty - ((b.finish ?? Infinity) + b.penalty)
          : b.dist - a.dist),
    );
// Seconds behind the leader, from when each passed the same checkpoint; once in on the lead lap,
// from the winner's flag with penalties added, as the classification will have it.
export const gap = (race: Race, r: Racer) => {
  const timed = r.cp < 0 ? 0 : (r.cpT - race.cps[r.cp]!) / 1000;
  if (r.finish === null) return timed;
  const most = Math.max(...race.racers.map((o) => (o.finish !== null ? o.laps : 0)));
  // A lapped car's flag time says nothing: it keeps its time at its last checkpoint.
  if (r.laps < most) return timed + r.penalty / 1000;
  const lead = Math.min(
    ...race.racers.map((o) =>
      o.finish !== null && o.laps === most ? o.finish + o.penalty : Infinity,
    ),
  );
  return (r.finish + r.penalty - lead) / 1000;
};

// Final classification once the race is done: lapped cars are shown laps down, and any car that
// never made it to the flag too, placed by the time it would take for the rest at its average
// speed so far. Then the cars out of the race, furthest first, and last any disqualified for
// finishing on a single compound.
export function results(race: Race) {
  const total = race.laps * race.track.LENGTH;
  return race.racers
    .map((r) => {
      const run = r.finish ?? race.t + (total - r.dist) / (Math.max(r.dist, 1) / race.t);
      const time = run + r.penalty;
      const down = race.laps - r.laps;
      const { id, best, penalty, paid, stints, sets, out } = r;
      const dsq = r.finish !== null && !sprint(race.laps) && !legalSets(stints);
      // The slot it started from (1 for pole), and the laps on each set.
      const grid = race.grid.indexOf(id) + 1;
      const stintLaps = sets.map((at, k) => (sets[k + 1] ?? r.laps) - at);
      const stops = stints.length - 1;
      // Behind the leader on the road, for intervals between cars on different laps.
      const behind = gap(race, r);
      return {
        id,
        time,
        down,
        behind,
        best,
        penalty,
        paid,
        stints,
        stintLaps,
        stops,
        out,
        dsq,
        grid,
      };
    })
    .sort((a, b) => +a.dsq - +b.dsq || +!!a.out - +!!b.out || a.down - b.down || a.time - b.time);
}

// F1's points, P1 to P10 in a Grand Prix and P1 to P8 in a sprint, for a classified finish.
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const SPRINT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1];
// A round of a season: the classification as driver ids, and those with no points (out of the
// race or disqualified); since seasons had more to show, its track, the fastest lap's driver and
// the classification itself (older rounds have none of those).
export type Round = {
  order: number[];
  none: number[];
  track?: string;
  fastest?: number | null;
  table?: ReturnType<typeof results>;
  // A sprint weekend's sprint, run before this race.
  sprint?: Round;
};
// The championships after `rounds`: drivers, and teams (by team index, its drivers' points
// together), most points first, ties broken on countback (most wins, then seconds, and so on).
// Sprints (`short` is a season of five-lap races) add points only, `pending` being the current
// weekend's, before its race.
export function standings(
  rounds: Round[],
  short: boolean,
  cars = rounds[0]?.order.length ?? REAL.length,
  pending?: Round,
) {
  const pts = short ? SPRINT_POINTS : POINTS;
  const table = (n: number, of: (id: number) => number) => {
    const rows = [...Array(n).keys()].map((k) => ({
      k,
      points: 0,
      places: Array<number>(cars).fill(0),
    }));
    for (const { order, none } of rounds)
      order.forEach((id, place) => {
        if (none.includes(id)) return;
        const row = rows[of(id)]!;
        row.points += pts[place] ?? 0;
        row.places[place]!++;
      });
    for (const s of [...rounds.map((r) => r.sprint), pending])
      s?.order.forEach((id, place) => {
        if (!s.none.includes(id)) rows[of(id)]!.points += SPRINT_POINTS[place] ?? 0;
      });
    const countback = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
      a.places.reduce((d, _, i) => d || b.places[i]! - a.places[i]!, 0);
    return rows.sort((a, b) => b.points - a.points || countback(a, b) || a.k - b.k);
  };
  return { drivers: table(cars, (id) => id), teams: table(cars / 2, (id) => id >> 1) };
}
