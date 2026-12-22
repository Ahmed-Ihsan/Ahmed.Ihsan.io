import * as THREE from "three";
import { AIR_GLSL, type Air } from "./air";
import { loadMesh, loadTexture } from "./mesh";

/** Boxes that stand in for the building when finding what the pointer touches. */
const TIERS = [[5, 0.5, 2.4], [3.55, 2.4, 3.96], [2.25, 3.96, 5.28], [1.25, 5.28, 6.8]] as const;
const LIGHTS = 130;
const FAR_AWAY = new THREE.Vector3(0, -100, 0);

const placeVertex = /* glsl */ `
  uniform float uMirror;
  varying vec3 vPlace;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = vec3(place.x, place.y * uMirror, place.z);
    gl_Position = projectionMatrix * viewMatrix * place;
  }
`;

const templeVertex = /* glsl */ `
  attribute vec3 centre, outward;
  attribute float kind;
  uniform float uMirror, uTime, uOpen;
  uniform vec3 uTouch;
  varying vec3 vPlace, vLocal;
  varying vec2 vUv;
  varying float vApart;

  vec3 random3(vec3 p) {
    p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
    return fract(sin(p) * 43758.5453);
  }
  vec3 turned(vec3 p, vec3 axis, float angle) {
    return mix(dot(axis, p) * axis, p, cos(angle)) + cross(axis, p) * sin(angle);
  }

  void main() {
    vUv = uv;
    vec3 chance = random3(floor(centre * 50.0 + 0.5));
    bool isStep = abs(kind - 0.2) < 0.05;
    // A few loose stones always hang slightly out of the wall.
    float loose = isStep ? 0.0 : smoothstep(0.86, 1.0, chance.x) * (0.75 + 0.25 * sin(uTime * 0.5 + chance.y * 6.3));
    float breath = isStep ? 0.0 : 0.05 * (0.5 + 0.5 * sin(uTime * 0.45 - centre.y * 1.1));
    float touched = isStep ? 0.0 : smoothstep(2.3, 0.0, distance(centre, uTouch)) * (0.45 + 0.55 * chance.y);
    float opened = uOpen * (0.5 + chance.z) * (isStep ? 0.35 : 1.0);
    float apart = breath + loose * 0.34 + touched * 0.62 + opened;
    vec3 away = normalize(outward + (centre - vec3(0.0, 2.6, 0.0)) * vec3(0.12, 0.3, 0.12) + (chance - 0.5) * 0.5);
    vec3 local = position - centre;
    vec3 axis = normalize(chance - 0.5 + vec3(0.001));
    local = turned(local, axis, (loose * 0.2 + touched * 0.4 + opened * 0.9) * (chance.y - 0.35));
    vec3 moved = centre + local + away * apart;
    vLocal = position;
    vApart = clamp(0.3 + loose * 0.5 + touched * 1.1 + breath * 5.0 + opened, 0.0, 1.5);
    vec4 place = modelMatrix * vec4(moved, 1.0);
    vPlace = vec3(place.x, place.y * uMirror, place.z);
    gl_Position = projectionMatrix * viewMatrix * place;
  }
`;

const templeFragment = /* glsl */ `
  ${AIR_GLSL}
  uniform sampler2D uSky, uInner;
  varying vec3 vPlace, vLocal;
  varying vec2 vUv;
  varying float vApart;
  void main() {
    float sky = texture2D(uSky, vUv).r; sky *= sky;
    float inner = texture2D(uInner, vUv).r; inner *= inner * 5.0;
    vec3 facing = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
    float grain = grainOn(vLocal, facing, 0.37) * 0.6 + grainOn(vLocal, facing, 1.2) * 0.4;
    vec3 stone = mix(vec3(0.3, 0.38, 0.52), vec3(0.74, 0.74, 0.77), clamp(sky * 1.25 + uDawn * 0.25, 0.0, 1.0));
    vec3 colour = stone * sky * (0.4 + grain * 1.1) * mix(0.62, 0.8, uDawn);
    colour += GLOW * inner * vApart * uGlow * (0.7 + grain * 0.5) * 0.62;
    gl_FragColor = vec4(throughAir(colour, vPlace, eyePlace()), 1.0);
  }
`;

