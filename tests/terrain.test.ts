import assert from "node:assert/strict";
import { test } from "node:test";
import { toRegions, traceContours } from "../src/terrain/contours.ts";
import { FrameGovernor } from "../src/terrain/governor.ts";
import {
  GROUND, LEVELS, createFlows, createRandom, density, isFlagged, levelAt, tally,
} from "../src/terrain/field.ts";

const grid = { ...GROUND, step: 0.1 };
const flows = createFlows(300, 45, createRandom(7));

test("density peaks at 1 and is lowest at the edge of the ground", () => {
  let peak = 0;
  for (let x = -8; x <= 8; x += 0.1) for (let z = -6; z <= 6; z += 0.1) peak = Math.max(peak, density(x, z));
  assert.ok(peak > 0.98 && peak <= 1.0001);
  assert.equal(levelAt(GROUND.halfWidth, GROUND.halfDepth), 0);
});

test("the ground's border is below the first terrace, so every contour closes", () => {
  for (let x = -GROUND.halfWidth; x <= GROUND.halfWidth; x += 0.05) {
    for (const z of [-GROUND.halfDepth, GROUND.halfDepth]) assert.ok(density(x, z) < 1 / LEVELS);
  }
  for (let z = -GROUND.halfDepth; z <= GROUND.halfDepth; z += 0.05) {
    for (const x of [-GROUND.halfWidth, GROUND.halfWidth]) assert.ok(density(x, z) < 1 / LEVELS);
  }
});

test("contours of a circle form one closed loop at the right radius", () => {
  const loops = traceContours((x, z) => 4 - Math.hypot(x, z), 1, grid);
  assert.equal(loops.length, 1);
  for (const { x, z } of loops[0]!) assert.ok(Math.abs(Math.hypot(x, z) - 3) < 0.01);
});

test("a ring becomes one region with one hole", () => {
  const ring = (x: number, z: number) => 1 - Math.abs(Math.hypot(x, z) - 3);
  const regions = toRegions(traceContours(ring, 0.5, grid));
  assert.equal(regions.length, 1);
  assert.equal(regions[0]!.holes.length, 1);
});

test("every terrace has at least one region with neighbouring points close together", () => {
  for (let level = 1; level < LEVELS; level += 1) {
    const loops = traceContours(density, level / LEVELS, grid);
    assert.ok(loops.length > 0, `terrace ${level} is empty`);
    for (const loop of loops) {
      loop.forEach((point, index) => {
        const next = loop[(index + 1) % loop.length]!;
        assert.ok(Math.hypot(next.x - point.x, next.z - point.z) < 0.3, `gap in terrace ${level}`);
      });
    }
  }
});

test("the same seed gives the same traffic, inside the ground", () => {
  assert.deepEqual(flows, createFlows(300, 45, createRandom(7)));
  assert.equal(flows.filter((flow) => flow.isAttack).length, 45);
  for (const { x, z } of flows) {
    assert.ok(Math.abs(x) < GROUND.halfWidth && Math.abs(z) < GROUND.halfDepth);
  }
});

test("raising the threshold catches more attacks and causes more false alarms", () => {
  const tallies = Array.from({ length: LEVELS + 1 }, (_, threshold) => tally(flows, threshold));
  tallies.slice(1).forEach((next, index) => {
    assert.ok(next.caught >= tallies[index]!.caught);
    assert.ok(next.falseAlarms >= tallies[index]!.falseAlarms);
    assert.equal(next.caught + next.missed, 45);
  });
  assert.deepEqual(tallies[0], { caught: 0, missed: 45, falseAlarms: 0 });
  assert.equal(tallies[LEVELS]!.falseAlarms, 300);
});

test("a default threshold still misses some attacks and raises some false alarms", () => {
  const { missed, falseAlarms } = tally(flows, 2);
  assert.ok(missed > 0 && falseAlarms > 0);
  assert.equal(isFlagged(2, 2), false);
});

function drawFrames(governor: FrameGovernor, count: number, duration: number): number {
  let changes = 0;
  for (let frame = 0; frame <= count; frame += 1) if (governor.record(frame * duration)) changes += 1;
  governor.rest();
  return changes;
}

test("fast devices keep full sharpness", () => {
  const governor = new FrameGovernor(3);
  assert.equal(drawFrames(governor, 200, 17), 0);
  assert.equal(governor.pixelRatio, 1.5);
});

test("slow devices lose sharpness first, then optional motion", () => {
  const governor = new FrameGovernor(2);
  assert.equal(drawFrames(governor, 60, 120), 2);
  assert.equal(governor.pixelRatio, 0.75);
  assert.equal(governor.isStruggling, true);
});

test("pauses between drawn frames do not count as slow frames", () => {
  const governor = new FrameGovernor(1);
  for (let index = 0; index < 60; index += 1) {
    governor.record(index * 1000);
    governor.record(index * 1000 + 16);
    governor.rest();
  }
  assert.equal(governor.pixelRatio, 1);
});
