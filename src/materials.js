import * as THREE from "three";
import {
  makePuddleMask,
  makePuddleNormal,
  makeParticleTexture,
  makeDirtDecal,
  makeCeilingTexture,
} from "./textures.js";

const TEXTURE_SETS = {
  plaster: "plastered_wall_04",
  damaged: "damaged_plaster",
  concrete: "concrete_wall_008",
  lino: "old_linoleum_flooring_01",
  wornConcrete: "concrete_floor_worn_001",
  rust: "rusty_metal_02",
  shutter: "painted_metal_shutter",
  wood: "wood_table_worn",
  steel: "metal_plate",
  snow: "snow_02",
};

async function loadImage(url) {
  const loader = new THREE.TextureLoader();
  try {
    return await loader.loadAsync(url);
  } catch (err) {
    console.warn(`[dead-air] texture failed: ${url}`, err);
    return null;
  }
}

function configureTexture(texture, srgb, anisotropy, wrap = true) {
  if (!texture) return null;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  else texture.colorSpace = THREE.NoColorSpace;
  if (wrap) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

export async function createMaterials(renderer, onProgress = () => {}) {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const sets = Object.entries(TEXTURE_SETS);
  const total = sets.length * 4;
  let loaded = 0;

  const loadedSets = {};
  await Promise.all(
    sets.map(async ([key, folder]) => {
      const [diff, normal, rough, ao] = await Promise.all(
        ["diff", "nor_gl", "rough", "ao"].map(async (mapName) => {
          const texture = await loadImage(`${import.meta.env.BASE_URL}textures/${folder}/${mapName}.jpg`);
          loaded++;
          onProgress(loaded / total);
          return texture;
        }),
      );
      loadedSets[key] = {
        map: configureTexture(diff, true, anisotropy),
        normalMap: configureTexture(normal, false, anisotropy),
        roughnessMap: configureTexture(rough, false, anisotropy),
        aoMap: configureTexture(ao, false, anisotropy),
      };
    }),
  );

  const materials = {};

  function pbr(key, options = {}) {
    const maps = loadedSets[key];
    const { uvUnit, normalScale, ...materialOptions } = options;
    const material = new THREE.MeshStandardMaterial({
      map: maps?.map ?? null,
      normalMap: maps?.normalMap ?? null,
      roughnessMap: maps?.roughnessMap ?? null,
      aoMap: maps?.aoMap ?? null,
      roughness: 1,
      metalness: 0,
      ...materialOptions,
    });
    if (material.normalMap) material.normalScale = normalScale ?? new THREE.Vector2(0.65, 0.65);
    if (material.aoMap) material.aoMapIntensity = 0.6;
    material.dithering = true;
    material.userData.uvUnit = uvUnit ?? 2.6;
    return material;
  }

  materials.wall = pbr("plaster", {
    color: 0xb7b09a,
    roughness: 0.95,
    metalness: 0,
    uvUnit: 3.2,
    normalScale: new THREE.Vector2(0.4, 0.4),
  });
  materials.wallShade = pbr("plaster", {
    color: 0x8b8878,
    roughness: 1,
    uvUnit: 3.2,
    normalScale: new THREE.Vector2(0.4, 0.4),
  });
  materials.wallDamaged = pbr("damaged", {
    color: 0xa6a08d,
    roughness: 0.97,
    uvUnit: 3.0,
    normalScale: new THREE.Vector2(0.8, 0.8),
  });
  materials.wallDark = pbr("damaged", {
    color: 0x6b6c65,
    roughness: 1,
    uvUnit: 2.7,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  materials.concrete = pbr("concrete", {
    color: 0xa9aaa2,
    roughness: 0.98,
    uvUnit: 3.0,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  materials.concreteDark = pbr("concrete", {
    color: 0x686b66,
    roughness: 1,
    uvUnit: 2.8,
    normalScale: new THREE.Vector2(0.85, 0.85),
  });
  materials.lino = pbr("lino", {
    color: 0xa8a189,
    roughness: 0.74,
    metalness: 0.04,
    uvUnit: 2.3,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });
  materials.linoCold = pbr("lino", {
    color: 0x78817b,
    roughness: 0.78,
    metalness: 0.03,
    uvUnit: 2.3,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });
  materials.floorConcrete = pbr("wornConcrete", {
    color: 0x99978d,
    roughness: 1,
    uvUnit: 2.5,
    normalScale: new THREE.Vector2(0.8, 0.8),
  });
  materials.floorConcreteDark = pbr("wornConcrete", {
    color: 0x5c5e5a,
    roughness: 1,
    uvUnit: 2.5,
    normalScale: new THREE.Vector2(1, 1),
  });
  materials.rust = pbr("rust", {
    color: 0x9d9286,
    roughness: 0.94,
    metalness: 0.48,
    uvUnit: 1.35,
    normalScale: new THREE.Vector2(0.95, 0.95),
  });
  materials.rustDark = pbr("rust", {
    color: 0x5d554f,
    roughness: 1,
    metalness: 0.55,
    uvUnit: 1.35,
    normalScale: new THREE.Vector2(0.95, 0.95),
  });
  materials.paintedMetal = pbr("shutter", {
    color: 0x7a8c7c,
    roughness: 0.74,
    metalness: 0.42,
    uvUnit: 1.05,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  materials.paintedMetalDark = pbr("shutter", {
    color: 0x4e5b54,
    roughness: 0.8,
    metalness: 0.5,
    uvUnit: 1.05,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  materials.paintedMetalWarm = pbr("shutter", {
    color: 0x958b74,
    roughness: 0.8,
    metalness: 0.35,
    uvUnit: 1.05,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  materials.wood = pbr("wood", {
    color: 0x9a8269,
    roughness: 0.88,
    metalness: 0.02,
    uvUnit: 1.4,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });
  materials.woodDark = pbr("wood", {
    color: 0x5c4e3f,
    roughness: 0.9,
    uvUnit: 1.4,
    normalScale: new THREE.Vector2(0.6, 0.6),
  });
  materials.steel = pbr("steel", {
    color: 0x8f948f,
    roughness: 0.86,
    metalness: 0.76,
    uvUnit: 1.2,
    normalScale: new THREE.Vector2(0.75, 0.75),
  });
  materials.steelDark = pbr("steel", {
    color: 0x4c514d,
    roughness: 0.9,
    metalness: 0.8,
    uvUnit: 1.2,
    normalScale: new THREE.Vector2(0.75, 0.75),
  });
  materials.snow = pbr("snow", {
    color: 0xd7dfe0,
    roughness: 1,
    metalness: 0,
    uvUnit: 3.2,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });
  materials.ceiling = new THREE.MeshStandardMaterial({
    map: makeCeilingTexture(),
    color: 0x9c9786,
    roughness: 1,
    metalness: 0,
    dithering: true,
  });
  materials.ceiling.userData.uvUnit = 3.0;

  // Solid and non-tiling materials.
  materials.darkMetal = new THREE.MeshStandardMaterial({ color: 0x161b18, roughness: 0.38, metalness: 0.75 });
  materials.pipeMetal = new THREE.MeshStandardMaterial({ color: 0x3d403b, roughness: 0.5, metalness: 0.7 });
  materials.blackRubber = new THREE.MeshStandardMaterial({ color: 0x080a09, roughness: 0.88, metalness: 0.05 });
  materials.brass = new THREE.MeshStandardMaterial({ color: 0x806a45, roughness: 0.38, metalness: 0.82 });
  materials.copper = new THREE.MeshStandardMaterial({ color: 0x7b4c33, roughness: 0.48, metalness: 0.78 });
  materials.greenPaint = new THREE.MeshStandardMaterial({ color: 0x2f4138, roughness: 0.62, metalness: 0.12 });
  materials.paleGreen = new THREE.MeshStandardMaterial({ color: 0x768375, roughness: 0.8, metalness: 0.04 });
  materials.redPaint = new THREE.MeshStandardMaterial({ color: 0x5b251f, roughness: 0.7, metalness: 0.18 });
  materials.bone = new THREE.MeshStandardMaterial({ color: 0xc7bfa8, roughness: 0.82, metalness: 0 });
  materials.paper = new THREE.MeshStandardMaterial({ color: 0xc9bea3, roughness: 0.92, metalness: 0 });
  materials.paperDark = new THREE.MeshStandardMaterial({ color: 0x837962, roughness: 0.95 });
  materials.cardboard = new THREE.MeshStandardMaterial({ color: 0x664f34, roughness: 0.95 });
  materials.ceramic = new THREE.MeshStandardMaterial({ color: 0x928d79, roughness: 0.48, metalness: 0.02 });
  materials.rubberHose = new THREE.MeshStandardMaterial({ color: 0x161713, roughness: 0.72, metalness: 0.15 });
  materials.cork = new THREE.MeshStandardMaterial({ color: 0x71583b, roughness: 1 });
  materials.fabricGreen = new THREE.MeshStandardMaterial({ color: 0x3c483b, roughness: 1 });
  materials.fabricBrown = new THREE.MeshStandardMaterial({ color: 0x46372b, roughness: 1 });
  materials.fabricDark = new THREE.MeshStandardMaterial({ color: 0x22261f, roughness: 1 });
  materials.porcelain = new THREE.MeshStandardMaterial({ color: 0xb9b6a8, roughness: 0.36, metalness: 0.02 });
  materials.plasticBlack = new THREE.MeshStandardMaterial({ color: 0x121411, roughness: 0.52, metalness: 0.08 });
  materials.yellowPaint = new THREE.MeshStandardMaterial({ color: 0x927c3d, roughness: 0.7, metalness: 0.12 });
  materials.bluePaint = new THREE.MeshStandardMaterial({ color: 0x334954, roughness: 0.6, metalness: 0.2 });
  materials.mapPaper = new THREE.MeshStandardMaterial({ color: 0xa79c81, roughness: 0.95, metalness: 0 });
  materials.water = new THREE.MeshPhysicalMaterial({
    color: 0x060b0c,
    roughness: 0.055,
    metalness: 0.12,
    transparent: true,
    opacity: 0.72,
    envMapIntensity: 2.2,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    alphaMap: makePuddleMask(),
    normalMap: makePuddleNormal(),
    normalScale: new THREE.Vector2(0.14, 0.14),
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  materials.water.map = null;
  materials.water.normalMap.repeat.set(1.4, 1.4);

  materials.glass = new THREE.MeshPhysicalMaterial({
    color: 0x9fb4b3,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.14,
    envMapIntensity: 1.8,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  materials.glassFrost = new THREE.MeshStandardMaterial({
    color: 0x899496,
    roughness: 0.55,
    metalness: 0,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  materials.mirror = new THREE.MeshStandardMaterial({
    color: 0x1a2322,
    roughness: 0.08,
    metalness: 1,
    envMapIntensity: 1.2,
  });

  // Emissive surfaces.
  materials.lampWarm = new THREE.MeshStandardMaterial({
    color: 0x3a2b18,
    emissive: 0xffc47a,
    emissiveIntensity: 3.4,
    roughness: 0.32,
  });
  materials.lampCool = new THREE.MeshStandardMaterial({
    color: 0x2f3832,
    emissive: 0xbfd6c7,
    emissiveIntensity: 2.6,
    roughness: 0.38,
  });
  materials.ledRed = new THREE.MeshStandardMaterial({
    color: 0x200908,
    emissive: 0xff3b26,
    emissiveIntensity: 3.8,
    roughness: 0.3,
  });
  materials.ledGreen = new THREE.MeshStandardMaterial({
    color: 0x0d1a10,
    emissive: 0x73d291,
    emissiveIntensity: 2.8,
    roughness: 0.35,
  });
  materials.ledAmber = new THREE.MeshStandardMaterial({
    color: 0x1d1407,
    emissive: 0xffb45c,
    emissiveIntensity: 3.1,
    roughness: 0.3,
  });
  materials.screenGlow = new THREE.MeshBasicMaterial({ color: 0x8ab09a, toneMapped: false });
  materials.screenDark = new THREE.MeshStandardMaterial({ color: 0x101714, roughness: 0.25, metalness: 0.35 });

  // Textured decals and particles.
  materials.dirtDecal = new THREE.MeshBasicMaterial({
    map: makeDirtDecal(3, "28,22,14"),
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });
  materials.waterStain = new THREE.MeshBasicMaterial({
    map: makeDirtDecal(9, "52,42,26"),
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });
  materials.particleTexture = makeParticleTexture();
  materials.dustTexture = makeParticleTexture();

  return materials;
}

export function createEnvironment(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040708);
  const panel = (w, h, color, x, y, z, ry = 0) => {
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    scene.add(mesh);
  };
  // Cold sky-side slit, two sodium strips, one red indicator.
  panel(9, 4, 0x3b4d54, 0, 4.5, -10, 0);
  panel(7, 0.35, 0xd8b075, -5, 5.0, 0, Math.PI / 2);
  panel(7, 0.35, 0xd8b075, 6, 5.0, 0, -Math.PI / 2);
  panel(2.2, 0.18, 0x8e3f31, 9, 1.9, 3, -Math.PI / 2);
  panel(4, 2, 0x17211f, -9, 1.0, 2, Math.PI / 2);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshBasicMaterial({ color: 0x080b09 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2;
  scene.add(floor);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromScene(scene, 0.04, 0.1, 100);
  pmrem.dispose();
  scene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
  return target.texture;
}