const groundFragment = /* glsl */ `
  ${AIR_GLSL}
  uniform sampler2D uSky, uInner;
  uniform float uHasInner;
  varying vec3 vPlace;
  varying vec2 vUv;
  void main() {
    if (uMirror < 0.0 && vPlace.y < 0.0) discard;
    float sky = texture2D(uSky, vUv).r; sky *= sky;
    vec3 facing = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
    float grain = mix(0.5, grainOn(vPlace, facing, 0.27) * 0.5 + grainOn(vPlace, facing, 0.9) * 0.5, uHasInner);
    vec3 rock = mix(vec3(0.26, 0.33, 0.45), vec3(0.68, 0.69, 0.73), clamp(sky * 1.3 + uDawn * 0.25, 0.0, 1.0));
    vec3 colour = rock * sky * (0.2 + grain * 1.5) * mix(0.55, 0.7, uDawn);
    // Stone darkens where the water has reached it.
    colour *= mix(0.34, 1.0, smoothstep(0.02, 0.3 + grain * 0.2, vPlace.y) * uHasInner + 1.0 - uHasInner);
    if (uHasInner > 0.5) {
      float inner = texture2D(uInner, vUv).r; inner *= inner * 3.0;
      colour += GLOW * min(inner, 1.4) * uGlow * (0.6 + grain * 0.8) * 0.8;
      float near = length(vPlace.xz);
      colour += GLOW * uGlow * grain * 0.05 * exp(-max(near - 5.0, 0.0) * 0.32) * step(4.9, near);
    }
    gl_FragColor = vec4(throughAir(colour, vPlace, eyePlace()), 1.0);
  }
`;

const coreFragment = /* glsl */ `
  ${AIR_GLSL}
  varying vec3 vPlace;
  varying vec2 vUv;
  void main() {
    float flicker = texture2D(uNoise, vPlace.xy * 0.07 + uTime * 0.012).r;
    vec3 colour = GLOW * (1.5 + flicker * 1.4) * uGlow;
    gl_FragColor = vec4(throughAir(colour, vPlace, eyePlace()), 1.0);
  }
`;

const skyFragment = /* glsl */ `
  ${AIR_GLSL}
  varying vec3 vPlace;
  void main() {
    vec3 direction = normalize(vPlace - eyePlace());
    vec3 colour = skyAt(direction);
    vec2 cloud = direction.xz / (abs(direction.y) + 0.22);
    float veil = texture2D(uNoise, cloud * vec2(0.05, 0.11) + uTime * 0.0012).r * 0.65 + texture2D(uNoise, cloud * vec2(0.13, 0.3) - uTime * 0.001).r * 0.35;
    colour *= 0.86 + 0.42 * smoothstep(0.35, 0.75, veil) * smoothstep(0.0, 0.25, direction.y);
    gl_FragColor = vec4(mix(colour, vec3(0.62, 0.66, 0.72), uWhiteout), 1.0);
  }
`;

const waterFragment = /* glsl */ `
  ${AIR_GLSL}
  uniform sampler2D uReflection;
  uniform vec2 uScreen;
  uniform float uHasReflection;
  varying vec3 vPlace;

  float ripple(vec2 p) {
    return texture2D(uNoise, p * 0.09 + vec2(uTime * 0.008, uTime * 0.003)).g + 0.45 * texture2D(uNoise, p * vec2(0.17, 0.23) - vec2(uTime * 0.011, -uTime * 0.007)).g;
  }

  void main() {
    vec3 toEye = cameraPosition - vPlace;
    float distance = length(toEye);
    float calm = smoothstep(0.35, 0.65, texture2D(uNoise, vPlace.xz * 0.017).r);
    float height = ripple(vPlace.xz);
    vec2 slope = vec2(ripple(vPlace.xz + vec2(0.12, 0.0)) - height, ripple(vPlace.xz + vec2(0.0, 0.12)) - height) * mix(1.0, 0.35, calm);
    vec2 bend = vec2(slope.x, slope.y * 2.6) * 0.3 / (1.0 + distance * 0.035);
    vec3 view = toEye / distance;
    float grazing = pow(1.0 - clamp(view.y + slope.y * 0.6, 0.0, 1.0), 4.0);
    vec3 mirrored = skyAt(vec3(-view.x, view.y, -view.z));
    if (uHasReflection > 0.5) mirrored = texture2D(uReflection, clamp(gl_FragCoord.xy / uScreen + bend, 0.002, 0.998)).rgb;
    vec3 deep = mix(vec3(0.012, 0.02, 0.032), vec3(0.05, 0.075, 0.1), uDawn);
    vec3 colour = mix(deep, mirrored, 0.2 + 0.74 * grazing);
    gl_FragColor = vec4(throughAir(colour, vPlace, cameraPosition), 1.0);
  }
`;

