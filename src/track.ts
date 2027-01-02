// Tracks and the car for the drive the start lights unlock. Units are metres, y points down
// (canvas space) and each lap runs from the start line on the main straight. buildTrack turns a
// circuit's data (tracks.ts) into everything the race, the scene and the checks read.

type Pt = [number, number];

// A circuit: its centreline and widths, and the details read off them by hand. Distances are
// metres round the lap from the line (negative counts back from it).
export type TrackDef = {
  id: string;
  name: string;
  // The real lap length, for the check.
  length: number;
  // The Grand Prix's laps, for the race distances that are a share of it.
  laps: number;
  data: [number, number, number, number][];
  // Where the car turns in, and the last apex. `boards` puts 150/100/50 m boards before turn-in.
  corners: { name: string; turnIn: number; at: number; boards: boolean }[];
  // The straights where the wings go flat (Straight Mode), from `from` to `to`, and the line at
  // `detect` that decides Overtake Mode for the zone.
  zones: { detect: number; from: number; to: number }[];
  // The pit lane, right (1) or left (-1) of the main straight. It leaves the track at `in`, is
  // fully out by `from`, starts back at `to` and rejoins at `out`.
  pit: { side: 1 | -1; in: number; from: number; to: number; out: number };
  // Grandstands: centre m round the lap, gap from the tarmac to the stand (negative on the left).
  stands: [m: number, gap: number][];
  // Plants the park.
  seed: number;
  // For the computer's strategy, both measured in race.check.ts: how much a lap slows as the tyres
  // lose grip (lap time goes as grip ^ -grip), and what a stop costs, in fresh-medium laps.
  grip: number;
  stop: number;
  // How hard the track is on tyres, 1 for an average one: they wear this much faster.
  wear: number;
  // The rear wing (race.ts WINGS) quickest round here, 1 (least) to 5 (most), measured in
  // race.check.ts: the team's suggestion and what the computer's strategists aim for.
  wing: number;
  // Pro's and legends' extra grip here, if the shared one (race.ts EDGE) leaves them easier or
  // harder than at Monza; race.check.ts says which.
  f1Edge?: number;
  // How far beyond the tarmac the walls stand, if not RUNOFF: close on a street circuit.
  runoff?: number;
  // What's beyond the walls, if not the park: Monaco's stone blocks, the Strip's towers or sand.
  setting?: "riviera" | "strip" | "desert";
  // Raced at night under floodlights, or from sunset into the night (scene.ts).
  sky?: "night" | "sunset";
  // The Sphere's centre, in track (x, y), where it's the Las Vegas Strip.
  sphere?: [number, number];
  // The lap passes over itself (Suzuka's figure of eight), so where a car is takes more than its
  // position: nearest() is given where it was.
  crossover?: boolean;
  // The centreline's smooth (built from OpenStreetMap, not TUMFTM's), for the corner limits.
  smooth?: boolean;
};

// Unit normal at each point of a closed line, averaged over the segments either side. It points
// to the right of travel.
const normals = (pts: readonly (readonly number[])[]) =>
  pts.map((_, i) => {
    const [ax, ay] = pts[(i - 1 + pts.length) % pts.length]!;
    const [bx, by] = pts[(i + 1) % pts.length]!;
    const l = Math.hypot(bx! - ax!, by! - ay!);
    return [-(by! - ay!) / l, (bx! - ax!) / l] as const;
  });

// Signed curvature (radians per metre) at each point of a closed line of the given length,
// measured over w points either side. Positive bends right (towards +normal), so the outside of
// a corner is at offset(-sign * d).
const curvature = (w: number, pts: readonly Pt[], length: number) =>
  pts.map((_, i) => {
    const N = pts.length;
    const dir = (j: number) => {
      const [ax, ay] = pts[(j + N) % N]!;
      const [bx, by] = pts[(j + 1 + N) % N]!;
      return Math.atan2(by - ay, bx - ax);
    };
    let turn = dir(i + w - 1) - dir(i - w);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    return turn / ((2 * w * length) / N);
  });

// Distance along a closed line to each point; the last entry is the full lap.
const cumulative = (pts: readonly Pt[]) =>
  pts.reduce(
    (acc, [x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length]!;
      acc.push(acc[i]! + Math.hypot(nx - x, ny - y));
      return acc;
    },
    [0],
  );

export const CAR_HALF_WIDTH = 1.3;
// How far beyond the tarmac edge the car is (negative while on it).
export const onGrass = (edge: number) => edge > 0;
export const allFourOff = (edge: number) => edge > CAR_HALF_WIDTH;

// h is where the nose points. A sliding car travels elsewhere: `slip` is how far the nose is
// turned from the direction of travel (radians, positive to the right; unset is 0), and v is the
// speed along the direction of travel. `load` is how much of the grip cornering has built up to
// (-1 to 1, unset is 0). `yaw` is set while contact has the car spinning: how fast the nose is
// being turned (rad/s, positive to the right). Anything that puts a car somewhere new clears all
// three.
export type Car = {
  x: number;
  y: number;
  h: number;
  v: number;
  slip?: number;
  load?: number;
  yaw?: number;
};
// `ot` fires Overtake Mode while it's ready.
// `boost` is held: full deployment wherever you are (race.ts battery).
// `stability` false drives the raw car; unset (computer cars, auto drive, the Safety Car) is on.
export type Input = {
  gas: boolean;
  brake: boolean;
  steer: number;
  ot?: boolean;
  boost?: boolean;
  stability?: boolean;
};

