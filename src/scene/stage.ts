import * as THREE from "three";
import { createAir, type Air } from "./air";
import { Finish } from "./finish";
import { Hall, PIECE_SPACING, type PieceSpec } from "./hall";
import { momentAt, smoothstep, type Moment } from "./journey";
import { Landscape } from "./landscape";
import { loadTexture } from "./mesh";
import { LEVELS, QualityGovernor, startingLevel } from "./quality";

export interface StageOptions {
  canvas: HTMLCanvasElement;
  assets: string;
  pieces: PieceSpec[];
  lengths: { wayIn: number; perPiece: number; wayOut: number };
  /** Called whenever the moment changes, so the page can show the matching words. */
  onMoment: (moment: Moment) => void;
}

const FIELD_OF_VIEW = 32;
const HALL_DISTANCE = 9.6;
const ARRIVAL_SECONDS = 3.4;
const LONGEST_STEP = 1 / 15;

const path = (...points: [number, number, number][]) => new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal");
const WAY_IN = { eye: path([-7.5, 1.7, 27], [-4.6, 5.2, 20.5], [-0.9, 11.2, 9], [0, 11.4, 2.6], [0, 7.6, 0.5]), aim: path([0, 1.9, 0], [0, 2.7, 0], [0, 3.6, 0], [0, 3.4, 0], [0, 2.5, 0]) };
const WAY_OUT = { eye: path([0, 9.5, 2.2], [3.4, 11, 11], [8.6, 6.6, 20], [10.5, 3.6, 24]), aim: path([0, 2.5, 0], [0, 3, 0], [0, 3.2, -1], [0, 3.6, -2]) };

