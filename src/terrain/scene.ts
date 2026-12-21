import * as THREE from "three";
import { COLORS, TERRACE_HEIGHT, createPlate, createReflections, createTerrain, createWater } from "./model.ts";
import { Pieces, type PieceReport } from "./pieces.ts";
import type { Tally } from "./field.ts";

interface View {
  azimuth: number;
  elevation: number;
  distance: number;
  height: number;
  /** How far right of centre the terrain sits on wide screens, as a share of the width. */
  shift: number;
  /** How far below centre it sits on narrow screens, as a share of the height. */
  drop: number;
}

interface SceneOptions {
  canvas: HTMLCanvasElement;
  isReducedMotion: boolean;
}

const FIELD_OF_VIEW = 26;
const CAMERA_RATE = 4.5;
const DRAG_RATE = 0.006;
const DRAG_LIMIT = 1.4;
const WATER_RATE = 6;
const PLATE_OPACITY = 0.3;
const ARRIVAL_SECONDS = 0.9;
const MAX_FRAME_SECONDS = 1 / 30;
const MAX_PIXEL_RATIO = 2;
const COMPACT_WIDTH = 820;
const SHORT_HEIGHT = 740;
const SHORT_PHONE_SCALE = 2.9;

/** One camera view per panel: opening, threshold, two stages. */
const VIEWS: View[] = [
  { azimuth: -0.62, elevation: 0.52, distance: 32, height: 0.9, shift: 0.2, drop: 0.14 },
  { azimuth: 0.35, elevation: 0.82, distance: 38, height: 0.4, shift: 0.235, drop: 0.3 },
  { azimuth: 0.72, elevation: 0.27, distance: 37, height: 2.4, shift: 0.225, drop: 0.18 },
];

