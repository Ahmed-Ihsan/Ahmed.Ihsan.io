/**
 * The terrain is a density map of normal traffic: a mixture of three Gaussians,
 * the same family of model mini-NIDS uses. High ground is traffic that looks
 * normal; the flat ground around the hills is traffic the model has not seen.
 */

export interface Point {
  x: number;
  z: number;
}

interface Hill extends Point {
  spreadX: number;
  spreadZ: number;
  angle: number;
  weight: number;
}

export interface Flow extends Point {
  isAttack: boolean;
  /** Terrace the flow lands on. 0 is the flat ground, the least normal. */
  level: number;
  /** Whether the supervised first stage recognises this flow. */
  isRecognised: boolean;
}

export interface Tally {
  caught: number;
  missed: number;
  falseAlarms: number;
}

export const LEVELS = 12;
export const GROUND = { halfWidth: 8, halfDepth: 6 };

const EDGE_MARGIN = 0.45;
const MIN_SPACING = 0.27;
const MAX_PLACEMENT_TRIES = 40;
const ATTACK_LEVEL_CEILING = 3;
const ATTACK_MIMICRY_RATE = 0.22;
const RECOGNISED_RATE = 0.72;

const HILLS: Hill[] = [
  { x: -2.7, z: 0.5, spreadX: 1.75, spreadZ: 1.2, angle: 0.45, weight: 1 },
  { x: 2.3, z: -1.5, spreadX: 1.2, spreadZ: 1.5, angle: -0.35, weight: 0.8 },
  { x: 2.0, z: 2.4, spreadX: 1.15, spreadZ: 0.85, angle: 0.25, weight: 0.52 },
];

const PEAK = findPeak();

function rawDensity(x: number, z: number): number {
  return HILLS.reduce((sum, hill) => {
    const dx = x - hill.x;
    const dz = z - hill.z;
    const along = (dx * Math.cos(hill.angle) + dz * Math.sin(hill.angle)) / hill.spreadX;
    const across = (-dx * Math.sin(hill.angle) + dz * Math.cos(hill.angle)) / hill.spreadZ;
    return sum + hill.weight * Math.exp(-(along * along + across * across) / 2);
  }, 0);
}

function findPeak(): number {
  let peak = 0;
  for (let x = -GROUND.halfWidth; x <= GROUND.halfWidth; x += 0.05) {
    for (let z = -GROUND.halfDepth; z <= GROUND.halfDepth; z += 0.05) {
      peak = Math.max(peak, rawDensity(x, z));
    }
  }
  return peak;
}

/** Density scaled so the highest hill is 1. */
export function density(x: number, z: number): number {
  return rawDensity(x, z) / PEAK;
}

export function levelAt(x: number, z: number): number {
  return Math.min(LEVELS - 1, Math.max(0, Math.floor(density(x, z) * LEVELS)));
}

export function isFlagged(level: number, threshold: number): boolean {
  return level < threshold;
}

export function tally(flows: Flow[], threshold: number): Tally {
  const result: Tally = { caught: 0, missed: 0, falseAlarms: 0 };
  for (const flow of flows) {
    const flagged = isFlagged(flow.level, threshold);
    if (flow.isAttack && flagged) result.caught += 1;
    else if (flow.isAttack) result.missed += 1;
    else if (flagged) result.falseAlarms += 1;
  }
  return result;
}

/** Small seeded generator (mulberry32), so every visitor sees the same traffic. */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

function sampleNormal(random: () => number): Point {
  const totalWeight = HILLS.reduce((sum, hill) => sum + hill.weight, 0);
  let pick = random() * totalWeight;
  const hill = HILLS.find((candidate) => (pick -= candidate.weight) <= 0) ?? HILLS[0]!;
  const along = gaussian(random) * hill.spreadX;
  const across = gaussian(random) * hill.spreadZ;
  return {
    x: hill.x + along * Math.cos(hill.angle) - across * Math.sin(hill.angle),
    z: hill.z + along * Math.sin(hill.angle) + across * Math.cos(hill.angle),
  };
}

function sampleGround(random: () => number): Point {
  return {
    x: (random() * 2 - 1) * (GROUND.halfWidth - EDGE_MARGIN),
    z: (random() * 2 - 1) * (GROUND.halfDepth - EDGE_MARGIN),
  };
}

function isOnGround({ x, z }: Point): boolean {
  return (
    Math.abs(x) <= GROUND.halfWidth - EDGE_MARGIN && Math.abs(z) <= GROUND.halfDepth - EDGE_MARGIN
  );
}

function isClear(point: Point, placed: Point[]): boolean {
  return placed.every((other) => Math.hypot(other.x - point.x, other.z - point.z) >= MIN_SPACING);
}

/**
 * Place one flow. Most attacks land off the hills; some imitate normal traffic
 * and land on a slope, which is what makes the threshold a real trade-off.
 */
export function placeFlow(isAttack: boolean, placed: Point[], random: () => number): Flow {
  const isMimic = isAttack && random() < ATTACK_MIMICRY_RATE;
  let point: Point = { x: 0, z: 0 };
  for (let attempt = 0; attempt < MAX_PLACEMENT_TRIES; attempt += 1) {
    point = isAttack && !isMimic ? sampleGround(random) : sampleNormal(random);
    const isPlausible =
      !isAttack || isMimic || levelAt(point.x, point.z) < ATTACK_LEVEL_CEILING;
    if (isPlausible && isOnGround(point) && isClear(point, placed)) break;
  }
  point.x = clamp(point.x, GROUND.halfWidth - EDGE_MARGIN);
  point.z = clamp(point.z, GROUND.halfDepth - EDGE_MARGIN);
  return {
    ...point,
    isAttack,
    level: levelAt(point.x, point.z),
    isRecognised: random() < RECOGNISED_RATE,
  };
}

function clamp(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}

export function createFlows(normalCount: number, attackCount: number, random: () => number): Flow[] {
  const flows: Flow[] = [];
  const total = normalCount + attackCount;
  const attackEvery = total / attackCount;
  let attacksPlaced = 0;
  for (let index = 0; index < total; index += 1) {
    const isAttack = attacksPlaced < attackCount && index >= attacksPlaced * attackEvery;
    if (isAttack) attacksPlaced += 1;
    flows.push(placeFlow(isAttack, flows, random));
  }
  return flows;
}
