import * as THREE from "three";
import {
  BloomEffect,
  BlendFunction,
  Effect,
  EffectComposer,
  EffectPass,
  SMAAPreset,
  SMAAEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";

const FILM_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uResolution;
  uniform float uGrain;
  uniform float uVignette;
  uniform float uAberration;
  uniform float uGlitch;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec2 centered = uv - 0.5;
    float d = length(centered);
    vec2 dir = centered / max(d, 0.0001);

    float ca = uAberration * d * d;
    vec3 col;
    col.r = texture2D(inputBuffer, uv + dir * ca).r;
    col.g = inputColor.g;
    col.b = texture2D(inputBuffer, uv - dir * ca).b;

    // A few horizontal tracking tears during scripted signal hits.
    if (uGlitch > 0.001) {
      float band = floor(uv.y * 38.0);
      float tick = floor(uTime * 18.0);
      float n = hash(vec2(band, tick));
      float tear = step(0.94 - uGlitch * 0.22, n);
      vec2 offset = vec2((hash(vec2(band, tick + 7.0)) - 0.5) * 0.018 * uGlitch, 0.0);
      vec3 torn = texture2D(inputBuffer, uv + offset).rgb;
      col = mix(col, torn, tear * 0.55);
      col.r += tear * uGlitch * 0.02;
    }

    // Fine scanlines and a little gate weave in the blacks.
    float scan = 0.996 + 0.004 * sin(uv.y * 620.0 - uTime * 1.7);
    col *= scan;

    // Creamy highlights, cold shadows.
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col * vec3(0.94, 0.99, 1.03), col * vec3(1.035, 1.0, 0.955), smoothstep(0.1, 0.75, lum));

    // Vignette.
    float vig = smoothstep(1.05, 0.22, d * 1.25);
    col *= mix(1.0, vig, uVignette);

    // Film grain, stronger in the shadows so highlights stay clean.
    float grain = hash(uv * uResolution + fract(uTime) * 713.0) - 0.5;
    float grainShape = 0.35 + (1.0 - smoothstep(0.0, 0.55, lum)) * 0.65;
    col += grain * uGrain * grainShape;

    // Faint dust speckle.
    vec2 cell = floor(uv * uResolution / 3.0);
    float speck = step(0.9993, hash(cell + floor(uTime * 12.0)));
    col += speck * vec3(0.12, 0.11, 0.09);

    outputColor = vec4(col, inputColor.a);
  }
`;

class FilmEffect extends Effect {
  constructor() {
    const uniforms = new Map([
      ["uTime", new THREE.Uniform(0)],
      ["uResolution", new THREE.Uniform(new THREE.Vector2(1, 1))],
      ["uGrain", new THREE.Uniform(0.036)],
      ["uVignette", new THREE.Uniform(0.3)],
      ["uAberration", new THREE.Uniform(0.004)],
      ["uGlitch", new THREE.Uniform(0)],
    ]);
    super("FilmEffect", FILM_FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      uniforms,
    });
    this.time = 0;
    this.glitch = 0;
  }

  update(renderer, inputBuffer, deltaTime) {
    this.time += deltaTime;
    this.glitch = Math.max(0, this.glitch - deltaTime * 1.6);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.uniforms.get("uTime").value = this.time;
    this.uniforms.get("uResolution").value.copy(size);
    this.uniforms.get("uGlitch").value = this.glitch;
  }

  setGlitch(value) {
    this.glitch = Math.max(this.glitch, value);
  }
}

export function createPost(renderer, scene, camera) {
  const width = window.innerWidth;
  const height = window.innerHeight;

  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: 0,
    stencilBuffer: false,
  });

  composer.addPass(new RenderPass(scene, camera));

  const ao = new N8AOPostPass(scene, camera, width, height);
  ao.configuration.gammaCorrection = false;
  ao.configuration.aoRadius = 1.35;
  ao.configuration.distanceFalloff = 1.0;
  ao.configuration.intensity = 2.35;
  ao.configuration.denoiseSamples = 8;
  ao.configuration.aoSamples = 16;
  ao.configuration.halfRes = true;
  ao.configuration.transparencyAware = true;
  composer.addPass(ao);

  const bloom = new BloomEffect({
    blendFunction: BlendFunction.ADD,
    luminanceThreshold: 0.63,
    luminanceSmoothing: 0.22,
    intensity: 0.52,
    mipmapBlur: true,
    radius: 0.64,
  });

  const tone = new ToneMappingEffect({
    mode: ToneMappingMode.ACES_FILMIC,
    whitePoint: 5.8,
    middleGrey: 0.36,
  });

  const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
  const film = new FilmEffect();

  composer.addPass(new EffectPass(camera, bloom));
  composer.addPass(new EffectPass(camera, tone));
  composer.addPass(new EffectPass(camera, smaa));
  composer.addPass(new EffectPass(camera, film));

  let qualityHigh = true;

  return {
    composer,
    ao,
    bloom,
    film,
    get qualityHigh() {
      return qualityHigh;
    },
    setQuality(high) {
      qualityHigh = high;
      ao.configuration.halfRes = !high;
      ao.configuration.aoSamples = high ? 16 : 8;
      ao.configuration.denoiseSamples = high ? 8 : 4;
      bloom.enabled = true;
    },
    setGlitch(amount) {
      film.setGlitch(amount);
    },
    setSize(width_, height_) {
      composer.setSize(width_, height_);
    },
    render(deltaTime) {
      composer.render(deltaTime);
    },
    dispose() {
      composer.dispose();
    },
  };
}
