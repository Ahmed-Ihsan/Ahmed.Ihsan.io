import * as THREE from "three";
import { LEVELS, createFlows, createRandom, isFlagged, placeFlow, tally, type Flow, type Tally } from "./field.ts";
import type { Palette } from "./palette.ts";
import { SHEET_HEIGHT, TERRACE_HEIGHT } from "./model.ts";

const GRAVITY = 26;
const BOUNCE = 0.16;
const REST_SPEED = 1.4;
const LIFT_RATE = 5.5;
const COLOR_RATE = 9;
const DROP_HEIGHT = 11;
const ENTRANCE_SECONDS = 2.6;
const TRIAGE_PAUSE_SECONDS = 1.5;
const SEED = 7;
/** Falling flows stretch into fine lines, like drawn rain, and settle back into dots. */
const STREAK_PER_SPEED = 0.6;
const LONGEST_STREAK = 11;
const STREAK_SLIMNESS = 0.8;
/** Flows thicken from nothing over this distance, so none hang in the air before they fall. */
const FADE_IN_DISTANCE = 4;
/** Above this share of the height, terraces are dark enough to need light dots. */
const PEAK_SHARE = 0.55;

/** "terrain": every flow lies on the hills. "triage": recognised flows wait on the sheet above. */
export type Arrangement = "terrain" | "triage";

interface PiecesOptions {
  normalCount: number;
  attackCount: number;
  radius: number;
  palette: Palette;
  /** Start with everything already landed. */
  isInstant: boolean;
}

interface Piece {
  flow: Flow;
  /** Which instance of its mesh draws this piece. */
  slot: number;
  y: number;
  speed: number;
  delay: number;
  color: THREE.Color;
  isResting: boolean;
}

export interface PieceReport {
  level: number;
  isAttack: boolean;
  isFlagged: boolean;
}

/** All the flows in the scene: where each is, where it is heading and what colour it is. */
export class Pieces {
  readonly group = new THREE.Group();

  private readonly radius: number;
  private readonly random = createRandom(SEED);
  private readonly pieces: Piece[];
  private readonly normalMesh: THREE.InstancedMesh;
  private readonly attackMesh: THREE.InstancedMesh;
  private readonly palette: Record<"quiet" | "quietOnPeak" | "alert" | "undecided", THREE.Color>;
  private readonly transform = new THREE.Object3D();
  private arrangement: Arrangement = "terrain";
  private threshold = 2;
  private isSettled = false;
  private nextArrival = 0;

