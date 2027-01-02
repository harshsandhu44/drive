// Driving aids, as in the F1 games: the racing line coloured for your speed with the braking point
// marked on it, and a steering assist that holds the line or the tow on the straights and steers
// round traffic.
import { brakeAt, CAR_HALF_LENGTH, CAR_HALF_WIDTH, TOP, type Input, type Track } from "./track.ts";
import { aim, carGrip, onStraight, SPACE, towCar, type Race, type Racer } from "./race.ts";

export type Line = "off" | "corners" | "full";
// A shade for each point of the line: hidden, flat out, a corner coming you'll need to slow for,
// and brake now.
export const [HIDE, GO, SOON, BRAKE] = [0, 1, 2, 3] as const;
// How far ahead the line's coloured for your speed, and how long before the braking point the
// zone turns red.
const LOOK = 1000;
const LEAD = 0.5;
// With the line on corners, it's shown where the profile on new tyres is under TOP (the braking
// zones and the corners themselves) and EXIT m on.
const EXIT = 80;
const masks = new WeakMap<Track, boolean[]>();
const cornersOf = (track: Track) => {
  const { CUM, LENGTH, PATH, limitAt } = track;
  let mask = masks.get(track);
  if (mask) return mask;
  const N = PATH.length;
  const slow = PATH.map((_, i) => limitAt(i, 1, 1) < TOP - 0.5);
  mask = slow.slice();
  // Twice round, so a corner just before the line carries on past it.
  let last = -Infinity;
  for (let k = 0; k < 2 * N; k++) {
    const i = k % N;
    const m = CUM[i]! + (k >= N ? LENGTH : 0);
    if (slow[i]) last = m;
    else if (m - last < EXIT) mask[i] = true;
  }
  masks.set(track, mask);
  return mask;
};

// The line's shades into `out` (one a point) for a car `m` m round the lap at `v` m/s on grip
// `g`, and how far ahead its braking point is, if it has one in sight. Over the next LOOK m, the
// fastest the car can be at each point and still slow for everything after it, as track.ts's
// profile but not stopping at TOP, as the 2026 power runs past it: where you're quicker than
// that is the zone to brake for, and it starts at the braking point.
export function guide(
  track: Track,
  gripOf: number | ((i: number) => number),
  v: number,
  m: number,
  mode: Line,
  out: Uint8Array,
) {
  const gAt = (i: number) => (typeof gripOf === "number" ? gripOf : gripOf(i));
  const { CUM, LENGTH, PATH, atDist, limitAt } = track;
  const N = PATH.length;
  const mask = cornersOf(track);
  for (let i = 0; i < N; i++)
    out[i] = mode === "full" || (mode === "corners" && mask[i]) ? GO : HIDE;
  const at = atDist(m);
  const ahead: number[] = [];
  const dist: number[] = [];
  for (let k = 1; k < N; k++) {
    const i = (at + k) % N;
    const d = (((CUM[i]! - m) % LENGTH) + LENGTH) % LENGTH;
    if (d > LOOK) break;
    ahead.push(i);
    dist.push(d);
  }
  const can = ahead.map((i) => {
    const l = limitAt(i, gAt(i), 1);
    return l >= TOP - 0.01 ? Infinity : l;
  });
  for (let k = can.length - 2; k >= 0; k--) {
    const next = can[k + 1]!;
    if (next === Infinity) continue;
    const g = gAt(ahead[k + 1]!);
    const reach = Math.sqrt(next * next + 2 * g * brakeAt(next) * (dist[k + 1]! - dist[k]!));
    can[k] = Math.min(can[k]!, reach);
  }
  const first = can.findIndex((c) => c < v);
  if (first < 0) return null;
  // The first zone red once you're within LEAD of its braking point; any later ones in sight
  // yellow, as you'll be slowing for them too.
  const now = dist[first]! <= v * LEAD;
  let zone = true;
  for (let k = first; k < can.length; k++)
    if (can[k]! < v) out[ahead[k]!] = zone && now ? BRAKE : SOON;
    else zone = false;
  return dist[first]!;
}

