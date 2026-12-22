import * as THREE from "three";
import { AIR_GLSL, type Air } from "./air";
import { loadMesh, loadTexture } from "./mesh";

/** How far apart the pieces hang, one above the other. */
export const PIECE_SPACING = 9;
const DUST = 420;
const DRIFTING_STONES = 46;

export interface PieceSpec {
  file: string;
  /** Blocks with a lit core inside, instead of a carved surface. */
  hasCore: boolean;
  /** Resting turn and forward tilt in radians. */
  turn: number;
  tilt: number;
  size: number;
}

const HALL_GLSL = /* glsl */ `
  ${AIR_GLSL}
  uniform float uIsCompact;
  vec3 hallAt(vec2 screen, float depth) {
    float haze = texture2D(uNoise, screen * vec2(0.62, 0.44) + vec2(uTime * 0.004, depth * -0.16 - uTime * 0.005)).r;
    float shaft = exp(-pow((screen.x - 0.6 - (screen.y - 0.5) * 0.12) * 2.1, 2.0));
    vec3 colour = mix(vec3(0.028, 0.038, 0.056), vec3(0.17, 0.205, 0.26), shaft * (0.35 + 0.65 * screen.y));
    colour *= 0.6 + 0.8 * smoothstep(0.25, 0.8, haze);
    // Darker where the words are: on the left, or at the bottom on a phone.
    colour *= mix(mix(0.36, 1.0, smoothstep(0.22, 0.7, screen.x)) * mix(0.38, 1.0, smoothstep(0.05, 0.36, screen.y)), mix(0.3, 1.0, smoothstep(0.3, 0.62, screen.y)), uIsCompact);
    return mix(colour, vec3(0.62, 0.66, 0.72), uWhiteout);
  }
`;

const backdropVertex = /* glsl */ `
  varying vec2 vScreen;
  void main() { vScreen = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.9999, 1.0); }
`;
const backdropFragment = /* glsl */ `
  ${HALL_GLSL}
  uniform float uTravel;
  varying vec2 vScreen;
  void main() { gl_FragColor = vec4(hallAt(vScreen, uTravel), 1.0); }
`;

const pieceVertex = /* glsl */ `
  varying vec3 vPlace, vLocal;
  varying vec2 vUv;
  void main() {
    vUv = uv; vLocal = position;
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = place.xyz;
    gl_Position = projectionMatrix * viewMatrix * place;
  }
`;

const pieceFragment = /* glsl */ `
  ${HALL_GLSL}
  uniform sampler2D uNormal, uShade, uInner;
  uniform mat3 uTurn;
  uniform float uNear, uTravel;
  uniform vec2 uScreen;
  varying vec3 vPlace, vLocal;
  varying vec2 vUv;
  void main() {
    vec3 baked = texture2D(uNormal, vUv).rgb * 2.0 - 1.0;
    vec3 normal = normalize(uTurn * vec3(baked.x, baked.z, -baked.y));
    float shade = texture2D(uShade, vUv).r; shade *= shade;
    float inner = texture2D(uInner, vUv).r; inner *= inner * 6.0;
    float grain = texture2D(uGrain, vLocal.xy * 0.9 + vLocal.z * 0.7).r;
    vec3 view = normalize(cameraPosition - vPlace);

    float key = max(dot(normal, normalize(vec3(-0.62, 0.66, 0.5))), 0.0);
    float fill = 0.5 + 0.5 * normal.y;
    float edge = pow(1.0 - max(dot(normal, view), 0.0), 3.0) * smoothstep(-0.2, 0.7, dot(normal, normalize(vec3(0.75, 0.35, -0.55))));
    float gleam = pow(max(dot(normal, normalize(view + normalize(vec3(-0.62, 0.66, 0.5)))), 0.0), 26.0);
    vec3 colour = shade * (0.66 + grain * 0.6) * (vec3(0.86, 0.92, 1.0) * key * 0.8 + vec3(0.12, 0.16, 0.23) * (0.3 + fill));
    colour += vec3(0.6, 0.72, 0.9) * edge * shade * 1.1 + gleam * shade * 0.12;

    // A slow band of light passes over the carving and wakes it.
    float band = exp(-pow((vLocal.y - (fract(uTime * 0.09) * 5.0 - 2.5)) * 1.9, 2.0));
    colour += GLOW * inner * (0.5 + band * 0.8) * uNear * uGlow;

    float mist = 1.0 - uNear * 0.96;
    gl_FragColor = vec4(mix(colour, hallAt(gl_FragCoord.xy / uScreen, uTravel), clamp(mist + uWhiteout, 0.0, 1.0)), 1.0);
  }
`;