// Roughly F1. Drag cancels the throttle at the top speed, which is lower on grass. Downforce
// makes braking and cornering grip grow with the square of speed, and grip caps how fast the car
// can turn: arrive too fast and it runs wide however hard you steer. Braking, throttle and
// cornering share that grip (a friction ellipse): braking costs turning, and hard throttle at
// low speed steps the rear out. Holding the brake brings the car to a stop and then reverses it.
// ponytail: tuned against the ideal lap in track.check.ts. These are the knobs if it drives wrong.
export const TOP = 95;
const GRASS_TOP = 30;
const ACCEL = 14;
const COAST = 4;
const TURN = 2.4;
const REVERSE = 8;
const REVERSE_TOP = 10;
const DOWNFORCE = 0.0035;
const GRIP = 24.45;
// The friction ellipse. Full braking takes ELLIPSE of the grip sideways too. With stability on,
// the brakes are eased to make room for the cornering asked for, never below BRAKE_MIN of full,
// and the throttle likewise to THROTTLE_MIN.
const ELLIPSE = 0.9;
// The tyres take up cornering load over about this long, in seconds: a dab at the wheel doesn't
// cost any brakes.
const LOAD = 0.15;
const BRAKE_MIN = 0.5;
const THROTTLE_MIN = 0.5;
// The share of the rear's grip full throttle takes at a standstill, none by TRACTION_V.
const TRACTION = 0.9;
const TRACTION_V = 55;
// Sliding: how fast the rear comes round for each unit over the limit, how fast the car grips up
// again (and with opposite lock), the speed a slide scrubs off, and the most a stable car slides.
const SPIN = 8;
const CATCH = 3;
const COUNTER = 6;
const SCRUB = 15;
const STABLE_SLIP = 0.1;
const EASE = 4;
// A contact spin: how fast it dies away, and how far round a car can be caught from once it has,
// further with stability on.
const YAW_DECAY = 2;
const CATCHABLE = 1;
const CATCHABLE_STABLE = 1.4;
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
// What's left of braking while cornering at a share q of the grip, as the stability aid has it.
const brakeShare = (q: number) => Math.max(BRAKE_MIN, Math.sqrt(Math.max(0, 1 - q * q)));
export const brakeAt = (v: number) => 15 + DOWNFORCE * v * v;
export const gripAt = (v: number) => GRIP + DOWNFORCE * v * v;

// g is what's left of the tyres' grip (1 new) and scales cornering and braking. Returns the turn
// the steering asked for as a share of what the grip gives, positive turning right: over 1 in
// either direction the car is sliding. `top` is the speed drag allows, higher with the 2026 power
// on, and `drive` the share of its acceleration the road lets it put down.
export function step(
  car: Car,
  input: Input,
  dt: number,
  grass: boolean,
  g = 1,
  top = TOP,
  drive = 1,
) {
  const v = car.v;
  const stable = input.stability !== false;
  let slip = car.slip ?? 0;
  // The grip the cornering asked for takes, as a share of what there is. None while the wheel's
  // turned into a slide: that's catching it.
  const counter = input.steer * slip < 0 ? Math.abs(input.steer) : 0;
  const ask = (speed: number) =>
    input.steer * TURN * Math.max(-1, Math.min(1, (v < 0 ? -speed : speed) / 12));
  const grip = (speed: number) => (gripAt(speed) * g) / Math.max(speed, 1);
  const lean = counter ? 0 : Math.max(-1, Math.min(1, ask(Math.abs(v)) / grip(Math.abs(v))));
  const load = (car.load ?? 0) + (lean - (car.load ?? 0)) * (1 - Math.exp(-dt / LOAD));
  car.load = load;
  const q = counter ? 0 : Math.abs(load);
  // Each pedal brakes while the car rolls the other way, then drives.
  const braking = (input.brake && v > 0.5) || (input.gas && v < -0.5);
  const pedal = braking ? (stable ? brakeShare(q) : 1) : 0;
  // How much of the rear's grip the throttle takes.
  let rear = 0;
  let throttle = 1;
  if (input.gas && v >= -0.5) {
    rear = (TRACTION * Math.max(0, 1 - Math.abs(v) / TRACTION_V) * drive) / g;
    if (stable && rear > 0) {
      throttle = Math.max(THROTTLE_MIN, Math.min(1, Math.sqrt(1 - q * q) / rear));
      rear *= throttle;
    }
  }

  const drag = v > 0 ? ACCEL / (grass ? GRASS_TOP : top) ** 2 : REVERSE / REVERSE_TOP ** 2;
  let a = -drag * v * Math.abs(v);
  // Spun past sideways, the throttle can't drive the car on and the tyres only drag.
  const backwards = Math.cos(slip) < 0;
  if (input.gas) a += v < -0.5 ? brakeAt(v) * g * pedal : backwards ? 0 : ACCEL * drive * throttle;
  if (input.brake) a -= v > 0.5 ? brakeAt(v) * g * pedal : REVERSE;
  if (!input.gas && !input.brake) a -= COAST * Math.sign(v);
  // A slide scrubs speed off, down to a stop.
  const scrub = SCRUB * (backwards ? 1 : Math.abs(Math.sin(slip))) * g * dt;
  car.v = v + a * dt;
  car.v -= Math.sign(car.v) * Math.min(scrub, Math.abs(car.v));
  // Coasting stops at zero rather than rolling the other way.
  if (!input.gas && !input.brake && Math.sign(car.v) !== Math.sign(v)) car.v = 0;

  // Steering needs some speed to bite, and grip caps the turn rate, less what the brakes are
  // using. Going backwards turns the nose the other way, like a real car.
  const speed = Math.abs(car.v);
  const cap = grip(speed) * Math.sqrt(1 - (pedal * ELLIPSE) ** 2);
  const turn = ask(speed);
  // Opposite lock catches the slide rather than bending the path.
  const path =
    Math.max(-cap, Math.min(cap, turn)) * (counter ? Math.max(0, 1 - Math.abs(slip) / 0.3) : 1);
  const course = car.h - slip + path * dt;
  // Past the limit of the rear it comes round, the way it's already sliding or else the way it's
  // turning. Lifting or opposite lock turns the nose back to the way it's travelling, and under
  // 1 m/s it snaps there.
  const excess = car.v > 0 && rear > 0 ? Math.max(0, Math.hypot(q, rear) - 1) : 0;
  let yaw = car.yaw;
  if (yaw !== undefined) {
    // Spun by contact: neither the tyres nor stability hold it until the turning has died away.
    slip += yaw * dt;
    yaw *= Math.exp(-(YAW_DECAY + COUNTER * counter) * dt);
  } else {
    if (excess > 0 && !counter) slip += SPIN * excess * Math.sign(slip || turn) * dt;
    else slip *= Math.exp(-(CATCH + COUNTER * counter) * dt);
    // Stability switched on mid-slide eases it in rather than snapping the nose round.
    const most = stable ? Math.max(STABLE_SLIP, Math.abs(car.slip ?? 0) - EASE * dt) : Math.PI;
    slip = Math.max(-most, Math.min(most, slip));
  }
  if (yaw === undefined && Math.abs(slip) < 1e-3) slip = 0;
  // A car that stops stays facing where it faces.
  car.h = course + slip;
  slip = wrap(slip);
  const caught = stable ? CATCHABLE_STABLE : CATCHABLE;
  if (yaw !== undefined && Math.abs(yaw) < 0.5 && Math.abs(slip) < caught) yaw = undefined;
  if (speed < 1) yaw = undefined;
  if (speed < 1) slip = 0;
  car.slip = slip;
  car.yaw = yaw;
  car.x += Math.cos(course) * car.v * dt;
  car.y += Math.sin(course) * car.v * dt;
  const over = turn / cap;
  return Math.sign(over || slip) * Math.max(Math.abs(over), Math.abs(slip) * 12);
}

