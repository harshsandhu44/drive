import assert from "node:assert/strict";
import { deltaTimer } from "./delta.ts";

const delta = deltaTimer(1000);
let [dist, t, best] = [-50, 0, 0];
const run = (to: number, speed: number) => {
  let gap: number | null = null;
  while (dist < to) {
    [dist, t] = [dist + speed, t + 100];
    gap = delta(dist, t, best);
  }
  return gap;
};

run(0, 10);
assert.equal(run(990, 10), null, "nothing to compare on the first lap");
best = 10_000;
assert.equal(run(1500, 10), 0, "level with the best at the same pace");
assert.ok(run(1900, 20)! < 0, "quicker");
run(2000, 20);
assert.ok(run(2500, 5)! > 0, "slower");
assert.equal(delta(-50, 0, 0), null, "a restart forgets it");
console.log("delta: ok");