export class TerrainScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 120);
  private readonly pieces: Pieces;
  private readonly water = createWater();
  private readonly plate = createPlate();
  private readonly raycaster = new THREE.Raycaster();
  private readonly view: View = { ...VIEWS[0]! };
  private readonly isReducedMotion: boolean;

  private progress = 0;
  private threshold = 1;
  private waterHeight = 0;
  private dragAngle = 0;
  private dragTarget = 0;
  private sinceArrival = 0;
  private frame = 0;
  private lastTime = 0;
  private needsRender = true;
  isTrafficPaused = false;

  constructor({ canvas, isReducedMotion }: SceneOptions) {
    this.isReducedMotion = isReducedMotion;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.background = new THREE.Color(COLORS.background);
    this.scene.environment = createReflections(this.renderer);
    this.scene.environmentIntensity = 0.55;

    const isCompact = window.innerWidth < COMPACT_WIDTH;
    this.pieces = new Pieces({
      normalCount: isCompact ? 170 : 300,
      attackCount: isCompact ? 26 : 45,
      radius: isCompact ? 0.17 : 0.125,
      isInstant: isReducedMotion,
    });
    this.scene.add(createTerrain(), this.pieces.group, this.water, this.plate, ...createLights(isCompact));
    this.resize();
  }

  get tally(): Tally {
    return this.pieces.tally;
  }

  /** `progress` counts panels: 0 is the opening, 1 the threshold, 2 the two stages. */
  setProgress(progress: number): void {
    this.progress = THREE.MathUtils.clamp(progress, 0, VIEWS.length - 1);
    this.pieces.arrange(this.progress > 1.5 ? "triage" : "terrain");
    if (this.isReducedMotion) this.pieces.settleNow();
    this.needsRender = true;
  }

  setThreshold(threshold: number): void {
    this.threshold = threshold;
    this.pieces.setThreshold(threshold);
    if (this.isReducedMotion) this.pieces.settleNow();
    this.needsRender = true;
  }

  drag(pixels: number): void {
    this.dragTarget = THREE.MathUtils.clamp(this.dragTarget - pixels * DRAG_RATE, -DRAG_LIMIT, DRAG_LIMIT);
    this.needsRender = true;
  }

  pick(clientX: number, clientY: number): PieceReport | undefined {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((clientY - bounds.top) / bounds.height) * 2,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    const [hit] = this.raycaster.intersectObjects(this.pieces.meshes);
    if (!hit || hit.instanceId === undefined) return undefined;
    return this.pieces.describe(hit.object, hit.instanceId);
  }

  resize(): void {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    if (width === 0 || height === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.placeInFrame();
    this.needsRender = true;
  }

  /** Text sits on the left on wide screens and on top on narrow ones; keep the terrain clear of it. */
  private placeInFrame(): void {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const isCompact = width < COMPACT_WIDTH;
    const shiftX = isCompact ? 0 : -width * this.view.shift;
    const shiftY = -height * (isCompact ? this.view.drop : 0.04);
    this.camera.setViewOffset(width, height, shiftX, shiftY, width, height);
  }

  start(): void {
    if (this.frame !== 0) return;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly tick = (time: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const seconds = Math.min((time - this.lastTime) / 1000, MAX_FRAME_SECONDS);
    this.lastTime = time;

    this.admitTraffic(seconds);
    const piecesMoved = this.pieces.update(seconds);
    const waterMoved = this.moveWater(seconds);
    const plateMoved = this.fadePlate(seconds);
    const cameraMoved = this.moveCamera(seconds);
    if (!(piecesMoved || waterMoved || plateMoved || cameraMoved || this.needsRender)) return;

    this.renderer.shadowMap.autoUpdate = piecesMoved || this.needsRender;
    this.needsRender = false;
    this.renderer.render(this.scene, this.camera);
  };

  /** New flows keep landing on the opening view only, so the counts hold still while they are read. */
  private admitTraffic(seconds: number): void {
    if (this.isTrafficPaused || this.isReducedMotion || this.progress > 0.4) return;
    this.sinceArrival += seconds;
    if (this.sinceArrival < ARRIVAL_SECONDS) return;
    this.sinceArrival = 0;
    this.pieces.arrive();
  }

  private moveWater(seconds: number): boolean {
    const isShown = this.progress > 0.5 && this.progress <= 1.5;
    const target = isShown ? Math.max(0, this.threshold - 0.22) * TERRACE_HEIGHT : 0;
    if (Math.abs(target - this.waterHeight) < 0.001) return false;
    this.waterHeight = this.approach(this.waterHeight, target, WATER_RATE * seconds, 0.002);
    this.water.visible = this.waterHeight > 0.002;
    this.water.scale.y = Math.max(this.waterHeight, 0.001);
    return true;
  }

  private fadePlate(seconds: number): boolean {
    const material = this.plate.material as THREE.MeshPhysicalMaterial;
    const target = this.progress > 1.5 ? PLATE_OPACITY : 0;
    if (material.opacity === target) return false;
    material.opacity = this.approach(material.opacity, target, 5 * seconds, 0.004);
    this.plate.visible = material.opacity > 0;
    return true;
  }

  private moveCamera(seconds: number): boolean {
    const target = this.targetView();
    const amount = CAMERA_RATE * seconds;
    const before = { ...this.view };
    const dragBefore = this.dragAngle;
    for (const key of ["azimuth", "elevation", "distance", "height", "shift", "drop"] as const) {
      this.view[key] = this.approach(this.view[key], target[key], amount, 0.0005);
    }
    this.dragAngle = this.approach(this.dragAngle, this.dragTarget, 8 * seconds, 0.0005);

    const azimuth = this.view.azimuth + this.dragAngle;
    const distance = this.view.distance * this.fitScale();
    const flat = Math.cos(this.view.elevation) * distance;
    this.camera.position.set(
      Math.sin(azimuth) * flat,
      this.view.height + Math.sin(this.view.elevation) * distance,
      Math.cos(azimuth) * flat,
    );
    this.camera.lookAt(0, this.view.height, 0);
    this.placeInFrame();
    return (
      dragBefore !== this.dragAngle ||
      (Object.keys(before) as (keyof View)[]).some((key) => before[key] !== this.view[key])
    );
  }

  /** Stand further back on narrow screens so the whole ground fits, and further still on short ones. */
  private fitScale(): number {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const isShortPhone = width < COMPACT_WIDTH && height < SHORT_HEIGHT;
    return Math.max(1, 1.3 / this.camera.aspect, isShortPhone ? SHORT_PHONE_SCALE : 1);
  }

  private targetView(): View {
    const position = this.isReducedMotion ? Math.round(this.progress) : this.progress;
    const index = Math.min(Math.floor(position), VIEWS.length - 2);
    const from = VIEWS[index]!;
    const to = VIEWS[index + 1]!;
    const blend = THREE.MathUtils.smoothstep(position - index, 0, 1);
    return {
      azimuth: THREE.MathUtils.lerp(from.azimuth, to.azimuth, blend),
      elevation: THREE.MathUtils.lerp(from.elevation, to.elevation, blend),
      distance: THREE.MathUtils.lerp(from.distance, to.distance, blend),
      height: THREE.MathUtils.lerp(from.height, to.height, blend),
      shift: THREE.MathUtils.lerp(from.shift, to.shift, blend),
      drop: THREE.MathUtils.lerp(from.drop, to.drop, blend),
    };
  }

  /** Ease towards a value, or jump straight there when the visitor asked for less motion. */
  private approach(value: number, target: number, amount: number, snap: number): number {
    if (this.isReducedMotion || Math.abs(target - value) < snap) return target;
    return value + (target - value) * Math.min(1, amount);
  }
}

function createLights(isCompact: boolean): THREE.Light[] {
  const sun = new THREE.DirectionalLight("#ffffff", 3.1);
  sun.position.set(-9, 13, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(isCompact ? 1024 : 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 34 });
  const sky = new THREE.HemisphereLight("#cfe0ff", "#14307f", 1.1);
  return [sun, sky];
}