// Shown in the HUD.
export const gear = (v: number) =>
  v < -0.5 ? "R" : Math.min(8, Math.max(1, 1 + Math.floor((v / TOP) * 8)));

// Profiles every 0.05 of grip from MOST (softs, a legend's extra grip and the most wing) down to
// 0.3 (slicks on a soaked track), blended between. Downforce means the fast corners lose more than √grip would
// say, so it's worth the ~20k sums at load.
const MOST = 1.6;
const STEPS = 27;
const grips = (k: number) => MOST - k * 0.05;
// The racing line keeps this far from the tarmac edge.
const LINE_MARGIN = 1.6;

// Everything beside the track. Walls stand RUNOFF beyond the tarmac on both sides, unless the
// circuit sets its own.
export const RUNOFF = 20;
const WALL_HALF_THICK = 0.45;
export const STAND_HALF = 11;
// The car collides as a circle. ponytail: a 5.5 m car as a circle overlaps a little at the nose
// and tail; use two circles if it looks wrong.
const CAR_R = 1.6;
// Kerbs go on corners tighter than this radius.
export const KERB_R = 250;
export const PIT_HALF = 3.5;
// Along the flat of the lane the boxes sit in a working lane WORK further out than the fast
// lane, so a car at its box is out of the way of the cars going by.
export const WORK = 5.5;

// mulberry32, so the park is planted the same way every time.
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Indices 0..n-1 bucketed into CELL m squares by each one's box ([x0, y0, x1, y1]) grown by pad,
// for the lookups every car makes every frame. A cell lists every index whose padded box touches
// it, in order, so a search over a cell's list finds what a search over all of them would within
// pad of the box.
const CELL = 25;
const cellKey = (cx: number, cy: number) => cx * 100003 + cy;
function grid(n: number, box: (i: number) => readonly number[], pad: number) {
  const cells = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const [x0, y0, x1, y1] = box(i) as [number, number, number, number];
    for (let cx = Math.floor((x0 - pad) / CELL); cx <= Math.floor((x1 + pad) / CELL); cx++)
      for (let cy = Math.floor((y0 - pad) / CELL); cy <= Math.floor((y1 + pad) / CELL); cy++) {
        const k = cellKey(cx, cy);
        const list = cells.get(k);
        if (list) list.push(i);
        else cells.set(k, [i]);
      }
  }
  const none: number[] = [];
  return (x: number, y: number) =>
    cells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL))) ?? none;
}