/** Draws the whole journey on one canvas and only while something on it can change. */
export class Stage {
  private readonly options: StageOptions;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 700);
  private readonly finish: Finish;
  private governor: QualityGovernor;
  private readonly air: Air;
  private readonly landscape: Landscape;
  private readonly hall: Hall;

  private readonly pointer = new THREE.Vector2();
  private readonly pointerEased = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private isPointing = false;
  private isRunning = false;
  private isAmbient = true;
  private needsFrame = true;
  private frame = 0;
  private lastTime = 0;
  private arrival = 0;
  private scroll = 0;
  private scrollEased = 0;
  private size = { width: 1, height: 1 };

  static async create(options: StageOptions): Promise<Stage> {
    const air = createAir(...await Promise.all([loadTexture(`${options.assets}noise.webp`, true), loadTexture(`${options.assets}grain.webp`, true)]));
    const landscape = await Landscape.load(options.assets, air);
    return new Stage(options, air, landscape);
  }

  private constructor(options: StageOptions, air: Air, landscape: Landscape) {
    this.options = options;
    this.air = air;
    this.landscape = landscape;
    this.renderer = new THREE.WebGLRenderer({ canvas: options.canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = false;
    this.finish = new Finish(this.renderer);
    this.governor = new QualityGovernor(startingLevel(nameOf(this.renderer), window.devicePixelRatio));
    this.hall = new Hall(air, options.pieces);
    void this.hall.load(options.assets).then(() => { this.needsFrame = true; });
  }

  get isCompact(): boolean { return this.size.width < this.size.height * 0.95; }

  resize(width: number, height: number): void {
    this.size = { width, height };
    const { pixelRatio, samples, hasBloom, reflection, hasGrain } = this.governor.quality;
    this.air.uGrainy.value = hasGrain ? 1 : 0;
    // A phone draws few pixels anyway, and looks blurred sooner.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isCompact ? Math.max(pixelRatio, 0.85) : pixelRatio));
    this.renderer.setSize(width, height, false);
    const pixels = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.finish.resize(pixels.x, pixels.y, samples, hasBloom);
    this.landscape.resize(pixels.x, pixels.y, reflection, FIELD_OF_VIEW);
    this.hall.resize(pixels.x, pixels.y, FIELD_OF_VIEW, this.isCompact);
    this.camera.aspect = width / height;
    this.needsFrame = true;
  }

  /** `screens` is how far the page has scrolled through the stage, in screen heights. */
  scrollTo(screens: number, isInstant = false): void {
    this.scroll = screens;
    if (isInstant) this.scrollEased = screens;
    this.needsFrame = true;
  }

  /** Pointer position in -1..1 on both axes, or null when it leaves. */
  pointAt(place: { x: number; y: number } | null): void {
    this.isPointing = place !== null;
    this.pointer.set(place?.x ?? 0, place?.y ?? 0);
    this.needsFrame = true;
  }

  setAmbient(isAmbient: boolean): void { this.isAmbient = isAmbient; this.needsFrame = true; }

  /** Skips the opening movement, for stills and for visitors who arrive further down the page. */
  skipArrival(): void { this.arrival = 1; }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastTime = performance.now();
    this.governor.rest();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.isRunning = false;
    cancelAnimationFrame(this.frame);
  }

  /** Draws one exact moment at full quality, independent of the clock. */
  drawAt(screens: number, seconds: number): void {
    if (this.governor.quality !== LEVELS[0]) {
      this.governor = new QualityGovernor(0);
      this.resize(this.size.width, this.size.height);
    }
    this.scrollTo(screens, true);
    this.arrival = 1;
    this.air.uTime.value = seconds;
    this.draw(0);
  }

  private readonly tick = (now: number): void => {
    if (!this.isRunning) return;
    this.frame = requestAnimationFrame(this.tick);
    const seconds = Math.min((now - this.lastTime) / 1000, LONGEST_STEP);
    this.lastTime = now;
    const isAmbient = this.isAmbient && !this.governor.isStruggling;
    const isTravelling = Math.abs(this.scroll - this.scrollEased) > 0.0005 || this.pointerEased.distanceTo(this.pointer) > 0.002;
    if (!isAmbient && !isTravelling && !this.needsFrame && this.arrival >= 1) return this.governor.rest();
    this.needsFrame = false;

    if (isAmbient) this.air.uTime.value += seconds;
    this.arrival = this.governor.isStruggling ? 1 : Math.min(1, this.arrival + seconds / ARRIVAL_SECONDS);
    const before = this.scrollEased;
    this.scrollEased += (this.scroll - this.scrollEased) * (1 - Math.exp(-seconds * 7));
    this.pointerEased.lerp(this.pointer, 1 - Math.exp(-seconds * 3.2));
    this.draw(seconds, seconds > 0 ? Math.abs(this.scrollEased - before) / seconds : 0);
    if (this.governor.record(now)) this.resize(this.size.width, this.size.height);
  };

  private draw(seconds: number, speed = 0): void {
    const { lengths, pieces, onMoment } = this.options;
    const moment = momentAt(this.scrollEased, pieces.length, lengths);
    this.air.uWhiteout.value = moment.whiteout;
    const hurry = Math.min(1.1, speed * 0.34) * (0.35 + 0.65 * Math.max(moment.whiteout, moment.place === "inside" ? 0.4 : 0));
    this.finish.rush.value += (hurry - this.finish.rush.value) * (seconds ? 1 - Math.exp(-seconds * 8) : 1);
    if (moment.place === "inside") this.composeInside(moment); else this.composeOutside(moment, seconds);
    onMoment(moment);
    this.finish.render(moment.place === "inside" ? this.hall.scene : this.landscape.scene, this.camera, this.air.uTime.value);
  }

  private composeOutside({ along, isReturn }: Moment, seconds: number): void {
    const way = isReturn ? WAY_OUT : WAY_IN;
    const eased = isReturn ? 1 - (1 - along) ** 1.6 : along ** 1.25;
    way.eye.getPoint(eased, this.camera.position);
    const aim = way.aim.getPoint(eased);
    const settled = 1 - (1 - this.arrival) ** 3;
    if (this.isCompact) this.camera.position.sub(aim).multiplyScalar(isReturn ? 1.9 : 1.62 - eased * 0.5).add(aim);
    this.camera.position.x += this.pointerEased.x * 0.7;
    this.camera.position.y += this.pointerEased.y * 0.22 + (1 - settled) * 1.4;
    this.camera.position.z += (1 - settled) * 6;
    this.camera.position.y = Math.max(this.camera.position.y, 0.7);
    this.camera.lookAt(aim);
    const near = isReturn ? smoothstep(0.2, 0.8, along) : 1 - smoothstep(0.3, 0.75, along);
    this.shiftView(this.isCompact ? 0 : 0.2 * near, (this.isCompact ? 0.17 : -0.045) * near);

    this.landscape.open.value = isReturn ? 1.5 * (1 - smoothstep(0, 0.6, along)) : 1.6 * smoothstep(0.42, 0.98, along) + 0.5 * (1 - settled);
    this.air.uDawn.value = isReturn ? 1 : 0;
    this.air.uGlow.value = isReturn ? 0.75 : 0.35 + 0.65 * settled + smoothstep(0.5, 1, along) * 0.8;
    this.camera.updateMatrixWorld();
    const canTouch = this.isPointing && along < 0.4 && !isReturn;
    if (canTouch) this.raycaster.setFromCamera(this.pointer, this.camera);
    this.landscape.point(canTouch ? this.raycaster.ray : null);
    this.landscape.update(seconds);
    this.landscape.drawReflection(this.renderer, this.camera);
  }

  private composeInside({ along }: Moment): void {
    const distance = this.isCompact ? HALL_DISTANCE * 1.52 : HALL_DISTANCE;
    this.camera.position.set(this.pointerEased.x * 0.35, -along * PIECE_SPACING + this.pointerEased.y * 0.2, distance);
    this.camera.lookAt(0, -along * PIECE_SPACING, 0);
    this.shiftView(this.isCompact ? 0 : 0.17, this.isCompact ? 0.23 : 0.045);
    this.air.uGlow.value = 1;
    this.camera.updateMatrixWorld();
    this.hall.update(along, this.air.uTime.value, this.pointerEased);
  }

  /** Moves the picture sideways and up by a share of the screen, leaving room for the words. */
  private shiftView(right: number, up: number): void {
    const { width, height } = this.size;
    this.camera.setViewOffset(width, height, -right * width, up * height, width, height);
  }
}

function nameOf(renderer: THREE.WebGLRenderer): string {
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}