const pieceCoreFragment = /* glsl */ `
  ${HALL_GLSL}
  uniform float uNear, uTravel;
  uniform vec2 uScreen;
  varying vec3 vPlace, vLocal;
  void main() {
    float flow = texture2D(uNoise, vLocal.xy * 0.12 + vec2(0.0, uTime * 0.02)).r;
    vec3 colour = GLOW * (1.3 + flow * 1.6) * uGlow;
    gl_FragColor = vec4(mix(hallAt(gl_FragCoord.xy / uScreen, uTravel), colour, uNear * (1.0 - uWhiteout)), 1.0);
  }
`;

const driftVertex = /* glsl */ `
  attribute vec4 seat;
  uniform float uTime, uTravel;
  varying vec3 vNormal2;
  varying float vDepth;
  void main() {
    float angle = uTime * (seat.w - 0.5) * 0.22 + seat.w * 40.0;
    vec3 axis = normalize(vec3(seat.w, 1.0 - seat.w, fract(seat.w * 7.0)));
    vec3 local = position * (0.35 + seat.w * 0.9);
    vec3 turned = mix(dot(axis, local) * axis, local, cos(angle)) + cross(axis, local) * sin(angle);
    vNormal2 = mix(dot(axis, normal) * axis, normal, cos(angle)) + cross(axis, normal) * sin(angle);
    vec4 seen = viewMatrix * vec4(seat.xyz + turned, 1.0);
    vDepth = -seen.z;
    gl_Position = projectionMatrix * seen;
  }
`;
const driftFragment = /* glsl */ `
  ${HALL_GLSL}
  uniform float uTravel;
  uniform vec2 uScreen;
  varying vec3 vNormal2;
  varying float vDepth;
  void main() {
    vec3 normal = normalize(vNormal2);
    float key = max(dot(normal, normalize(vec3(-0.62, 0.66, 0.4))), 0.0);
    vec3 colour = vec3(0.13, 0.16, 0.21) + vec3(0.36, 0.41, 0.48) * key;
    gl_FragColor = vec4(mix(colour, hallAt(gl_FragCoord.xy / uScreen, uTravel), clamp(1.0 - exp(-vDepth * 0.085) + uWhiteout, 0.0, 1.0)), 1.0);
  }
`;

const dustVertex = /* glsl */ `
  uniform float uTime, uScale;
  varying float vBright;
  void main() {
    vec3 place = position;
    place.x += sin(uTime * 0.13 + position.y * 3.0) * 0.6;
    place.y += sin(uTime * 0.1 + position.x * 2.0) * 0.5;
    vec4 seen = viewMatrix * vec4(place, 1.0);
    gl_Position = projectionMatrix * seen;
    float depth = -seen.z;
    gl_PointSize = clamp(uScale * 0.03 / depth, 1.0, 22.0);
    vBright = smoothstep(1.0, 4.0, depth) * smoothstep(26.0, 8.0, depth) * (0.35 + 0.65 * fract(position.x * 13.7));
  }
`;
const dustFragment = /* glsl */ `
  uniform float uWhiteout;
  varying float vBright;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(vec3(0.72, 0.78, 0.88) * smoothstep(1.0, 0.0, r) * vBright * 0.42 * (1.0 - uWhiteout), 1.0);
  }
`;

interface Piece { spec: PieceSpec; group: THREE.Group; near: THREE.IUniform<number>; turn: THREE.IUniform<THREE.Matrix3> }

/** The space inside the ziggurat, where one carved piece hangs for each project. */
export class Hall {
  readonly scene = new THREE.Scene();

  private readonly pieces: Piece[] = [];
  private readonly shared: { uTravel: THREE.IUniform<number>; uScreen: THREE.IUniform<THREE.Vector2>; uScale: THREE.IUniform<number>; uIsCompact: THREE.IUniform<number> };
  private readonly air: Air;