export function buildTrack(def: TrackDef) {
  // The source centreline isn't quite central, so shift each point half the difference between
  // its two widths. Then the track is HALF[i] either side of PATH[i], never under 9.5 m: three of
  // the 3 m-wide cars abreast, with a little room.
  const RAW_NORMALS = normals(def.data);
  const PATH = def.data.map(([x, y, right, left], i): Pt => {
    const [nx, ny] = RAW_NORMALS[i]!;
    return [x + (nx * (right - left)) / 2, y + (ny * (right - left)) / 2];
  });
  const HALF = def.data.map(([, , right, left]) => Math.max(4.75, (right + left) / 2));
  const N = PATH.length;
  // Distance along the lap to each point; CUM[N] is the full lap.
  const CUM = cumulative(PATH);
  const LENGTH = CUM[N]!;
  // The point a given distance round the lap, by bisection: it's called thousands of times a
  // frame.
  const atDist = (m: number) => {
    const d = ((m % LENGTH) + LENGTH) % LENGTH;
    let [lo, hi] = [0, N];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (CUM[mid]! > d) hi = mid;
      else lo = mid;
    }
    return lo;
  };

  const NORMALS = normals(PATH);
  // The centreline pushed sideways by d, or by d(i) at each point: the road edges, kerbs, gravel
  // and barrier lines. Positive is to the right of travel.
  const offset = (d: number | ((i: number) => number)) =>
    PATH.map(([x, y], i): Pt => {
      const k = typeof d === "number" ? d : d(i);
      return [x + NORMALS[i]![0] * k, y + NORMALS[i]![1] * k];
    });

  // Smooth, for placing kerbs, gravel and trees.
  const CURVE = curvature(5, PATH, LENGTH);

  // Distance from the centreline and from the tarmac edge, and how far round the lap (0 to 1) the
  // nearest point is. The segments within NEAR m of (x, y)'s cell first: a car is never that far
  // from the centreline, and if one of them is within NEAR it's nearer than any outside. Otherwise
  // all ~1,400.
  const NEAR = 40;
  const segments = grid(
    N,
    (i) => {
      const [[ax, ay], [bx, by]] = [PATH[i]!, PATH[(i + 1) % N]!];
      return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
    },
    NEAR,
  );
  const all = [...Array(N).keys()];
  // On a crossover track `from`, a car's progress last frame, keeps it on its own part of the lap
  // where another passes over it: the nearest point within SAME m round the lap of there, unless
  // that's further off than FAR, when the car really has gone somewhere else.
  const SAME = 100;
  const FAR = 30;
  function nearest(x: number, y: number, from?: number) {
    const at = segments(x, y);
    if (def.crossover && from !== undefined) {
      const same = scan(
        x,
        y,
        at.filter((i) => Math.abs(((CUM[i]! / LENGTH - from + 1.5) % 1) - 0.5) * LENGTH < SAME),
      );
      if (same.dist <= FAR) return same;
    }
    const near = scan(x, y, at);
    return near.dist <= NEAR ? near : scan(x, y, all);
  }
  function scan(x: number, y: number, at: number[]) {
    let best = Infinity;
    let p = 0;
    let half = 0;
    for (const i of at) {
      const [ax, ay] = PATH[i]!;
      const [bx, by] = PATH[(i + 1) % N]!;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
      const d2 = (ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2;
      if (d2 < best) {
        best = d2;
        p = (CUM[i]! + t * Math.sqrt(len2)) / LENGTH;
        half = HALF[i]! * (1 - t) + HALF[(i + 1) % N]! * t;
      }
    }
    const dist = Math.sqrt(best);
    return { dist, p, edge: dist - half };
  }

  // The fastest the car can be at each point and still make every corner ahead under full
  // braking: the corner speed where grip matches v²/R, then braking distances worked back from
  // each corner. Curvature over a short window, so the chicanes keep their bite, and the tightest
  // within 15 m either side, so the limit never promises more than the apex allows. On a smooth
  // centreline, the tighter of that and the circle (as for the racing line, below): the short
  // window understates a steady bend by a quarter (its turn spans one segment fewer than it
  // divides by), which TUMFTM's wiggles happen to make up for, and alone it ran a car on the limit
  // off through Lusail's long corners.
  const circle = (a: Pt, b: Pt, c: Pt) => {
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
    return Math.abs((2 * cross) / (l * Math.hypot(a[0] - c[0], a[1] - c[1])));
  };
  const SHARP = curvature(2, PATH, LENGTH).map((k, i) =>
    def.smooth
      ? Math.max(Math.abs(k), circle(PATH[(i - 4 + N) % N]!, PATH[i]!, PATH[(i + 4) % N]!))
      : Math.abs(k),
  );
  // The profile for tyres with grip g (1 new): grip and braking both scale with it, and braking
  // gives up what the cornering there is using. Along the centreline unless given another line's
  // curvature and distances.
  const profile = (g: number, sharp = SHARP, cum = CUM) => {
    const corner = sharp.map((_, i) => {
      let k = 0;
      for (let j = -3; j <= 3; j++) k = Math.max(k, sharp[(i + j + N) % N]!);
      const r = 1 / Math.max(k, 1e-6);
      const d = g * DOWNFORCE * r;
      return d >= 1 ? TOP : Math.min(TOP, Math.sqrt((g * GRIP * r) / (1 - d)));
    });
    const limit = corner.slice();
    for (let pass = 0; pass < 2; pass++)
      for (let i = N - 1; i >= 0; i--) {
        const next = limit[(i + 1) % N]!;
        const ds = cum[i + 1]! - cum[i]!;
        const q = Math.min(1, (next * next * sharp[(i + 1) % N]!) / (g * gripAt(next)));
        const brake = g * brakeAt(next) * brakeShare(q);
        limit[i] = Math.min(corner[i]!, Math.sqrt(next * next + 2 * brake * ds));
      }
    return limit;
  };
  const LIMIT = profile(1);
  const WORN = Array.from({ length: STEPS }, (_, k) => profile(grips(k)));

  // The racing line: how far right of the centreline to drive at each point, for the least
  // curvature the width allows with LINE_MARGIN to the tarmac edge. Each pass pulls every point
  // towards where its neighbours' bend would put it (half way, as the full step overshoots) and
  // keeps it on the tarmac. 300 passes at load, about 10 ms.
  const RACING: number[] = PATH.map(() => 0);
  const onLine = (j: number): Pt => {
    const i = (j + N) % N;
    return [PATH[i]![0] + NORMALS[i]![0] * RACING[i]!, PATH[i]![1] + NORMALS[i]![1] * RACING[i]!];
  };
  for (let pass = 0; pass < 300; pass++)
    for (let i = 0; i < N; i++) {
      const [a, b, c, d] = [onLine(i - 2), onLine(i - 1), onLine(i + 1), onLine(i + 2)];
      const tx = (-a[0] + 4 * b[0] + 4 * c[0] - d[0]) / 6;
      const ty = (-a[1] + 4 * b[1] + 4 * c[1] - d[1]) / 6;
      const want = (tx - PATH[i]![0]) * NORMALS[i]![0] + (ty - PATH[i]![1]) * NORMALS[i]![1];
      const room = HALF[i]! - LINE_MARGIN;
      RACING[i] = Math.max(-room, Math.min(room, RACING[i]! + (want - RACING[i]!) / 2));
    }
  // The line's own speed profiles, from its curvature and distances.
  const LINE = PATH.map((_, i) => onLine(i));
  const LINE_CUM = cumulative(LINE);
  const LINE_CURVE = curvature(2, LINE, LINE_CUM[N]!);
  // Its curvature is the tighter of the short-window one and the circle through each point and
  // the ones 20 m either side. ponytail: the short window alone smooths the centreline's wiggles
  // away and promised more speed through Monza's Lesmo 1 than the car has the grip for; 20 m is
  // the span that keeps every level clean at full pace in race.check.ts.
  const LINE_SHARP = LINE.map((p, i) =>
    Math.max(Math.abs(LINE_CURVE[i]!), circle(LINE[(i - 4 + N) % N]!, p, LINE[(i + 4) % N]!)),
  );
  const LINE_WORN = Array.from({ length: STEPS }, (_, k) =>
    profile(grips(k), LINE_SHARP, LINE_CUM),
  );

  // The speed limit at point i on tyres with grip g, driving `line` of the way from the
  // centreline (0) to the racing line (1).
  const limitAt = (i: number, g: number, line = 0) => {
    const f = Math.min(STEPS - 1, Math.max(0, (MOST - g) / 0.05));
    const k = Math.min(STEPS - 2, Math.floor(f));
    const at = (w: number[][]) => w[k]![i]! + (w[k + 1]![i]! - w[k]![i]!) * (f - k);
    return line ? at(WORN) + (at(LINE_WORN) - at(WORN)) * line : at(WORN);
  };

  // The track's heading at progress p, and how far right of the centreline (x, y) is there.
  const dirAt = (p: number) => {
    const i = atDist(p * LENGTH);
    const [ax, ay] = PATH[i]!;
    const [bx, by] = PATH[(i + 1) % N]!;
    return Math.atan2(by - ay, bx - ax);
  };
  const lateral = (x: number, y: number, p: number) => {
    const i = atDist(p * LENGTH);
    return (x - PATH[i]![0]) * NORMALS[i]![0] + (y - PATH[i]![1]) * NORMALS[i]![1];
  };
  // The point m metres round the lap (negative counts back from the line), lat to the right.
  const pointAt = (m: number, lat: number): Pt => {
    const i = atDist(m);
    return [PATH[i]![0] + NORMALS[i]![0] * lat, PATH[i]![1] + NORMALS[i]![1] * lat];
  };
  // Metres from the line, negative before it, so the pit lane's numbers read naturally.
  const signed = (p: number) => (p > 0.5 ? p - 1 : p) * LENGTH;

  // The pit lane, on PIT_SIDE of the main straight. It leaves the track before the line, runs 8 m
  // beyond the tarmac behind a pit wall, and rejoins after it. pitOffset and working are signed,
  // like lateral: multiply a distance out from the track by PIT_SIDE.
  const { side: PIT_SIDE, in: PIT_IN, from: PIT_FROM, to: PIT_TO } = def.pit;
  // A car leaves the working lane at pit speed, so it stays out in the exit lane, off the limiter,
  // to get up to speed before it merges. ponytail: a flat 120 m rather than one worked out from
  // the car; cut short where a corner's turn-in comes sooner, so it's not merging into a braking
  // zone.
  const corner = def.corners.reduce((a, c) => {
    const d = (((c.turnIn - def.pit.out) % LENGTH) + LENGTH) % LENGTH;
    return Math.min(a, d);
  }, LENGTH);
  const PIT_OUT = def.pit.out + Math.max(0, Math.min(120, corner - 60));
  const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const pitOffset = (i: number) => {
    const s = signed(CUM[i]! / LENGTH);
    const k =
      s < PIT_FROM
        ? ease((s - PIT_IN) / (PIT_FROM - PIT_IN))
        : ease((PIT_OUT - s) / (def.pit.out - PIT_TO));
    return PIT_SIDE * k * (HALF[i]! + 8);
  };
  const working = (i: number) => {
    const s = signed(CUM[i]! / LENGTH);
    return s > PIT_FROM && s < PIT_TO ? PIT_SIDE * WORK : 0;
  };
  // In the lane: past the tarmac edge and on the fast or working lane, between where it leaves
  // and rejoins.
  const inPit = (x: number, y: number, p: number) => {
    const s = signed(p);
    if (s < PIT_IN || s > PIT_OUT) return false;
    const i = atDist(s);
    const out = PIT_SIDE * lateral(x, y, p);
    const lat = out - PIT_SIDE * pitOffset(i);
    return out > HALF[i]! && lat > -PIT_HALF && lat < PIT_HALF + PIT_SIDE * working(i);
  };
  // A box for each of up to twelve teams (series with eleven use the first eleven), 24 m apart in
  // the working lane from just after the lane is fully out: room for a car pulling out of one not
  // to meet a car turning into the next. A short lane closes them up, to keep the last 10 m
  // before its end.
  const gap = Math.min(24, (PIT_TO - PIT_FROM - 20) / 11);
  const BOXES = Array.from({ length: 12 }, (_, k) => {
    const i = atDist(PIT_FROM + 10 + k * gap);
    // On a path point, so the paint and the stop agree to the centimetre.
    const s = signed(CUM[i]! / LENGTH);
    const [x, y] = pointAt(s, pitOffset(i) + PIT_SIDE * WORK);
    return { s, x, y, h: dirAt(CUM[i]! / LENGTH) };
  });

  // Corners by distance from the line, read off the curvature in the data.
  const CORNERS = def.corners;
  // The corner the car is heading for, until it's past that corner's last apex.
  const nextCorner = (p: number) => (CORNERS.find((c) => c.at > p * LENGTH) ?? CORNERS[0]!).name;
  // Metres from a to b going forward round the lap.
  const ahead = (a: number, b: number) => (((b - a) % LENGTH) + LENGTH) % LENGTH;
  // The corner with the nearest apex either way, for naming where something happened.
  const cornerAt = (p: number) => {
    const m = p * LENGTH;
    const near = (c: (typeof CORNERS)[number]) => Math.min(ahead(m, c.at), ahead(c.at, m));
    return CORNERS.reduce((a, c) => (near(c) < near(a) ? c : a)).name;
  };

  const ZONES = def.zones;
  const inZone = (m: number, z: (typeof ZONES)[number]) => ahead(z.from, m) < ahead(z.from, z.to);

  // Distance boards on the outside of each braking zone, facing the oncoming car, in front of the
  // wall where it's close.
  const BOARD_GAP = Math.min(3, (def.runoff ?? RUNOFF) - 1);
  const BOARDS = CORNERS.filter((c) => c.boards).flatMap((c) =>
    [150, 100, 50].map((m) => {
      const i = atDist(c.turnIn - m);
      const side = -Math.sign(CURVE[atDist(c.turnIn + 20)]!) || -1;
      const [x, y] = offset((j) => side * (HALF[j]! + BOARD_GAP))[i]!;
      const [ax, ay] = PATH[i]!;
      const [bx, by] = PATH[(i + 1) % N]!;
      return { x, y, h: Math.atan2(by - ay, bx - ax), m };
    }),
  );

  // Grandstands, centre the gap plus STAND_HALF beyond the tarmac; (fx, fy) faces the track.
  const STANDS = def.stands.map(([m, gap]) => {
    const i = atDist(m);
    const [x, y] = pointAt(m, Math.sign(gap) * (HALF[i]! + Math.abs(gap) + STAND_HALF));
    const [px, py] = PATH[i]!;
    const l = Math.hypot(px - x, py - y);
    return { x, y, fx: (px - x) / l, fy: (py - y) / l };
  });
  const inStand = (x: number, y: number, margin: number) =>
    STANDS.some(({ x: sx, y: sy, fx, fy }) => {
      const dx = x - sx;
      const dy = y - sy;
      const lim = STAND_HALF + margin;
      return Math.abs(dx * fx + dy * fy) < lim && Math.abs(dy * fx - dx * fy) < lim;
    });

  // How far beyond the tarmac the wall stands at point i on `side` (1 right, -1 left): the
  // circuit's runoff, but never nearer than 3 m outside the pit lane while it's beside the track.
  const RUN = def.runoff ?? RUNOFF;
  const wallGap = (i: number, side: number) => {
    if (side !== PIT_SIDE) return RUN;
    const lane = PIT_SIDE * (pitOffset(i) + working(i)) + PIT_HALF - HALF[i]!;
    return Math.max(RUN, lane + 3);
  };
  // One wall per path segment, dropped wherever the offset line folds back towards the track on
  // the inside of a corner, and where a grandstand stands in for it.
  const WALLS = [1, -1].flatMap((side): [number, number, number, number][] => {
    const pts = offset((i) => side * (HALF[i]! + wallGap(i, side)));
    return pts.flatMap(([ax, ay], i) => {
      const [bx, by] = pts[(i + 1) % N]!;
      const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
      return nearest(mx, my).edge < wallGap(i, side) - 1 || inStand(mx, my, 1)
        ? []
        : [[ax, ay, bx, by]];
    });
  });
  // The pit wall, between the track and the flat of the lane, starting a little after the lane
  // is fully out so a car that turns in late still makes it. It starts at the tarmac's edge and
  // angles out to 4 m beyond it over 20 m, so a car that's late across glances off it into the
  // lane rather than nosing into its end.
  const PIT_WALL = offset((i) => {
    const s = signed(CUM[i]! / LENGTH);
    return PIT_SIDE * (HALF[i]! + 4 * Math.min(1, Math.max(0, (s - PIT_FROM - 20) / 20)));
  });
  for (let i = atDist(PIT_FROM + 20); i !== atDist(PIT_TO); i = (i + 1) % N)
    WALLS.push([...PIT_WALL[i]!, ...PIT_WALL[(i + 1) % N]!]);

  // The park: thickest near the track, where the camera looks. r is the canopy's footprint for a
  // Kenney treeLarge or treeSmall at scale s.
  const xs = PATH.map((p) => p[0]);
  const ys = PATH.map((p) => p[1]);
  const BOX = {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
  };
  const MID = [(BOX.x0 + BOX.x1) / 2, (BOX.y0 + BOX.y1) / 2] as const;
  const TREES: { x: number; y: number; big: boolean; s: number; rot: number; r: number }[] = [];
  const rand = seeded(def.seed);
  const plant = (x: number, y: number, scale: number) => {
    const big = rand() < 0.6;
    const s = scale + rand() * 3;
    TREES.push({ x, y, big, s, rot: rand() * Math.PI * 2, r: (big ? 0.12 : 0.09) * s });
  };
  // Behind the barriers. A rough distance against every fourth segment is plenty this far out and
  // keeps load time down. ponytail: ~25k candidates × 350 segments at load (tens of ms).
  const rough = (x: number, y: number) => {
    let best = Infinity;
    for (let i = 0; i < N; i += 4) {
      const [ax, ay] = PATH[i]!;
      const [bx, by] = PATH[(i + 4) % N]!;
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
    }
    return best;
  };
  // Whether something r across at (x, y) is `margin` clear of the wall and the stands. Near the
  // track against the real nearest point, as the wall's gap varies; 6 m clears the garages, which
  // reach 5.5 m past the wall behind the lane. And clear of the lane and its garages (a band 12 m
  // either side of a line 8 m out from the fast lane) where another part of the track is nearer,
  // as at Monaco, where the harbour runs behind the pits.
  const LANE: Pt[] = [];
  for (let i = atDist(PIT_IN); i !== atDist(PIT_OUT); i = (i + 1) % N)
    LANE.push(pointAt(CUM[i]!, pitOffset(i) + PIT_SIDE * 8));
  const clear = (x: number, y: number, r: number, margin: number) => {
    if (rough(x, y) > 150) return !inStand(x, y, 4 + r);
    if (LANE.some(([lx, ly]) => Math.hypot(lx - x, ly - y) < 12 + r + 2)) return false;
    const { p, edge } = nearest(x, y);
    const side = Math.sign(lateral(x, y, p)) || 1;
    return edge - r > wallGap(atDist(p * LENGTH), side) + margin && !inStand(x, y, 4 + r);
  };
  const anyX = () => BOX.x0 - 150 + rand() * (BOX.x1 - BOX.x0 + 300);
  const anyY = () => BOX.y0 - 150 + rand() * (BOX.y1 - BOX.y0 + 300);
  // The park, or a few desert palms' worth of it. None on a street circuit: buildings instead.
  const most = def.setting === "desert" ? 250 : def.setting ? 0 : 2200;
  for (let n = 0; n < 25000 && TREES.length < most; n++) {
    const [x, y] = [anyX(), anyY()];
    if ((rough(x, y) > 140 && rand() < 0.85) || !clear(x, y, 1, 10)) continue;
    plant(x, y, 7);
  }
  // The city: blocks behind the walls facing the track, thickest near it, none overlapping,
  // clear of the Sphere. w is half the frontage and d half the depth; `tone` picks the colour.
  // Monaco's are low and pale, the Strip's towers tall.
  const BUILDINGS: {
    x: number;
    y: number;
    fx: number;
    fy: number;
    w: number;
    d: number;
    h: number;
    tone: number;
  }[] = [];
  const strip = def.setting === "strip";
  const blocks = def.setting === "riviera" ? 700 : strip ? 320 : 0;
  for (let n = 0; n < 25000 && BUILDINGS.length < blocks; n++) {
    const [x, y] = [anyX(), anyY()];
    const [w, d] = strip ? [10 + rand() * 10, 10 + rand() * 8] : [6 + rand() * 6, 6 + rand() * 4];
    const r = Math.hypot(w, d);
    const h = strip ? 24 + rand() ** 2 * 110 : 10 + rand() * 24;
    if (rough(x, y) > 140 && rand() < 0.85) continue;
    if (def.sphere && Math.hypot(x - def.sphere[0], y - def.sphere[1]) < 85 + r) continue;
    if (BUILDINGS.some((b) => Math.hypot(b.x - x, b.y - y) < r + Math.hypot(b.w, b.d) + 2))
      continue;
    if (!clear(x, y, r, 6)) continue;
    const [px, py] = pointAt(nearest(x, y).p * LENGTH, 0);
    const l = Math.hypot(px - x, py - y);
    BUILDINGS.push({ x, y, fx: (px - x) / l, fy: (py - y) / l, w, d, h, tone: rand() });
  }

  // Only the walls and trees in the car's cell, the ones close enough to check.
  const wallsAt = grid(
    WALLS.length,
    (i) => [WALLS[i]![0], WALLS[i]![1], WALLS[i]![0], WALLS[i]![1]],
    12,
  );
  const treesAt = grid(
    TREES.length,
    (i) => [TREES[i]!.x, TREES[i]!.y, TREES[i]!.x, TREES[i]!.y],
    6,
  );
  const buildingsAt = grid(
    BUILDINGS.length,
    (i) => {
      const { x, y, w, d } = BUILDINGS[i]!;
      const r = Math.hypot(w, d);
      return [x - r, y - r, x + r, y + r];
    },
    CAR_R,
  );
  function collide(car: Car) {
    for (const i of wallsAt(car.x, car.y)) {
      const [ax, ay, bx, by] = WALLS[i]!;
      if (Math.abs(car.x - ax) > 12 || Math.abs(car.y - ay) > 12) continue;
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(
        0,
        Math.min(1, ((car.x - ax) * dx + (car.y - ay) * dy) / (dx * dx + dy * dy)),
      );
      touch(car, ax + t * dx, ay + t * dy, WALL_HALF_THICK);
    }
    for (const i of treesAt(car.x, car.y)) {
      const t = TREES[i]!;
      if (Math.abs(car.x - t.x) < 6 && Math.abs(car.y - t.y) < 6) touch(car, t.x, t.y, t.r);
    }
    for (const { x, y, fx, fy } of STANDS) boxOut(car, x, y, fx, fy, STAND_HALF, STAND_HALF);
    for (const i of buildingsAt(car.x, car.y)) {
      const { x, y, fx, fy, w, d } = BUILDINGS[i]!;
      boxOut(car, x, y, fx, fy, d, w);
    }
  }

  return {
    id: def.id,
    name: def.name,
    LAPS: def.laps,
    GRIP_POWER: def.grip,
    STOP_LAPS: def.stop,
    WEAR: def.wear,
    WING: def.wing,
    F1_EDGE: def.f1Edge,
    RUNOFF: RUN,
    SETTING: def.setting,
    SKY: def.sky,
    SPHERE: def.sphere,
    CROSSOVER: !!def.crossover,
    PATH,
    HALF,
    CUM,
    LENGTH,
    CURVE,
    LIMIT,
    RACING,
    atDist,
    offset,
    nearest,
    limitAt,
    dirAt,
    lateral,
    pointAt,
    signed,
    PIT_SIDE,
    PIT_IN,
    PIT_FROM,
    PIT_TO,
    PIT_OUT,
    pitOffset,
    working,
    inPit,
    BOXES,
    CORNERS,
    nextCorner,
    ahead,
    cornerAt,
    ZONES,
    inZone,
    BOARD_GAP,
    BOARDS,
    STANDS,
    wallGap,
    WALLS,
    BOX,
    MID,
    TREES,
    BUILDINGS,
    collide,
  };
}
export type Track = ReturnType<typeof buildTrack>;

