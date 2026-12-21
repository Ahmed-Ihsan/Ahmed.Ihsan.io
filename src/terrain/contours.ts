import type { Point } from "./field.ts";

export interface Region {
  outline: Point[];
  holes: Point[][];
}

interface Grid {
  halfWidth: number;
  halfDepth: number;
  step: number;
}

type Edge = "bottom" | "right" | "top" | "left";

/**
 * Marching squares: which cell edges the contour joins, indexed by which
 * corners are above the level (1 = bottom left, 2 = bottom right,
 * 4 = top right, 8 = top left).
 */
const SEGMENTS: Record<number, [Edge, Edge][]> = {
  1: [["left", "bottom"]],
  2: [["bottom", "right"]],
  3: [["left", "right"]],
  4: [["right", "top"]],
  5: [["left", "top"], ["bottom", "right"]],
  6: [["bottom", "top"]],
  7: [["left", "top"]],
  8: [["top", "left"]],
  9: [["top", "bottom"]],
  10: [["left", "bottom"], ["right", "top"]],
  11: [["top", "right"]],
  12: [["right", "left"]],
  13: [["right", "bottom"]],
  14: [["bottom", "left"]],
};

/** Closed loops where `field` crosses `level`. The field must be below it at the border. */
export function traceContours(
  field: (x: number, z: number) => number,
  level: number,
  { halfWidth, halfDepth, step }: Grid,
): Point[][] {
  const columns = Math.round((halfWidth * 2) / step);
  const rows = Math.round((halfDepth * 2) / step);
  const xAt = (column: number) => -halfWidth + column * step;
  const zAt = (row: number) => -halfDepth + row * step;
  const values = Array.from({ length: rows + 1 }, (_, row) =>
    Array.from({ length: columns + 1 }, (_, column) => field(xAt(column), zAt(row)) - level),
  );

  const crossings = new Map<string, Point>();
  const neighbours = new Map<string, string[]>();

  const crossing = (column: number, row: number, isHorizontal: boolean): string => {
    const key = `${isHorizontal ? "h" : "v"}${column},${row}`;
    if (!crossings.has(key)) {
      const from = values[row]![column]!;
      const to = isHorizontal ? values[row]![column + 1]! : values[row + 1]![column]!;
      const offset = (from / (from - to)) * step;
      crossings.set(key, {
        x: xAt(column) + (isHorizontal ? offset : 0),
        z: zAt(row) + (isHorizontal ? 0 : offset),
      });
    }
    return key;
  };

  const connect = (from: string, to: string) => {
    neighbours.set(from, [...(neighbours.get(from) ?? []), to]);
    neighbours.set(to, [...(neighbours.get(to) ?? []), from]);
  };

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const corners =
        (values[row]![column]! > 0 ? 1 : 0) |
        (values[row]![column + 1]! > 0 ? 2 : 0) |
        (values[row + 1]![column + 1]! > 0 ? 4 : 0) |
        (values[row + 1]![column]! > 0 ? 8 : 0);
      const keyFor: Record<Edge, () => string> = {
        bottom: () => crossing(column, row, true),
        top: () => crossing(column, row + 1, true),
        left: () => crossing(column, row, false),
        right: () => crossing(column + 1, row, false),
      };
      for (const [from, to] of SEGMENTS[corners] ?? []) connect(keyFor[from](), keyFor[to]());
    }
  }

  return linkLoops(crossings, neighbours);
}

function linkLoops(crossings: Map<string, Point>, neighbours: Map<string, string[]>): Point[][] {
  const visited = new Set<string>();
  const loops: Point[][] = [];
  for (const start of crossings.keys()) {
    if (visited.has(start)) continue;
    const loop: Point[] = [];
    let current: string | undefined = start;
    while (current !== undefined) {
      visited.add(current);
      loop.push(crossings.get(current)!);
      current = neighbours.get(current)?.find((key) => !visited.has(key));
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

function isInside(point: Point, loop: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i += 1) {
    const a = loop[i]!;
    const b = loop[j]!;
    const crosses =
      a.z > point.z !== b.z > point.z &&
      point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Group loops into filled regions; a loop inside an odd number of others is a hole. */
export function toRegions(loops: Point[][]): Region[] {
  const depth = (loop: Point[]) =>
    loops.filter((other) => other !== loop && isInside(loop[0]!, other)).length;
  const regions = loops
    .filter((loop) => depth(loop) % 2 === 0)
    .map((outline): Region => ({ outline, holes: [] }));
  for (const loop of loops.filter((candidate) => depth(candidate) % 2 === 1)) {
    regions.find((region) => isInside(loop[0]!, region.outline))?.holes.push(loop);
  }
  return regions;
}
