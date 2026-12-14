import * as THREE from "three";
import { createMaterials, createEnvironment } from "./materials.js";
import { World } from "./world.js";
import { Player } from "./player.js";
import { Announcer } from "./entity.js";
import { AudioEngine } from "./audio.js";
import { UI } from "./ui.js";
import { Game } from "./game.js";
import { createPost } from "./post.js";
import { clamp } from "./utils.js";

async function boot() {
  const ui = new UI();
  const canvas = document.getElementById("scene");

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: "high-performance",
    });
  } catch (err) {
    console.error("[dead-air] WebGL unavailable", err);
    ui.setLoading(0, "无法建立 WebGL 链路。请启用硬件加速后重试。");
    return;
  }

  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.6);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050807);
  scene.fog = new THREE.FogExp2(0x070b0a, 0.0185);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.05, 260);
  scene.add(camera);

  ui.setLoading(0.04, "建立接收链路");
  await new Promise((resolve) => requestAnimationFrame(resolve));

  const materials = await createMaterials(renderer, (progress) => {
    ui.setLoading(0.05 + progress * 0.66, progress < 0.5 ? "读取墙面与地衣" : "校准材质反射");
  });

  ui.setLoading(0.73, "预烘焙环境光");
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const environment = createEnvironment(renderer);
  scene.environment = environment;
  scene.environmentIntensity = 0.62;

  ui.setLoading(0.78, "搭建中继站");
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const world = new World(scene, materials);

  ui.setLoading(0.88, "接入主控台");
  await new Promise((resolve) => requestAnimationFrame(resolve));

  const player = new Player(camera, world, { canvas });
  player.setEnabled(false);
  const entity = new Announcer(scene);
  const audio = new AudioEngine();

  ui.setLoading(0.93, "校准发射机");
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const post = createPost(renderer, scene, camera);

  const game = new Game({ world, player, entity, audio, ui, camera, post });
  game.showTitle();

  // Compile the full post pipeline behind the loading screen.
  ui.setLoading(0.97, "检查信号");
  game.updateTitleCamera(0);
  world.update(0, camera);
  try {
    post.render(0.016);
  } catch (err) {
    console.warn("[dead-air] first post render failed", err);
  }

  ui.setLoading(1, "SIGNAL ACQUIRED");
  await new Promise((resolve) => setTimeout(resolve, 650));
  ui.finishLoading();
  ui.showTitle();

  let lastTime = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = clamp((now - lastTime) / 1000, 0.001, 0.05);
    lastTime = now;
    try {
      game.update(dt);
      ui.update(dt);
      world.update(dt, camera);
      post.render(dt);
    } catch (err) {
      console.error("[dead-air] frame error", err);
      game.pause();
    }
  }
  requestAnimationFrame(frame);

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    post.setSize(width, height);
  }
  window.addEventListener("resize", resize);

  document.addEventListener("pointerlockerror", () => {
    console.warn("[dead-air] pointer lock was refused");
  });

  window.__deadair = { game, world, player, entity, audio, ui, post, renderer, scene, camera };
}

boot().catch((err) => {
  console.error("[dead-air] boot failed", err);
  const label = document.getElementById("loading-label");
  if (label) label.textContent = "链路建立失败。查看控制台了解详情。";
});