export const startCar = (track: Track): Car => {
  const [[x, y], [nx, ny]] = track.PATH as [Pt, Pt];
  return { x, y, h: Math.atan2(ny - y, nx - x), v: 0 };
};

// Pushes the car out of an obstacle along (nx, ny) and takes off the speed it had going into it.
// A head-on hit bounces it back; a glancing one scrubs a little and turns the car along the
// obstacle, so it slides down a wall rather than sticking to it.
function hit(car: Car, nx: number, ny: number, depth: number) {
  car.x += nx * depth;
  car.y += ny * depth;
  const course = car.h - (car.slip ?? 0);
  const dx = Math.cos(course);
  const dy = Math.sin(course);
  const along = dx * nx + dy * ny;
  if (along * car.v >= 0) return;
  // A knock ends a slide, with the nose the way the car was travelling, unless the car's spun:
  // then the nose stays where it is.
  const spun = car.yaw !== undefined || Math.abs(car.slip ?? 0) > 0.5;
  if (!spun) [car.h, car.slip] = [course, 0];
  if (Math.abs(along) > 0.7) {
    car.v *= -0.25;
    return;
  }
  car.v *= 1 - Math.abs(along);
  const slid = Math.atan2(dy - along * ny, dx - along * nx);
  if (spun) car.slip = wrap(car.h - slid);
  else car.h = slid;
}