  constructor(air: Air, specs: PieceSpec[]) {
    this.air = air;
    this.shared = { uTravel: { value: 0 }, uScreen: { value: new THREE.Vector2(1, 1) }, uScale: { value: 900 }, uIsCompact: { value: 0 } };
    const uniforms = { ...air, ...this.shared };
    const backdrop = new THREE.Mesh(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)),
      new THREE.ShaderMaterial({ vertexShader: backdropVertex, fragmentShader: backdropFragment, uniforms, depthWrite: false }),
    );
    backdrop.frustumCulled = false;
    backdrop.renderOrder = -1;
    const depth = specs.length * PIECE_SPACING;
    this.scene.add(backdrop, this.createDust(depth, uniforms), this.createDriftingStones(depth, uniforms));
    for (const spec of specs) {
      const group = new THREE.Group();
      group.position.y = -this.pieces.length * PIECE_SPACING;
      group.scale.setScalar(spec.size);
      this.scene.add(group);
      this.pieces.push({ spec, group, near: { value: 0 }, turn: { value: new THREE.Matrix3() } });
    }
  }

  /** Pieces load one by one, in the order they will be met. */
  async load(base: string): Promise<void> {
    for (const piece of this.pieces) {
      const { file, hasCore } = piece.spec;
      const [body, normal, shade, inner, core] = await Promise.all([
        loadMesh(`${base}${file}.mesh`),
        loadTexture(`${base}${file}-normal.webp`), loadTexture(`${base}${file}-shade.webp`), loadTexture(`${base}${file}-glow.webp`),
        hasCore ? loadMesh(`${base}${file}-core.mesh`) : undefined,
      ]);
      const uniforms = { ...this.air, ...this.shared, uNear: piece.near, uTurn: piece.turn, uNormal: { value: normal }, uShade: { value: shade }, uInner: { value: inner } };
      piece.group.add(new THREE.Mesh(body, new THREE.ShaderMaterial({ vertexShader: pieceVertex, fragmentShader: pieceFragment, uniforms })));
      if (core) piece.group.add(new THREE.Mesh(core, new THREE.ShaderMaterial({ vertexShader: pieceVertex, fragmentShader: pieceCoreFragment, uniforms })));
    }
  }

  private createDust(depth: number, uniforms: Record<string, THREE.IUniform>): THREE.Points {
    const random = seededRandom(5);
    const places = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) places.set([(random() - 0.5) * 22, 6 - random() * (depth + 8), 5 - random() * 18], i * 3);
    const dust = new THREE.Points(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(places, 3)),
      new THREE.ShaderMaterial({ vertexShader: dustVertex, fragmentShader: dustFragment, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    dust.frustumCulled = false;
    dust.renderOrder = 3;
    return dust;
  }

  /** Loose blocks far behind the pieces, for depth. */
  private createDriftingStones(depth: number, uniforms: Record<string, THREE.IUniform>): THREE.Mesh {
    const random = seededRandom(12);
    const geometry = new THREE.InstancedBufferGeometry();
    const block = new THREE.BoxGeometry(1.5, 0.85, 0.8);
    geometry.index = block.index;
    geometry.setAttribute("position", block.getAttribute("position"));
    geometry.setAttribute("normal", block.getAttribute("normal"));
    const seats = new Float32Array(DRIFTING_STONES * 4);
    for (let i = 0; i < DRIFTING_STONES; i++) seats.set([-1.5 + random() * 13, 5 - random() * (depth + 6), -8 - random() * 10, random()], i * 4);
    geometry.setAttribute("seat", new THREE.InstancedBufferAttribute(seats, 4));
    geometry.instanceCount = DRIFTING_STONES;
    const stones = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: driftVertex, fragmentShader: driftFragment, uniforms }));
    stones.frustumCulled = false;
    return stones;
  }

  resize(width: number, height: number, fieldOfView: number, isCompact: boolean): void {
    this.shared.uIsCompact.value = isCompact ? 1 : 0;
    this.shared.uScreen.value.set(width, height);
    this.shared.uScale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(fieldOfView / 2)));
  }

  /** `travel` counts pieces: 0 is level with the first, 1.5 is halfway from the second to the third. */
  update(travel: number, time: number, pointer: THREE.Vector2): void {
    this.shared.uTravel.value = travel;
    this.pieces.forEach(({ spec, group, near, turn }, index) => {
      const away = travel - index;
      group.visible = Math.abs(away) < 0.85;
      if (!group.visible) return;
      near.value = 1 - THREE.MathUtils.smoothstep(Math.abs(away), 0.3, 0.8);
      group.rotation.set(spec.tilt + pointer.y * 0.1, spec.turn + away * 1.5 + Math.sin(time * 0.24 + index) * 0.16 + pointer.x * 0.28, 0);
      group.position.y = -index * PIECE_SPACING + Math.sin(time * 0.5 + index * 2) * 0.05;
      group.updateMatrixWorld();
      turn.value.setFromMatrix4(group.matrixWorld).multiplyScalar(1 / spec.size);
    });
  }
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}