/** Each light is one network flow crossing the water to the gate. Attacks redden and stop short. */
const trafficVertex = /* glsl */ `
  attribute vec4 lane;
  uniform float uMirror, uTime, uScale;
  varying vec3 vTint;
  varying float vBright;
  void main() {
    float travelled = fract(uTime * lane.z * 0.02 + lane.y);
    bool isAttack = lane.w > 0.5;
    float stopAt = 0.52 + lane.x * 0.1;
    float along = isAttack ? min(travelled, stopAt) : travelled;
    float ease = along;
    vec3 from = vec3(lane.x * 15.0 + 8.0, 0.0, 31.0 - abs(lane.x) * 9.0);
    vec3 gate = vec3(0.0, 0.0, 8.8);
    vec3 place = mix(from, gate, ease);
    place.x += sin(ease * 7.0 + lane.y * 40.0) * 0.9 * (1.0 - ease);
    place.y = 0.16 + 0.05 * sin(uTime * 1.3 + lane.y * 50.0);
    // Past the shore the lights climb the stairs and enter.
    float climb = smoothstep(0.9, 1.0, ease);
    place = mix(place, vec3(0.0, 2.6, 5.1), climb);
    float caught = isAttack ? smoothstep(stopAt - 0.05, stopAt, travelled) : 0.0;
    vTint = mix(vec3(1.0, 0.88, 0.72), vec3(1.0, 0.1, 0.03), caught);
    float fade = smoothstep(0.0, 0.12, travelled) * (1.0 - smoothstep(isAttack ? 0.93 : 0.97, 1.0, travelled));
    vBright = fade * mix(1.0, 1.5 + 0.5 * sin(uTime * 5.0 + lane.y * 9.0), caught);
    place.y *= uMirror;
    vec4 seen = viewMatrix * vec4(place, 1.0);
    gl_Position = projectionMatrix * seen;
    gl_PointSize = uScale * mix(0.5, 0.72, caught) / -seen.z;
  }
`;

const trafficFragment = /* glsl */ `
  uniform float uWhiteout;
  varying vec3 vTint;
  varying float vBright;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float core = smoothstep(0.24, 0.1, r) * 2.6;
    float halo = pow(max(1.0 - r, 0.0), 2.6) * 0.34;
    gl_FragColor = vec4(mix(vTint, vec3(1.0), core * 0.14 * vTint.g) * (core + halo) * vBright * (1.0 - uWhiteout), 1.0);
  }
`;

/** The island, the ziggurat on it, the range behind and the water around. */
export class Landscape {
  readonly scene = new THREE.Scene();
  readonly touch = { value: FAR_AWAY.clone() };
  readonly open = { value: 0 };

  private readonly air: Air;
  private readonly world = new THREE.Group();
  private readonly water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly pointScale = { value: 900 };
  private readonly reflection = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  private readonly touchTarget = FAR_AWAY.clone();

  static async load(base: string, air: Air): Promise<Landscape> {
    const mesh = (name: string) => loadMesh(`${base}${name}.mesh`);
    const texture = (name: string) => loadTexture(`${base}${name}.webp`);
    const [temple, core, ground, far, ...images] = await Promise.all([
      mesh("temple"), mesh("core"), mesh("ground"), mesh("far"),
      texture("temple-sky"), texture("temple-glow"), texture("ground-sky"), texture("ground-glow"), texture("far-sky"),
    ]);
    return new Landscape(air, { temple, core, ground, far }, images as THREE.Texture[]);
  }