// Against the nearest point (px, py) of something r thick.
function touch(car: Car, px: number, py: number, r: number) {
  const dx = car.x - px;
  const dy = car.y - py;
  const d = Math.hypot(dx, dy);
  if (d < CAR_R + r && d > 1e-6) hit(car, dx / d, dy / d, CAR_R + r - d);
}
// Against a box centred on (x, y) facing (fx, fy), a deep that way and b wide across it.
function boxOut(car: Car, x: number, y: number, fx: number, fy: number, a: number, b: number) {
  const dx = car.x - x;
  const dy = car.y - y;
  const u = dx * fx + dy * fy;
  const v = dy * fx - dx * fy;
  const cu = Math.max(-a, Math.min(a, u));
  const cv = Math.max(-b, Math.min(b, v));
  if (cu !== u || cv !== v) touch(car, x + fx * cu - fy * cv, y + fy * cu + fx * cv, 0);
  // Centre inside the box: out through the nearest face.
  else if (a - Math.abs(u) < b - Math.abs(v))
    hit(car, fx * Math.sign(u), fy * Math.sign(u), a - Math.abs(u) + CAR_R);
  else hit(car, -fy * Math.sign(v), fx * Math.sign(v), b - Math.abs(v) + CAR_R);
}
// Car against car. Each is a rectangle, the car's length by its width over the wheels, so a nose
// can't tuck in between another's front and rear wheels. Separating axes: the overlap on each
// car's own two axes, and the smallest is the way out. They push apart evenly, and the one driving
// into the other faster drops to just under its speed, once, so cars leaning on each other don't
// bleed speed. A sideways knock shoves both off their paths and costs a little speed, and a solid
// one behind a car's middle, off its centre of mass, spins it.
export const CAR_HALF_LENGTH = 2.75;
// Closing speed (m/s) above which a hit spins, the spin it gives for each m/s and metre of lever,
// and the most.
const SOLID = 13;
const TWIST = 0.5;
const MAX_YAW = 8;
// The most a knock turns a car's path (radians).
const SHOVE = 0.1;
// `loose` false leaves both on their paths, as in the pit lane.
export function bump(a: Car, b: Car, loose = true) {
  if (Math.abs(a.x - b.x) > 6.1 || Math.abs(a.y - b.y) > 6.1) return false;
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  // How far a car reaches along the unit axis (ux, uy).
  const reach = (c: Car, ux: number, uy: number) => {
    const [f, s] = [
      Math.cos(c.h) * ux + Math.sin(c.h) * uy,
      Math.cos(c.h) * uy - Math.sin(c.h) * ux,
    ];
    return CAR_HALF_LENGTH * Math.abs(f) + CAR_HALF_WIDTH * Math.abs(s);
  };
  let depth = Infinity;
  let nx = 0;
  let ny = 0;
  for (const h of [a.h, b.h])
    for (const [ux, uy] of [
      [Math.cos(h), Math.sin(h)],
      [-Math.sin(h), Math.cos(h)],
    ] as const) {
      const d = dx * ux + dy * uy;
      const over = reach(a, ux, uy) + reach(b, ux, uy) - Math.abs(d);
      if (over <= 0) return false;
      if (over < depth) [depth, nx, ny] = [over, d < 0 ? -ux : ux, d < 0 ? -uy : uy];
    }
  // Where they touch: the middle of the corners of each that are inside the other.
  let [px, py, corners] = [0, 0, 0];
  for (const [c, o] of [
    [a, b],
    [b, a],
  ] as const)
    for (const f of [-CAR_HALF_LENGTH, CAR_HALF_LENGTH])
      for (const s of [-CAR_HALF_WIDTH, CAR_HALF_WIDTH]) {
        const x = c.x + Math.cos(c.h) * f - Math.sin(c.h) * s;
        const y = c.y + Math.sin(c.h) * f + Math.cos(c.h) * s;
        const u = (x - o.x) * Math.cos(o.h) + (y - o.y) * Math.sin(o.h);
        const v = (y - o.y) * Math.cos(o.h) - (x - o.x) * Math.sin(o.h);
        if (Math.abs(u) <= CAR_HALF_LENGTH && Math.abs(v) <= CAR_HALF_WIDTH)
          [px, py, corners] = [px + x, py + y, corners + 1];
      }
  [px, py] = corners ? [px / corners, py / corners] : [a.x + dx / 2, a.y + dy / 2];
  const course = (c: Car) => c.h - (c.slip ?? 0);
  const into = (c: Car) => c.v * (Math.cos(course(c)) * nx + Math.sin(course(c)) * ny);
  const closing = into(a) - into(b);
  if (loose && closing > 0)
    for (const [c, way] of [
      [a, -1],
      [b, 1],
    ] as const) {
      const [rx, ry] = [px - c.x, py - c.y];
      const lever = way * (rx * ny - ry * nx);
      // The knock across its path.
      const across = way * 0.6 * closing * (Math.cos(course(c)) * ny - Math.sin(course(c)) * nx);
      if (closing > SOLID && rx * Math.cos(c.h) + ry * Math.sin(c.h) < -0.5)
        if (Math.abs(lever) > 0.3) {
          const yaw = (c.yaw ?? 0) + lever * closing * TWIST;
          c.yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, yaw));
        }
      if (Math.abs(c.v) > 1 && Math.abs(across) > 1e-6) {
        const turned = Math.max(-SHOVE, Math.min(SHOVE, Math.atan(across / c.v)));
        c.slip = wrap((c.slip ?? 0) - turned);
        c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), 0.1 * Math.abs(across));
      }
    }
  a.x -= (nx * depth) / 2;
  a.y -= (ny * depth) / 2;
  b.x += (nx * depth) / 2;
  b.y += (ny * depth) / 2;
  const aInto = Math.cos(a.h) * nx + Math.sin(a.h) * ny;
  const bInto = -(Math.cos(b.h) * nx + Math.sin(b.h) * ny);
  if (aInto > 0.5 && aInto >= bInto && a.v > b.v) a.v = b.v * 0.95;
  else if (bInto > 0.5 && b.v > a.v) b.v = a.v * 0.95;
  return true;
}