  constructor({ normalCount, attackCount, radius, palette, isInstant }: PiecesOptions) {
    this.radius = radius;
    this.palette = {
      quiet: new THREE.Color(palette.quiet),
      quietOnPeak: new THREE.Color(palette.quietOnPeak),
      alert: new THREE.Color(palette.alert),
      undecided: new THREE.Color(palette.undecided),
    };
    // Drawn after the mist, so an alert keeps its colour when the mist covers it.
    const material = new THREE.MeshLambertMaterial({ transparent: true });
    this.normalMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(radius, 10, 7), material, normalCount,
    );
    this.attackMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(radius * 1.5), material, attackCount,
    );
    for (const mesh of [this.normalMesh, this.attackMesh]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
    }

    const slots = { normal: 0, attack: 0 };
    this.pieces = createFlows(normalCount, attackCount, this.random).map((flow) => ({
      flow,
      slot: flow.isAttack ? slots.attack++ : slots.normal++,
      y: DROP_HEIGHT,
      speed: 0,
      delay: this.random() * ENTRANCE_SECONDS,
      color: this.palette.quiet.clone(),
      isResting: false,
    }));
    if (isInstant) this.settleNow();
    this.write();
  }

  get tally(): Tally {
    return tally(this.pieces.map((piece) => piece.flow), this.threshold);
  }

  get meshes(): THREE.InstancedMesh[] {
    return [this.normalMesh, this.attackMesh];
  }

  setThreshold(threshold: number): void {
    this.threshold = threshold;
    this.isSettled = false;
  }

  arrange(arrangement: Arrangement): void {
    if (arrangement === this.arrangement) return;
    this.arrangement = arrangement;
    this.isSettled = false;
    for (const piece of this.pieces) {
      piece.isResting = false;
      piece.speed = 0;
      piece.delay = this.random() * 0.35;
    }
  }

  settleNow(): void {
    for (const piece of this.pieces) {
      piece.delay = 0;
      piece.y = this.restingHeight(piece);
      piece.isResting = true;
      piece.color.copy(this.targetColor(piece));
    }
    this.write();
    this.isSettled = true;
  }

  /** Replace one flow with a new one falling from above. */
  arrive(): void {
    const piece = this.pieces[this.nextArrival]!;
    this.nextArrival = (this.nextArrival + 17) % this.pieces.length;
    const others = this.pieces.filter((other) => other !== piece).map((other) => other.flow);
    piece.flow = placeFlow(piece.flow.isAttack, others, this.random);
    piece.y = DROP_HEIGHT;
    piece.speed = 0;
    piece.delay = 0;
    piece.isResting = false;
    piece.color.copy(this.palette.quiet);
    this.isSettled = false;
  }

  describe(mesh: THREE.Object3D, slot: number): PieceReport | undefined {
    const isAttack = mesh === this.attackMesh;
    const piece = this.pieces.find((item) => item.flow.isAttack === isAttack && item.slot === slot);
    if (!piece) return undefined;
    const { level } = piece.flow;
    return { level, isAttack, isFlagged: isFlagged(level, this.threshold) };
  }

  /** Advance the animation. Returns false once nothing is moving. */
  update(seconds: number): boolean {
    if (this.isSettled) return false;
    let isMoving = false;
    for (const piece of this.pieces) {
      if (this.advance(piece, seconds)) isMoving = true;
    }
    this.write();
    this.isSettled = !isMoving;
    return true;
  }

  private advance(piece: Piece, seconds: number): boolean {
    if (piece.delay > 0) {
      piece.delay -= seconds;
      return true;
    }
    if (!piece.isResting) this.move(piece, seconds);
    const target = this.targetColor(piece);
    const isRecolouring = colorDistance(piece.color, target) > 0.004;
    piece.color.lerp(target, isRecolouring ? Math.min(1, COLOR_RATE * seconds) : 1);
    return !piece.isResting || isRecolouring;
  }

  private move(piece: Piece, seconds: number): void {
    const isLifting = this.arrangement === "triage" && !this.hasDropped(piece);
    const rest = isLifting ? SHEET_HEIGHT + this.radius : this.restingHeight(piece);

    if (isLifting) {
      piece.y += (rest - piece.y) * Math.min(1, LIFT_RATE * seconds);
      if (Math.abs(rest - piece.y) > 0.01) return;
      piece.y = rest;
      if (piece.flow.isRecognised) {
        piece.isResting = true;
      } else {
        piece.speed = -0.001;
        piece.delay = TRIAGE_PAUSE_SECONDS + this.random() * 1.4;
      }
      return;
    }

    piece.speed -= GRAVITY * seconds;
    piece.y += piece.speed * seconds;
    if (piece.y > rest) return;
    piece.y = rest;
    piece.speed = Math.abs(piece.speed) * BOUNCE;
    piece.isResting = piece.speed < REST_SPEED;
  }

  /** In triage, an unrecognised flow has started to fall once it has any speed. */
  private hasDropped(piece: Piece): boolean {
    return !piece.flow.isRecognised && piece.speed !== 0;
  }

  private restingHeight({ flow }: Piece): number {
    const isOnSheet = this.arrangement === "triage" && flow.isRecognised;
    return (isOnSheet ? SHEET_HEIGHT : flow.level * TERRACE_HEIGHT) + this.radius;
  }

  private targetColor(piece: Piece): THREE.Color {
    if (this.arrangement === "triage") {
      if (piece.flow.isRecognised) {
        return piece.flow.isAttack ? this.palette.alert : this.palette.quiet;
      }
      if (!piece.isResting) return this.palette.undecided;
    }
    const { level } = piece.flow;
    if (isFlagged(level, this.threshold)) return this.palette.alert;
    return level / LEVELS > PEAK_SHARE ? this.palette.quietOnPeak : this.palette.quiet;
  }

  private write(): void {
    for (const piece of this.pieces) {
      const mesh = piece.flow.isAttack ? this.attackMesh : this.normalMesh;
      const streak = piece.isResting ? 0 : Math.min(LONGEST_STREAK, Math.abs(piece.speed) * STREAK_PER_SPEED);
      const presence = Math.min(1, (DROP_HEIGHT - piece.y) / FADE_IN_DISTANCE);
      const width = presence * (1 - STREAK_SLIMNESS * Math.min(1, streak / 4));
      this.transform.scale.set(width, presence * (1 + streak), width);
      // Stretch upwards from the leading end, so a line lands where its dot will rest.
      this.transform.position.set(piece.flow.x, piece.y + streak * this.radius, piece.flow.z);
      this.transform.updateMatrix();
      mesh.setMatrixAt(piece.slot, this.transform.matrix);
      mesh.setColorAt(piece.slot, piece.color);
    }
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.boundingSphere = null;
    }
  }
}

function colorDistance(a: THREE.Color, b: THREE.Color): number {
  return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
}
