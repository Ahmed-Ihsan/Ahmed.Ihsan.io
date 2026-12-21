import * as THREE from "three";
import { createFlows, createRandom, isFlagged, placeFlow, tally, type Flow, type Tally } from "./field.ts";
import { COLORS, PLATE_HEIGHT, TERRACE_HEIGHT } from "./model.ts";

const GRAVITY = 26;
const BOUNCE = 0.3;
const REST_SPEED = 0.9;
const LIFT_RATE = 5.5;
const COLOR_RATE = 9;
const DROP_HEIGHT = 11;
const ENTRANCE_SECONDS = 2.6;
const TRIAGE_PAUSE_SECONDS = 1.5;
const SEED = 7;

/** "terrain": every flow lies on the hills. "triage": recognised flows wait on the glass. */
export type Arrangement = "terrain" | "triage";

interface PiecesOptions {
  normalCount: number;
  attackCount: number;
  radius: number;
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
  spin: number;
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
  private readonly palette = {
    quiet: new THREE.Color(COLORS.quiet),
    alert: new THREE.Color(COLORS.alert),
    undecided: new THREE.Color(COLORS.undecided),
  };
  private readonly transform = new THREE.Object3D();
  private arrangement: Arrangement = "terrain";
  private threshold = 1;
  private isSettled = false;
  private nextArrival = 0;

  constructor({ normalCount, attackCount, radius, isInstant }: PiecesOptions) {
    this.radius = radius;
    // Drawn after the water, so an alert keeps its colour when the water covers it.
    const material = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.6, transparent: true });
    this.normalMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(radius, 20, 14), material, normalCount,
    );
    this.attackMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(radius * 1.55), material.clone(), attackCount,
    );
    (this.attackMesh.material as THREE.MeshPhysicalMaterial).flatShading = true;
    for (const mesh of [this.normalMesh, this.attackMesh]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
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
      spin: this.random() * Math.PI,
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
    const rest = isLifting ? PLATE_HEIGHT + this.radius : this.restingHeight(piece);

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
    piece.spin += seconds * 4;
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
    const isOnPlate = this.arrangement === "triage" && flow.isRecognised;
    return (isOnPlate ? PLATE_HEIGHT : flow.level * TERRACE_HEIGHT) + this.radius;
  }

  private targetColor(piece: Piece): THREE.Color {
    if (this.arrangement === "triage") {
      if (piece.flow.isRecognised) {
        return piece.flow.isAttack ? this.palette.alert : this.palette.quiet;
      }
      if (!piece.isResting) return this.palette.undecided;
    }
    return isFlagged(piece.flow.level, this.threshold) ? this.palette.alert : this.palette.quiet;
  }

  private write(): void {
    for (const piece of this.pieces) {
      const mesh = piece.flow.isAttack ? this.attackMesh : this.normalMesh;
      this.transform.position.set(piece.flow.x, piece.y, piece.flow.z);
      this.transform.rotation.set(0, piece.spin, 0);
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
