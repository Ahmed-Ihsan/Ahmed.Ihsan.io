import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { momentAt, settle } from "../src/scene/journey.ts";
import { parseMesh } from "../src/scene/mesh.ts";
import { LEVELS, QualityGovernor, startingLevel } from "../src/scene/quality.ts";

const lengths = { wayIn: 2.4, perPiece: 1.7, wayOut: 2.3 };
const PIECES = 6;
const middleOf = (piece: number) => lengths.wayIn + (piece + 0.5) * lengths.perPiece;

const open = (name: string) => {
  const data = gunzipSync(readFileSync(new URL(`../public/scene/${name}.mesh`, import.meta.url)));
  return parseMesh(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
};

test("the journey starts outside, passes every piece in order and ends outside", () => {
  assert.deepEqual(momentAt(0, PIECES, lengths), { place: "outside", along: 0, isReturn: false, whiteout: 0 });
  for (let piece = 0; piece < PIECES; piece++) {
    const moment = momentAt(middleOf(piece), PIECES, lengths);
    assert.equal(moment.place, "inside");
    assert.ok(Math.abs(moment.along - piece) < 1e-9);
    assert.equal(moment.whiteout, 0);
  }
  const end = momentAt(100, PIECES, lengths);
  assert.ok(end.isReturn && end.along === 1 && end.whiteout === 0);
});

test("the passage between places is fully hidden at both doors", () => {
  const doors = [lengths.wayIn, lengths.wayIn + PIECES * lengths.perPiece];
  for (const door of doors) for (const step of [-1e-6, 1e-6]) assert.ok(momentAt(door + step, PIECES, lengths).whiteout > 0.999);
});

test("scrolling on never moves backwards", () => {
  let last = -Infinity;
  for (let scroll = lengths.wayIn; scroll < lengths.wayIn + PIECES * lengths.perPiece; scroll += 0.01) {
    const { along } = momentAt(scroll, PIECES, lengths);
    assert.ok(along >= last);
    last = along;
  }
});

test("a piece holds still around its middle", () => {
  assert.equal(settle(3.1), 3);
  assert.equal(settle(2.9), 3);
  assert.equal(settle(2.5), 2.5);
});

test("the ziggurat file unpacks to a sound mesh", () => {
  const geometry = open("temple");
  const count = geometry.getAttribute("position").count;
  for (const name of ["uv", "centre", "outward", "kind"]) assert.equal(geometry.getAttribute(name).count, count);
  const index = geometry.getIndex()!;
  assert.equal(index.count % 3, 0);
  assert.ok(Math.max(...Array.from(index.array)) < count);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  assert.ok(min.y > 0.3 && max.y > 6 && max.y < 8, `stands from ${min.y} to ${max.y}`);
});

test("smooth frames keep the best quality", () => {
  const governor = new QualityGovernor(0);
  for (let i = 0; i < 200; i++) assert.equal(governor.record(i * 16.7), false);
  assert.equal(governor.quality, LEVELS[0]);
});

test("slow frames lower the quality step by step, then stop optional motion", () => {
  const governor = new QualityGovernor(0);
  let changes = 0;
  for (let i = 0; i < 200 && !governor.isStruggling; i++) if (governor.record(i * 40)) changes++;
  assert.equal(changes, LEVELS.length - 1);
  assert.equal(governor.quality, LEVELS.at(-1));
  assert.ok(governor.isStruggling);
});

test("a very slow device drops to the lightest level within a few frames", () => {
  const governor = new QualityGovernor(0);
  for (let i = 0; i < 7; i++) governor.record(i * 200);
  assert.equal(governor.quality, LEVELS.at(-1));
});

test("a pause is not mistaken for a slow frame", () => {
  const governor = new QualityGovernor(0);
  for (let i = 0; i < 60; i++) { governor.rest(); assert.equal(governor.record(i * 5000), false); }
});

test("browsers without a graphics chip start light", () => {
  assert.equal(startingLevel("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))", 1), LEVELS.length - 1);
  assert.equal(startingLevel("ANGLE (Intel, Mesa Intel(R) UHD Graphics)", 1), 1);
  assert.equal(startingLevel("Apple GPU", 3), 0);
});