// The steering assist, steering only. On a straight, a gentle pull (at most PULL of full lock)
// into the slipstream of a car ahead, or onto the racing line. At CLEAR m before turn-in, or at
// the braking point if that's sooner, out of the slipstream: to the inside of the corner if it's
// free, else the other side. Round a slower car ahead if there's room, as hard as DODGE. Never
// into a car alongside, through a corner, or on the pit side of the track from the pit entry's
// approach, where you might be heading in. Your steering wins, and in a braking zone it keeps the
// assist off until that corner's done.
const CLEAR = 150;
const PULL = 0.3;
const DODGE = 0.7;
// A slower car is steered round this long before you'd reach it, in seconds.
const CLOSE = 1.5;
export function assist(race: Race, me: Racer, input: Input): Input {
  const { CORNERS, HALF, LENGTH, PIT_IN, PIT_OUT, PIT_SIDE, RACING } = race.track;
  const { ahead, atDist, lateral, limitAt, pointAt } = race.track;
  const { car } = me;
  if (me.pit || me.pitting || car.v < 10) return input;
  const m = me.p * LENGTH;
  const g = carGrip(race, me);
  // Near a corner, braking for one, and the one coming.
  let near = false;
  let braking = false;
  for (let d = 0; d <= 400; d += 10) {
    const l = limitAt(atDist(m + d), g, 1);
    if (l >= TOP - 0.5) continue;
    if (d <= CLEAR) near = true;
    if (car.v ** 2 > l ** 2 + 2 * g * brakeAt(l) * d) braking = true;
  }
  const next = CORNERS.reduce((a, c) => (ahead(m, c.turnIn) < ahead(m, a.turnIn) ? c : a));
  const turn = ahead(m, next.turnIn);
  // Between a turn-in and its apex.
  const inCorner = CORNERS.some((c) => ahead(c.turnIn, m) < ahead(c.turnIn, c.at));
  const zone = !inCorner && (braking || turn <= CLEAR);
  // Once in a corner, or steering in a braking zone, off until that corner's done and you're on a
  // straight again.
  const straight = onStraight(race.track, atDist(m), g, 1, car.v);
  if (straight && !zone && !inCorner) me.assistOff = false;
  if (inCorner || (input.steer && zone)) me.assistOff = true;
  if (input.steer || me.assistOff || (!zone && !straight)) return input;
  const s = race.track.signed(me.p);
  const now = lateral(car.x, car.y, me.p);
  if (s > PIT_IN - CLEAR && s < PIT_OUT && PIT_SIDE * now > 0) return input;
  const side = (o: Racer) => lateral(o.car.x, o.car.y, o.p);
  // How far ahead on track another car is (behind, less than 0).
  const gap = (o: Racer) => {
    const d = ahead(m, o.p * LENGTH);
    return d > LENGTH / 2 ? d - LENGTH : d;
  };
  const others = race.racers.filter((o) => o !== me && !o.out && !o.pit);
  // Alongside, or behind and closing fast enough to be there within a second.
  const coming = (o: Racer) => gap(o) > -2 * CAR_HALF_LENGTH - 2 - Math.max(0, o.car.v - car.v);
  // No car in the way at `x` across: alongside, or ahead and no quicker than you.
  const free = (x: number, but: Racer) =>
    !others.some(
      (o) =>
        o !== but && coming(o) && gap(o) < 30 && Math.abs(side(o) - x) < 2 * CAR_HALF_WIDTH + 0.5,
    );
  // A car's width out from `o`: the side you're already out on, else the side given first.
  const beside = (o: Racer, first: number) => {
    const at = side(o);
    const way = Math.abs(now - at) > CAR_HALF_WIDTH ? Math.sign(now - at) : first;
    // Kept on the tarmac, which must still leave the two clear of each other.
    const room = HALF[atDist(m + 20)]! - 1.5;
    return [at + way * SPACE, at - way * SPACE]
      .map((x) => Math.max(-room, Math.min(room, x)))
      .find((x) => Math.abs(x - at) > 2 * CAR_HALF_WIDTH + 0.2 && free(x, o));
  };
  const inside = Math.sign(RACING[atDist(next.at)]!) || 1;
  // The nearest car you're coming up on fast enough to hit.
  const slow = others
    .filter((o) => {
      const d = gap(o);
      const closing = car.v - o.car.v;
      return (
        d > 0 &&
        closing > 1 &&
        d < 2 * CAR_HALF_LENGTH + closing * CLOSE &&
        Math.abs(side(o) - now) < SPACE
      );
    })
    .sort((a, b) => gap(a) - gap(b))[0];
  const tow = towCar(race, me);
  let to: number | undefined;
  let most = PULL;
  if (slow) {
    to = beside(slow, zone ? inside : Math.sign(now - side(slow)) || inside);
    if (to !== undefined) most = DODGE;
  }
  if (to === undefined && zone) {
    // Out of the tow for the corner, then straight on.
    if (!tow && !others.some((o) => Math.abs(gap(o)) < 2 * CAR_HALF_LENGTH + 2)) return input;
    to = (tow && !race.neutral ? beside(tow, inside) : undefined) ?? now;
  }
  if (to === undefined) {
    // Down the straight, or up to where you move out for the corner.
    if (tow && (!near || turn < 400)) to = side(tow);
    else if (near) return input;
    else to = RACING[atDist(m + 10 + car.v * 0.5)]!;
  }
  // Not past the turn-in coming, or it'd steer into the corner for you.
  const look = m + Math.max(10, Math.min(10 + car.v * 0.5, zone ? turn : Infinity));
  const i = atDist(look);
  let aimed = Math.max(-HALF[i]! + 1.5, Math.min(HALF[i]! - 1.5, to));
  const blocked = others.some((o) => {
    // Alongside or coming up from behind, a lap apart or not: on the way across, or where you're
    // headed.
    if (!coming(o) || gap(o) > 2 * CAR_HALF_LENGTH + 2) return false;
    const lo = side(o);
    return (
      (lo - now) * (aimed - now) > 0 &&
      (Math.abs(lo - now) < 2 * CAR_HALF_WIDTH + 1.5 ||
        Math.abs(lo - aimed) < 2 * CAR_HALF_WIDTH + 0.5)
    );
  });
  if (blocked) aimed = now;
  return { ...input, steer: Math.max(-most, Math.min(most, aim(car, pointAt(look, aimed)))) };
}
