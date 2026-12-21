import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { toRegions, traceContours, type Region } from "./contours.ts";
import { GROUND, LEVELS, density, type Point } from "./field.ts";
import type { Palette } from "./palette.ts";

export const TERRACE_HEIGHT = 0.19;
export const SHEET_HEIGHT = 5.4;

const CONTOUR_STEP = 0.1;
const LINE_OPACITY = 0.34;
/** Just above the paper, so lines and tops never flicker against each other. */
const LINE_LIFT = 0.006;

/** Fading contours drawn on the ground around the hills: density and line strength. */
const GROUND_CONTOURS: [number, number][] = [
  [0.028, 0.5],
  [0.012, 0.32],
  [0.0045, 0.2],
  [0.0015, 0.11],
];
const GROUND_CONTOUR_GRID = { halfWidth: 13, halfDepth: 11, step: 0.2 };

const MIST_SHEETS = 3;
const MIST_SIZE = 34;
const MIST_THICKNESS = 0.16;

function terraceColor(palette: Palette, position: number): THREE.Color {
  const [from, to, blend] =
    position < 0.5
      ? [palette.foot, palette.slope, position * 2]
      : [palette.slope, palette.peak, position * 2 - 1];
  return new THREE.Color(from).lerp(new THREE.Color(to), blend);
}

function toPath<T extends THREE.Path>(path: T, loop: Point[]): T {
  path.setFromPoints(loop.map(({ x, z }) => new THREE.Vector2(x, -z)));
  return path;
}

function regionToShape({ outline, holes }: Region): THREE.Shape {
  const shape = toPath(new THREE.Shape(), outline);
  shape.holes = holes.map((hole) => toPath(new THREE.Path(), hole));
  return shape;
}

function paint(geometry: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const colors = new Float32Array(geometry.getAttribute("position").count * 3);
  for (let index = 0; index < colors.length; index += 3) color.toArray(colors, index);
  return geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

/** Line segments for closed loops at one height, painted one colour. */
function outline(loops: Point[][], y: number, color: THREE.Color): THREE.BufferGeometry {
  const positions = loops.flatMap((loop) =>
    loop.flatMap((from, index) => {
      const to = loop[(index + 1) % loop.length]!;
      return [from.x, y, from.z, to.x, y, to.z];
    }),
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return paint(geometry, color);
}

/**
 * Hills cut from thin sheets of paper, with a drawn contour on every edge.
 * Merged into one mesh and one set of lines, so it costs two draw calls.
 */
export function createTerrain(palette: Palette): THREE.Group {
  const sheets: THREE.BufferGeometry[] = [];
  const lines: THREE.BufferGeometry[] = [];
  const paper = new THREE.Color(palette.paper);
  const ink = new THREE.Color(palette.line);

  for (let level = 1; level < LEVELS; level += 1) {
    const loops = traceContours(density, level / LEVELS, { ...GROUND, step: CONTOUR_STEP });
    const sheet = new THREE.ExtrudeGeometry(toRegions(loops).map(regionToShape), {
      depth: TERRACE_HEIGHT,
      bevelEnabled: false,
    });
    sheet.rotateX(-Math.PI / 2);
    sheet.translate(0, (level - 1) * TERRACE_HEIGHT, 0);
    const color = terraceColor(palette, (level - 1) / (LEVELS - 2));
    sheets.push(paint(sheet, color));
    lines.push(outline(loops, level * TERRACE_HEIGHT + LINE_LIFT, color.clone().lerp(ink, LINE_OPACITY)));
  }
  for (const [level, strength] of GROUND_CONTOURS) {
    const loops = traceContours(density, level, GROUND_CONTOUR_GRID);
    lines.push(outline(loops, LINE_LIFT, paper.clone().lerp(ink, strength)));
  }

  const hills = new THREE.Mesh(
    mergeGeometries(sheets),
    new THREE.MeshLambertMaterial({ vertexColors: true }),
  );
  hills.castShadow = true;
  hills.receiveShadow = true;

  const contours = new THREE.LineSegments(
    mergeGeometries(lines),
    new THREE.LineBasicMaterial({ vertexColors: true }),
  );

  // The ground is the paper itself: invisible except where the hills shade it.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MIST_SIZE, MIST_SIZE).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ color: palette.peak, opacity: 0.16 }),
  );
  ground.receiveShadow = true;

  return new THREE.Group().add(ground, hills, contours);
}

/** A few soft sheets of paper colour. Raising them hides the ground, then the slopes. */
export class Mist {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshBasicMaterial;

  constructor(palette: Palette) {
    this.material = new THREE.MeshBasicMaterial({
      color: palette.paper,
      map: null,
      alphaMap: createSoftDisc(),
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const geometry = new THREE.PlaneGeometry(MIST_SIZE, MIST_SIZE).rotateX(-Math.PI / 2);
    for (let index = 0; index < MIST_SHEETS; index += 1) {
      const sheet = new THREE.Mesh(geometry, this.material);
      sheet.position.y = -index * (MIST_THICKNESS / MIST_SHEETS);
      this.group.add(sheet);
    }
    this.setHeight(0);
  }

  setHeight(height: number): void {
    this.group.visible = height > 0.002;
    this.group.position.y = height;
    this.material.opacity = Math.min(1, height / TERRACE_HEIGHT) * 0.44;
  }
}

/** White in the middle, fading to black at the rim, for soft edges. */
function createSoftDisc(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(1, "#000");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/** The first stage of HybridIDS: one translucent sheet with a drawn edge, floating above the hills. */
export class FirstStage {
  readonly group = new THREE.Group();
  private readonly face: THREE.MeshBasicMaterial;
  private readonly edge: THREE.LineBasicMaterial;

  constructor(palette: Palette) {
    const { halfWidth: x, halfDepth: z } = GROUND;
    this.face = new THREE.MeshBasicMaterial({
      color: "#ffffff", transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.edge = new THREE.LineBasicMaterial({ color: palette.line, transparent: true });
    const corners = [[-x, -z], [x, -z], [x, z], [-x, z]].map(([cx, cz]) => new THREE.Vector3(cx, 0, cz));
    this.group.add(
      new THREE.Mesh(new THREE.PlaneGeometry(x * 2, z * 2).rotateX(-Math.PI / 2), this.face),
      new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(corners), this.edge),
    );
    this.group.position.y = SHEET_HEIGHT;
    this.setPresence(0);
  }

  /** 0 is absent, 1 is fully drawn. */
  setPresence(presence: number): void {
    this.group.visible = presence > 0;
    this.face.opacity = presence * 0.42;
    this.edge.opacity = presence * 0.5;
  }
}