  private constructor(air: Air, shapes: Record<"temple" | "core" | "ground" | "far", THREE.BufferGeometry>, images: THREE.Texture[]) {
    this.air = air;
    const [templeSky, templeGlow, groundSky, groundGlow, farSky] = images;
    const add = (geometry: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => {
      const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...air, ...uniforms } });
      const item = new THREE.Mesh(geometry, material);
      item.frustumCulled = false;
      this.world.add(item);
      return item;
    };
    add(shapes.temple, templeVertex, templeFragment, { uSky: { value: templeSky }, uInner: { value: templeGlow }, uOpen: this.open, uTouch: this.touch });
    add(shapes.core, placeVertex, coreFragment, {});
    add(shapes.ground, placeVertex, groundFragment, { uSky: { value: groundSky }, uInner: { value: groundGlow }, uHasInner: { value: 1 } });
    add(shapes.far, placeVertex, groundFragment, { uSky: { value: farSky }, uInner: { value: groundGlow }, uHasInner: { value: 0 } });
    const sky = add(new THREE.SphereGeometry(320, 24, 12), placeVertex, skyFragment, {});
    sky.material.side = THREE.DoubleSide;
    this.world.add(this.createTraffic());

    this.water = new THREE.Mesh(new THREE.PlaneGeometry(420, 300).rotateX(-Math.PI / 2).translate(0, 0, -60), new THREE.ShaderMaterial({
      vertexShader: placeVertex, fragmentShader: waterFragment,
      uniforms: { ...air, uReflection: { value: this.reflection.texture }, uScreen: { value: new THREE.Vector2(1, 1) }, uHasReflection: { value: 1 } },
    }));
    this.scene.add(this.world, this.water);
  }

  private createTraffic(): THREE.Points {
    const lanes = new Float32Array(LIGHTS * 4);
    for (let i = 0; i < LIGHTS; i++) {
      // Low-discrepancy steps spread the lights evenly without looking regular.
      const across = ((i * 0.618034) % 1) * 2 - 1;
      const isAttack = i % 6 === 3;
      // Attacks come in on the open water left of the building, where they are easy to see.
      lanes.set([isAttack ? across * 0.55 - 0.45 : across, (i * 0.754878) % 1, 0.7 + ((i * 0.569840) % 1) * 0.7, isAttack ? 1 : 0], i * 4);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(LIGHTS * 3), 3));
    geometry.setAttribute("lane", new THREE.BufferAttribute(lanes, 4));
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      vertexShader: trafficVertex, fragmentShader: trafficFragment, uniforms: { ...this.air, uScale: this.pointScale },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    points.frustumCulled = false;
    points.renderOrder = 2;
    return points;
  }

  /** `reflectionScale` of 0 turns the mirrored pass off. */
  resize(width: number, height: number, reflectionScale: number, fieldOfView: number): void {
    const { uScreen, uHasReflection } = this.water.material.uniforms;
    (uScreen!.value as THREE.Vector2).set(width, height);
    uHasReflection!.value = reflectionScale > 0 ? 1 : 0;
    if (reflectionScale > 0) this.reflection.setSize(Math.ceil(width * reflectionScale), Math.ceil(height * reflectionScale));
    this.pointScale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(fieldOfView / 2)));
  }

  /** Finds the stone under the pointer; pass null when the pointer leaves. */
  point(ray: THREE.Ray | null): void {
    this.touchTarget.copy(FAR_AWAY);
    if (!ray) return;
    const box = new THREE.Box3(), hit = new THREE.Vector3();
    let nearest = Infinity;
    for (const [half, bottom, top] of TIERS) {
      box.min.set(-half, bottom, -half);
      box.max.set(half, top, half);
      if (!ray.intersectBox(box, hit)) continue;
      const distance = hit.distanceTo(ray.origin);
      if (distance < nearest) { nearest = distance; this.touchTarget.copy(hit); }
    }
  }

  update(seconds: number): void {
    const isLeaving = this.touchTarget.y < -50, wasAway = this.touch.value.y < -20;
    if (wasAway && !isLeaving) this.touch.value.copy(this.touchTarget).y -= 3;
    // When the pointer leaves, the stones settle because the touched point sinks away.
    if (isLeaving) { if (!wasAway) this.touch.value.y -= seconds * 9; }
    else this.touch.value.lerp(this.touchTarget, 1 - Math.exp(-seconds * 6));
    if (this.touch.value.y < -6 && isLeaving) this.touch.value.copy(FAR_AWAY);
  }

  drawReflection(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (!this.water.material.uniforms.uHasReflection!.value) return;
    this.world.scale.y = -1;
    this.air.uMirror.value = -1;
    this.water.visible = false;
    renderer.setRenderTarget(this.reflection);
    renderer.clear();
    renderer.render(this.scene, camera);
    this.world.scale.y = 1;
    this.air.uMirror.value = 1;
    this.water.visible = true;
  }

  dispose(): void { this.reflection.dispose(); }
}
