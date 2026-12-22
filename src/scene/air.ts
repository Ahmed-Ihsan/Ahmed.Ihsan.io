import * as THREE from "three";

/** Values every material shares, so mist, light and time always agree across the scene. */
export function createAir(noise: THREE.Texture, grain: THREE.Texture) {
  return {
    uTime: { value: 0 },
    uNoise: { value: noise },
    uGrain: { value: grain },
    /** 0 is before dawn, 1 is first light. */
    uDawn: { value: 0 },
    /** Strength of the light inside the building. */
    uGlow: { value: 1 },
    /** Swallows everything; used to pass between the two places. */
    uWhiteout: { value: 0 },
    /** -1 while the reflection is drawn, when the world hangs upside down. */
    uMirror: { value: 1 },
    /** 0 leaves out fine stone grain on weak devices. */
    uGrainy: { value: 1 },
  };
}
export type Air = ReturnType<typeof createAir>;

/** Sky, mist and light colours. Expects world positions with the mirror already undone. */
export const AIR_GLSL = /* glsl */ `
  uniform float uTime, uDawn, uGlow, uWhiteout, uMirror, uGrainy;
  uniform sampler2D uNoise, uGrain;

  const vec3 GLOW = vec3(1.0, 0.86, 0.68);
  const vec3 ALERT = vec3(1.0, 0.13, 0.05);
  const vec3 DAWN_FROM = vec3(-0.66, 0.06, -0.75);

  vec3 eyePlace() { return vec3(cameraPosition.x, cameraPosition.y * uMirror, cameraPosition.z); }

  vec3 skyAt(vec3 direction) {
    float up = clamp(direction.y, 0.0, 1.0);
    vec3 low = mix(vec3(0.118, 0.146, 0.19), vec3(0.115, 0.145, 0.195), uDawn);
    vec3 high = mix(vec3(0.02, 0.029, 0.046), vec3(0.035, 0.052, 0.085), uDawn);
    vec3 colour = mix(low, high, pow(up, 0.55));
    float towards = max(dot(normalize(direction), normalize(DAWN_FROM)), 0.0);
    colour += mix(vec3(0.2, 0.2, 0.215), vec3(0.25, 0.165, 0.11), uDawn) * pow(towards, 6.0) * (1.0 - up * 0.7);
    return colour;
  }


  /** Stone grain mapped along whichever way the surface faces, so it never smears. */
  float grainOn(vec3 place, vec3 normal, float scale) {
    if (uGrainy < 0.5) return 0.5;
    vec3 facing = pow(abs(normal), vec3(6.0));
    facing /= facing.x + facing.y + facing.z;
    return texture2D(uGrain, place.zy * scale).r * facing.x + texture2D(uGrain, place.xz * scale).r * facing.y + texture2D(uGrain, place.xy * scale).r * facing.z;
  }

  vec3 throughAir(vec3 colour, vec3 place, vec3 eye) {
    vec3 ray = place - eye;
    float distance = length(ray);
    float drift = texture2D(uNoise, place.xz * 0.011 + vec2(uTime * 0.0035, uTime * 0.0012)).r;
    float low = exp(-max(place.y, 0.0) * 0.34);
    float density = 0.0078 + low * 0.04 * smoothstep(0.3, 0.75, drift);
    float mist = 1.0 - exp(-max(distance - 9.0, 0.0) * density);
    vec3 air = skyAt(vec3(ray.x, max(ray.y, 0.0) * 0.6, ray.z) / distance);
    colour = mix(colour, air, mist);
    return mix(colour, vec3(0.62, 0.66, 0.72), uWhiteout);
  }
`;
