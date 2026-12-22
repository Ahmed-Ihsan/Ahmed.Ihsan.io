import * as THREE from "three";

const fullscreenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const brightFragment = /* glsl */ `
  uniform sampler2D uSource;
  uniform vec2 uPixel;
  varying vec2 vUv;
  void main() {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 offset = vec2(i < 2 ? -1.0 : 1.0, mod(float(i), 2.0) < 0.5 ? -1.0 : 1.0) * uPixel;
      vec3 colour = min(texture2D(uSource, vUv + offset).rgb, vec3(4.0));
      float light = max(colour.r, max(colour.g, colour.b));
      sum += colour * smoothstep(0.62, 1.25, light);
    }
    gl_FragColor = vec4(sum * 0.25, 1.0);
  }
`;

const blurFragment = /* glsl */ `
  uniform sampler2D uSource;
  uniform vec2 uPixel;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(uSource, vUv).rgb * 0.227;
    sum += (texture2D(uSource, vUv + uPixel * 1.385).rgb + texture2D(uSource, vUv - uPixel * 1.385).rgb) * 0.316;
    sum += (texture2D(uSource, vUv + uPixel * 3.231).rgb + texture2D(uSource, vUv - uPixel * 3.231).rgb) * 0.07;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const finishFragment = /* glsl */ `
  uniform sampler2D uSource, uSoft, uWide;
  uniform float uBloom, uRush, uTime;
  uniform vec2 uSize;
  varying vec2 vUv;

  vec3 film(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

  void main() {
    vec2 out_ = vUv - 0.5;
    float reach = dot(out_, out_);
    vec3 colour;
    if (uRush > 0.004) {
      // Moving fast smears the edges of the view and splits the colours there.
      colour = vec3(0.0);
      for (int i = 0; i < 6; i++) {
        float t = float(i) / 5.0;
        vec2 at = vUv - out_ * reach * uRush * t;
        vec3 seen = texture2D(uSource, at).rgb;
        colour += seen * vec3(1.0 - t * 0.75, 1.0 - abs(t - 0.5) * 0.8, 0.25 + t * 0.75);
      }
      colour /= vec3(3.75, 4.56, 3.75);
    } else {
      colour = texture2D(uSource, vUv).rgb;
    }
    if (uBloom > 0.0) colour += (texture2D(uSoft, vUv).rgb * 0.55 + texture2D(uWide, vUv).rgb * 0.75) * uBloom;
    colour *= 1.0 - reach * 0.75;
    colour = film(colour * 1.12);
    colour = pow(colour, vec3(1.0 / 2.2));
    float grain = fract(sin(dot(floor(vUv * uSize) + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
    gl_FragColor = vec4(colour + (grain - 0.5) * 0.028, 1.0);
  }
`;

/** Bloom, lens rush, tone and grain, in one place and cheap enough to drop on weak devices. */
export class Finish {
  readonly rush = { value: 0 };

  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly time = { value: 0 };
  private readonly bright = pass(brightFragment);
  private readonly blur = pass(blurFragment);
  private readonly final: THREE.ShaderMaterial;
  private view: THREE.WebGLRenderTarget;
  private readonly soft = [target(), target()] as const;
  private readonly wide = [target(), target()] as const;
  private samples = -1;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.view = target();
    this.final = new THREE.ShaderMaterial({
      vertexShader: fullscreenVertex, fragmentShader: finishFragment, depthTest: false, depthWrite: false,
      uniforms: {
        uSource: { value: null }, uSoft: { value: this.soft[0].texture }, uWide: { value: this.wide[0].texture },
        uBloom: { value: 1 }, uRush: this.rush, uTime: this.time, uSize: { value: new THREE.Vector2(1, 1) },
      },
    });
    const triangle = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(triangle, this.final);
    this.quad.frustumCulled = false;
  }

  resize(width: number, height: number, samples: number, hasBloom: boolean): void {
    if (samples !== this.samples) {
      this.view.dispose();
      this.view = target(samples, true);
      this.samples = samples;
    }
    this.view.setSize(width, height);
    this.soft.forEach((each) => each.setSize(Math.ceil(width / 4), Math.ceil(height / 4)));
    this.wide.forEach((each) => each.setSize(Math.ceil(width / 16), Math.ceil(height / 16)));
    this.final.uniforms.uBloom!.value = hasBloom ? 1 : 0;
    (this.final.uniforms.uSize!.value as THREE.Vector2).set(width, height);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    this.time.value = time;
    this.renderer.setRenderTarget(this.view);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    if (this.final.uniforms.uBloom!.value) {
      this.draw(this.bright, this.view, this.soft[0], 1, 1);
      this.draw(this.blur, this.soft[0], this.soft[1], 1, 0);
      this.draw(this.blur, this.soft[1], this.soft[0], 0, 1);
      this.draw(this.blur, this.soft[0], this.wide[0], 1, 1);
      for (let round = 0; round < 2; round++) {
        this.draw(this.blur, this.wide[0], this.wide[1], 1 + round, 0);
        this.draw(this.blur, this.wide[1], this.wide[0], 0, 1 + round);
      }
    }
    this.final.uniforms.uSource!.value = this.view.texture;
    this.quad.material = this.final;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quad, this.camera);
  }

  private draw(material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, x: number, y: number): void {
    material.uniforms.uSource!.value = from.texture;
    (material.uniforms.uPixel!.value as THREE.Vector2).set(x / from.width, y / from.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.camera);
  }
}

function target(samples = 0, depthBuffer = false): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer });
}

function pass(fragmentShader: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: fullscreenVertex, fragmentShader, depthTest: false, depthWrite: false,
    uniforms: { uSource: { value: null }, uPixel: { value: new THREE.Vector2() } },
  });
}