export type Lap = {
  start: number | null;
  p: number;
  halfway: boolean;
  invalid: boolean;
  // Lap time at each sector line crossed so far.
  marks: number[];
};
export const newLap = (): Lap => ({ start: null, p: 0, halfway: false, invalid: false, marks: [] });
// A sector ends: its time, whether the lap is still clean, and the lap time at the third.
export type Split = { sector: number; ms: number; valid: boolean; lap: number | null };

// Advances the lap with this frame's position. Sectors split at a third and two thirds of the
// way round, crossed going forward. A lap counts when the car crosses the line going forward
// after passing halfway going forward, so reversing over the line doesn't. Four wheels off at
// any point deletes it, like track limits on TV. A lap with no start that's already past halfway
// is a rolling start: its clock starts at the line. A line crossed in a frame `dt` ms long is
// timed where the car crossed it within the frame, so laps aren't rounded to whole frames.
export function lapTick(lap: Lap, p: number, edge: number, t: number, dt = 0): Split | null {
  const prev = lap.p;
  lap.p = p;
  // When the car was at x, moving from prev to `to` this frame (p + 1 across the line).
  const when = (x: number, to = p) => t - (dt * (to - x)) / (to - prev);
  if (lap.start === null) {
    if (lap.halfway && prev > 0.75 && p < 0.25) [lap.start, lap.halfway] = [when(1, p + 1), false];
    return null;
  }
  if (allFourOff(edge)) lap.invalid = true;
  const at = lap.marks.at(-1) ?? 0;
  const line = (lap.marks.length + 1) / 3;
  // A frame moves a few metres. A bigger jump means the nearest point hopped to another part of
  // the lap, so a cut across the infield doesn't cross the sector lines or halfway.
  const fwd = p > prev && p - prev < 0.02;
  if (lap.marks.length < 2 && fwd && prev < line && p >= line) {
    const ms = when(line) - lap.start;
    lap.marks.push(ms);
    return { sector: lap.marks.length - 1, ms: ms - at, valid: !lap.invalid, lap: null };
  }
  if (fwd && prev < 0.5 && p >= 0.5) lap.halfway = true;
  if (prev > 0.75 && p < 0.25 && lap.halfway) {
    const end = when(1, p + 1);
    const ms = end - lap.start;
    const done = { sector: 2, ms: ms - at, valid: !lap.invalid, lap: ms };
    Object.assign(lap, { start: end, halfway: false, invalid: false, marks: [] });
    return done;
  }
  return null;
}

// Rounded to the millisecond first, so 7:59.9996 reads 8:00.000, not 7:60.000.
export const fmt = (t: number) => {
  const ms = Math.round(t);
  return `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, "0")}`;
};
