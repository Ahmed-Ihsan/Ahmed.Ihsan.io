import * as THREE from "three";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { toRegions, traceContours, type Region } from "./contours.ts";
import { GROUND, LEVELS, density, type Point } from "./field.ts";

export const TERRACE_HEIGHT = 0.3;
export const PLATE_HEIGHT = 5.2;

const BEVEL = 0.035;
const BASE_THICKNESS = 0.55;
const CONTOUR_STEP = 0.1;
const CREASE_ANGLE = 0.7;

/** Lapis at the foot of the hills, turquoise on the slopes, white glaze on top. */
const GLAZE_STOPS: [number, string][] = [
  [0, "#1552bc"],
  [0.35, "#1f74c4"],
  [0.65, "#3cb4bd"],
  [1, "#f1f5ec"],
];

export const COLORS = {
  background: "#1a3c9e",
  base: "#0d3c9c",
  water: "#58d0d6",
  quiet: "#f6f8f4",
  alert: "#ffae1f",
  undecided: "#58d0d6",
};

function glazeAt(position: number): THREE.Color {
  const upper = Math.max(1, GLAZE_STOPS.findIndex(([stop]) => stop >= position));
  const [fromStop, fromColor] = GLAZE_STOPS[upper - 1]!;
  const [toStop, toColor] = GLAZE_STOPS[upper]!;
  const blend = (position - fromStop) / (toStop - fromStop);
  return new THREE.Color(fromColor).lerp(new THREE.Color(toColor), blend);
}

function toPath<T extends THREE.Path>(path: T, loop: Point[]): T {
  path.setFromPoints(loop.map(({ x, z }) => new THREE.Vector2(x, -z)));
  return path;
}

function extrude(shapes: THREE.Shape[], thickness: number): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: thickness - BEVEL * 2,
    bevelEnabled: true,
    bevelSize: BEVEL,
    bevelThickness: BEVEL,
    bevelOffset: -BEVEL,
    bevelSegments: 2,
  });
  geometry.translate(0, 0, BEVEL);
  geometry.rotateX(-Math.PI / 2);
  return toCreasedNormals(geometry, CREASE_ANGLE);
}

function regionToShape({ outline, holes }: Region): THREE.Shape {
  const shape = toPath(new THREE.Shape(), outline);
  shape.holes = holes.map((hole) => toPath(new THREE.Path(), hole));
  return shape;
}

function roundedSlab(halfWidth: number, halfDepth: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(-halfWidth + radius, -halfDepth);
  shape.lineTo(halfWidth - radius, -halfDepth);
  shape.absarc(halfWidth - radius, -halfDepth + radius, radius, -Math.PI / 2, 0, false);
  shape.lineTo(halfWidth, halfDepth - radius);
  shape.absarc(halfWidth - radius, halfDepth - radius, radius, 0, Math.PI / 2, false);
  shape.lineTo(-halfWidth + radius, halfDepth);
  shape.absarc(-halfWidth + radius, halfDepth - radius, radius, Math.PI / 2, Math.PI, false);
  shape.lineTo(-halfWidth, -halfDepth + radius);
  shape.absarc(-halfWidth + radius, -halfDepth + radius, radius, Math.PI, Math.PI * 1.5, false);
  return shape;
}

function glazeMaterial(color: THREE.ColorRepresentation): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.46,
    clearcoat: 0.7,
    clearcoatRoughness: 0.22,
  });
}

/** Stacked slabs, one per terrace. The ground's surface sits at y = 0. */
export function createTerrain(): THREE.Group {
  const group = new THREE.Group();

  const base = new THREE.Mesh(
    extrude([roundedSlab(GROUND.halfWidth, GROUND.halfDepth, 0.5)], BASE_THICKNESS),
    glazeMaterial(COLORS.base),
  );
  base.position.y = -BASE_THICKNESS;
  base.receiveShadow = true;
  group.add(base);

  for (let level = 1; level < LEVELS; level += 1) {
    const loops = traceContours(density, level / LEVELS, { ...GROUND, step: CONTOUR_STEP });
    const slab = new THREE.Mesh(
      extrude(toRegions(loops).map(regionToShape), TERRACE_HEIGHT),
      glazeMaterial(glazeAt((level - 1) / (LEVELS - 2))),
    );
    slab.position.y = (level - 1) * TERRACE_HEIGHT;
    slab.castShadow = true;
    slab.receiveShadow = true;
    group.add(slab);
  }
  return group;
}

/** A clear block that rises over the terrain; everything under it raises an alert. */
export function createWater(): THREE.Mesh {
  const inset = 0.04;
  const geometry = new THREE.ExtrudeGeometry(
    roundedSlab(GROUND.halfWidth - inset, GROUND.halfDepth - inset, 0.48),
    { depth: 1, bevelEnabled: false },
  );
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshPhysicalMaterial({
    color: COLORS.water,
    roughness: 0.08,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const water = new THREE.Mesh(geometry, material);
  water.visible = false;
  return water;
}

/** The first stage of HybridIDS: a glass shelf above the terrain. */
export function createPlate(): THREE.Mesh {
  const geometry = extrude([roundedSlab(GROUND.halfWidth, GROUND.halfDepth, 0.5)], 0.14);
  const material = new THREE.MeshPhysicalMaterial({
    color: "#cfe6f5",
    roughness: 0.05,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const plate = new THREE.Mesh(geometry, material);
  plate.position.y = PLATE_HEIGHT - 0.14;
  plate.visible = false;
  return plate;
}

/** Soft studio panels, baked once and used only for reflections in the glaze. */
export function createReflections(renderer: THREE.WebGLRenderer): THREE.Texture {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color("#2b4fae");
  const addPanel = (width: number, height: number, position: THREE.Vector3, strength: number) => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    material.color.setScalar(strength);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    panel.position.copy(position);
    panel.lookAt(0, 0, 0);
    studio.add(panel);
  };
  addPanel(9, 5, new THREE.Vector3(-6, 9, -4), 3);
  addPanel(3, 9, new THREE.Vector3(10, 5, 3), 2.4);
  addPanel(12, 2, new THREE.Vector3(0, 4, -11), 2);

  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(studio, 0.04).texture;
  generator.dispose();
  studio.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
  return texture;
}
