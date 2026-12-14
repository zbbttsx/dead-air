import * as THREE from "three";
import {
  scaleBoxUV,
  scalePlaneUV,
  clamp,
  damp,
  lerp,
  mulberry32,
  smoothstep,
} from "./utils.js";
import {
  makeSignTexture,
  makePlaqueTexture,
  makeLabelTexture,
  makeClockTexture,
  makeCeilingTexture,
  makeFrostTexture,
  makeHazardTexture,
  makeRadioDialTexture,
  makeScopeTexture,
  drawScope,
  makeTallyTexture,
  makeCrewPhotoTexture,
  makeTopoMapTexture,
  makeScrawlTexture,
  makeWarningPoster,
  makeGaugeTexture,
} from "./textures.js";

const GROUND = 0.06;
const WALL_H = 3.14;
const CEIL = 3.2;
const BS = -4.3;
const BS_H = 2.62;
const BS_CEIL = BS + BS_H;

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class World {
  constructor(scene, materials) {
    this.scene = scene;
    this.M = materials;
    this.root = new THREE.Group();
    this.root.name = "world";
    scene.add(this.root);
    this.colliders = [];
    this.points = {};
    this.documents = {};
    this.powered = false;
    this.emergency = false;
    this.flickerTime = 0;
    this.flickerStrength = 0;
    this.lightFlicker = 1;
    this.tuning = { active: false, progress: 0, frequency: 66.3 };
    this.scopeAccum = 0;
    this.time = 0;
    this.door = { t: 0, target: 0, collider: null, group: null, closedY: 0, openY: 0 };
    this.basementY = BS;
    this.spawn = V(0, 0, 26);
    this.spawnYaw = 0;
    this.basementSpawn = V(6.0, BS, 5.45);
    this.upstairsSpawn = V(6.0, GROUND, 5.45);
    this.buildingBounds = { minX: -7.2, maxX: 7.2, minZ: -13.2, maxZ: 14.2, maxY: 3.9 };
    this.build();
  }

  /* ------------------------------------------------------------------ */
  /* Building blocks                                                     */
  /* ------------------------------------------------------------------ */

  addCollider(cx, cz, width, depth, level = "ground", name = "", enabled = true) {
    const collider = {
      minX: cx - width / 2,
      maxX: cx + width / 2,
      minZ: cz - depth / 2,
      maxZ: cz + depth / 2,
      level,
      name,
      enabled,
    };
    this.colliders.push(collider);
    return collider;
  }

  box(w, h, d, material, x, y, z, options = {}) {
    const {
      rx = 0,
      ry = 0,
      rz = 0,
      parent = this.root,
      cast = true,
      receive = true,
      collide = false,
      level = "ground",
      name = "",
      uv = true,
    } = options;
    const geo = new THREE.BoxGeometry(w, h, d);
    if (uv && material.userData?.uvUnit) scaleBoxUV(geo, w, h, d, material.userData.uvUnit);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.name = name;
    parent.add(mesh);
    if (collide) this.addCollider(x, z, w, d, level, name);
    return mesh;
  }

  cyl(radiusTop, radiusBottom, height, material, x, y, z, options = {}) {
    const {
      segments = 14,
      rx = 0,
      ry = 0,
      rz = 0,
      parent = this.root,
      cast = true,
      receive = true,
      collide = false,
      collideWidth = null,
      collideDepth = null,
      level = "ground",
      name = "",
    } = options;
    const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.name = name;
    parent.add(mesh);
    if (collide) {
      this.addCollider(x, z, collideWidth ?? radiusBottom * 2.2, collideDepth ?? radiusBottom * 2.2, level, name);
    }
    return mesh;
  }

  plane(w, d, material, x, y, z, options = {}) {
    const {
      rx = -Math.PI / 2,
      ry = 0,
      rz = 0,
      parent = this.root,
      receive = true,
      cast = false,
      unit = material.userData?.uvUnit ?? 2.6,
      name = "",
    } = options;
    const geo = new THREE.PlaneGeometry(w, d);
    scalePlaneUV(geo, w, d, unit);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  floor(x0, x1, z0, z1, y, material) {
    const w = x1 - x0;
    const d = z1 - z0;
    return this.plane(w, d, material, (x0 + x1) / 2, y, (z0 + z1) / 2, {
      rx: -Math.PI / 2,
      receive: true,
      unit: material.userData?.uvUnit ?? 2.6,
    });
  }

  ceiling(x0, x1, z0, z1, y, material) {
    const w = x1 - x0;
    const d = z1 - z0;
    return this.plane(w, d, material, (x0 + x1) / 2, y, (z0 + z1) / 2, {
      rx: Math.PI / 2,
      receive: true,
      unit: material.userData?.uvUnit ?? 2.6,
    });
  }

  wallX(x, z0, z1, options = {}) {
    const { y0 = GROUND, height = WALL_H, thickness = 0.16, material = this.M.wall, level = "ground", collide = true, name = "" } = options;
    if (z1 - z0 < 0.01) return null;
    return this.box(thickness, height, z1 - z0, material, x, y0 + height / 2, (z0 + z1) / 2, {
      collide,
      level,
      name,
    });
  }

  wallZ(z, x0, x1, options = {}) {
    const { y0 = GROUND, height = WALL_H, thickness = 0.16, material = this.M.wall, level = "ground", collide = true, name = "" } = options;
    if (x1 - x0 < 0.01) return null;
    return this.box(x1 - x0, height, thickness, material, (x0 + x1) / 2, y0 + height / 2, z, {
      collide,
      level,
      name,
    });
  }

  wallWithDoorX(x, z0, z1, doorZ, options = {}) {
    const { width = 1.1, doorHeight = 2.18, height = WALL_H, material = this.M.wall, level = "ground", name = "doorway" } = options;
    const a = doorZ - width / 2;
    const b = doorZ + width / 2;
    this.wallX(x, z0, a, { height, material, level, name: `${name}-a` });
    this.wallX(x, b, z1, { height, material, level, name: `${name}-b` });
    this.box(0.16, height - doorHeight, width, material, x, GROUND + doorHeight + (height - doorHeight) / 2, doorZ, {
      collide: false,
      level,
    });
  }

  wallWithDoorZ(z, x0, x1, doorX, options = {}) {
    const { width = 1.1, doorHeight = 2.18, height = WALL_H, material = this.M.wall, level = "ground", name = "doorway" } = options;
    const a = doorX - width / 2;
    const b = doorX + width / 2;
    this.wallZ(z, x0, a, { height, material, level, name: `${name}-a` });
    this.wallZ(z, b, x1, { height, material, level, name: `${name}-b` });
    this.box(width, height - doorHeight, 0.16, material, doorX, GROUND + doorHeight + (height - doorHeight) / 2, z, {
      collide: false,
      level,
    });
  }

  beamBetween(a, b, radius, material, options = {}) {
    const start = a.clone();
    const end = b.clone();
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const dir = end.clone().sub(start);
    const length = dir.length();
    const { parent = this.root, cast = true, receive = true } = options;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 6), material);
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  }

  cable(points, radius = 0.015, material = this.M.blackRubber, options = {}) {
    const curve = new THREE.CatmullRomCurve3(points);
    const geo = new THREE.TubeGeometry(curve, Math.max(10, points.length * 8), radius, 5, false);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = options.cast ?? false;
    mesh.receiveShadow = options.receive ?? true;
    (options.parent ?? this.root).add(mesh);
    return mesh;
  }

  addSign(texture, width, height, x, y, z, ry = 0, options = {}) {
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: options.roughness ?? 0.72,
      metalness: options.metalness ?? 0,
      transparent: options.transparent ?? false,
      side: THREE.DoubleSide,
      emissive: options.emissive ?? 0xffffff,
      emissiveMap: options.emissiveMap ?? (options.selfLit ? texture : null),
      emissiveIntensity: options.emissiveIntensity ?? (options.selfLit ? 0.32 : 0),
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    (options.parent ?? this.root).add(mesh);
    return mesh;
  }

  addDecal(material, width, height, x, y, z, ry = 0, rx = 0, opacity = null) {
    const mat = material.clone();
    if (opacity !== null) mat.opacity = opacity;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0);
    mesh.renderOrder = 1;
    this.root.add(mesh);
    return mesh;
  }

  /* ------------------------------------------------------------------ */
  /* Build                                                               */
  /* ------------------------------------------------------------------ */

  build() {
    this.buildSky();
    this.buildLights();
    this.buildTerrain();
    this.buildShell();
    this.buildInterior();
    this.buildExteriorDetails();
    this.buildFurniture();
    this.buildBasement();
    this.buildAtmosphere();
    this.buildPoints();
    this.update(0);
  }

  /* ------------------------------------------------------------------ */
  /* Sky and light                                                       */
  /* ------------------------------------------------------------------ */

  buildSky() {
    const uniforms = {
      uTime: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.28, 0.24, -1).normalize() },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform float uTime;
        uniform vec3 uMoonDir;

        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.54;
          for (int i = 0; i < 5; i++) {
            v += noise(p) * a;
            p = p * 2.03 + vec2(11.2, 4.7);
            a *= 0.48;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.12, 1.0);
          vec3 zenith = vec3(0.004, 0.009, 0.013);
          vec3 horizon = vec3(0.052, 0.078, 0.085);
          vec3 col = mix(horizon, zenith, smoothstep(-0.03, 0.68, h));

          vec2 cloudUV = d.xz / (0.22 + abs(d.y) * 0.7);
          cloudUV = cloudUV * 0.62 + vec2(uTime * 0.008, uTime * 0.003);
          float cloud = fbm(cloudUV * 1.8 + fbm(cloudUV * 0.7) * 1.2);
          cloud = smoothstep(0.38, 0.86, cloud);
          float cloudMask = smoothstep(-0.08, 0.25, h);
          vec3 cloudColor = vec3(0.018, 0.027, 0.031);
          col = mix(col, cloudColor, cloud * cloudMask * 0.82);

          float moon = max(dot(d, uMoonDir), 0.0);
          col += vec3(0.36, 0.44, 0.46) * pow(moon, 180.0) * 0.9;
          col += vec3(0.10, 0.14, 0.15) * pow(moon, 12.0) * 0.22;

          float horizonHaze = pow(1.0 - clamp(abs(h), 0.0, 1.0), 13.0);
          col += vec3(0.08, 0.11, 0.115) * horizonHaze * 0.48;
          col *= 0.92 + 0.08 * smoothstep(-0.1, 0.5, h);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(170, 48, 28), material);
    sky.position.y = -2;
    sky.renderOrder = -100;
    sky.frustumCulled = false;
    this.root.add(sky);
    this.sky = sky;
    this.skyUniforms = uniforms;
  }

  buildLights() {
    this.emergencyLights = [];
    this.poweredLights = [];
    this.basementLights = [];

    this.hemi = new THREE.HemisphereLight(0x607585, 0x111614, 0.32);
    this.root.add(this.hemi);

    this.moon = new THREE.DirectionalLight(0x9bb6cc, 0.72);
    this.moon.position.set(-28, 36, -30);
    this.moon.target.position.set(0, 0, 2);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.camera.left = -34;
    this.moon.shadow.camera.right = 34;
    this.moon.shadow.camera.top = 38;
    this.moon.shadow.camera.bottom = -30;
    this.moon.shadow.camera.near = 1;
    this.moon.shadow.camera.far = 100;
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.035;
    this.root.add(this.moon, this.moon.target);

    // A weak cold fill so the blizzard never reads as pure black.
    this.fill = new THREE.DirectionalLight(0x4c6474, 0.22);
    this.fill.position.set(18, 10, 20);
    this.root.add(this.fill);

    const emergency = (x, y, z, intensity = 1.3, distance = 5.5) => {
      const light = new THREE.PointLight(0xa63a2e, intensity, distance, 2);
      light.position.set(x, y, z);
      light.userData.base = intensity;
      this.root.add(light);
      this.emergencyLights.push(light);
      return light;
    };
    emergency(0, 2.65, 11.2, 1.15, 6.5);
    emergency(0, 2.8, 5.4, 0.8, 4.3);
    emergency(0, 2.8, 0.4, 0.68, 3.8);
    emergency(0, 2.8, -4.6, 0.75, 4);
    emergency(-4.4, 2.8, 3.3, 0.55, 3.5);
    emergency(4.4, 2.8, 3.3, 0.85, 4.6);
    emergency(0, 2.82, -10.2, 0.95, 6.5);

    const powered = (x, y, z, intensity, distance, color = 0xd6dfd1, flicker = 0) => {
      const light = new THREE.PointLight(color, 0, distance, 2);
      light.position.set(x, y, z);
      this.root.add(light);
      this.poweredLights.push({ light, base: intensity, flicker, phase: Math.random() * 20 });
      return light;
    };
    powered(-3.1, 2.85, 11.2, 19, 9, 0xd9e0d2, 0.02);
    powered(3.1, 2.85, 11.2, 17, 9, 0xd3dbcd, 0.03);
    powered(0, 2.9, 5.4, 11, 5.8, 0xcbd6c7, 0.1);
    powered(0, 2.9, 0.4, 10, 5.4);
    powered(0, 2.9, -4.6, 12, 5.8, 0xd1dacb, 0.05);
    powered(-4.4, 2.9, 3.3, 15, 6.4, 0xd6d9c8);
    powered(4.4, 2.9, 3.3, 17, 6.4, 0xd8dccb, 0.03);
    powered(-2.9, 2.9, -10.1, 12, 7.5, 0xcbd7d1);
    powered(2.9, 2.9, -10.1, 12, 7.5, 0xcbd7d1, 0.02);

    this.consoleLight = new THREE.PointLight(0x8fc7a5, 0, 4.5, 2);
    this.consoleLight.position.set(0.6, 1.2, -11.8);
    this.root.add(this.consoleLight);

    this.onAirLight = new THREE.PointLight(0xda4434, 0, 4.5, 2);
    this.onAirLight.position.set(-3.7, 2.45, -12.45);
    this.root.add(this.onAirLight);

    this.entranceLight = new THREE.SpotLight(0xffb66b, 34, 12, 0.68, 0.7, 1.4);
    this.entranceLight.position.set(0, 3.15, 16.4);
    this.entranceLight.target.position.set(0, 0.2, 13.2);
    this.entranceLight.castShadow = false;
    this.root.add(this.entranceLight, this.entranceLight.target);

    this.windowApparitionLight = new THREE.PointLight(0x8e2b24, 0, 9, 1.8);
    this.windowApparitionLight.position.set(3.1, 1.25, -14.7);
    this.root.add(this.windowApparitionLight);

    this.beacon = new THREE.PointLight(0xff2a18, 2.4, 25, 1.8);
    this.beacon.position.set(-11.5, 22.2, -4.2);
    this.root.add(this.beacon);
    this.beaconPhase = 0;

    this.towerLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff3b23, toneMapped: false }),
    );
    this.towerLamp.position.set(-11.5, 22.2, -4.2);
    this.root.add(this.towerLamp);
  }

  /* ------------------------------------------------------------------ */
  /* Terrain and snow                                                    */
  /* ------------------------------------------------------------------ */

  buildTerrain() {
    const segments = 100;
    const size = 150;
    const geo = new THREE.PlaneGeometry(size, size, segments, segments);
    const positions = geo.attributes.position;
    const seed = 119;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const y = positions.getY(i);
      const r = Math.sqrt(x * x + y * y);
      const rim = smoothstep(27, 64, r);
      const rough = Math.sin(x * 0.12 + 1.3) * Math.cos(y * 0.09 - 0.4) * 0.35
        + Math.sin(x * 0.031 - y * 0.043) * 0.85
        + Math.sin(x * 0.29 + y * 0.18) * 0.09;
      const drift = rim * (1.8 + rough * 2.1) + (1 - rim) * Math.sin(x * 0.4 + y * 0.3) * 0.01;
      positions.setZ(i, drift);
    }
    geo.computeVertexNormals();
    scalePlaneUV(geo, size, size, this.M.snow.userData.uvUnit);
    const terrain = new THREE.Mesh(geo, this.M.snow);
    terrain.rotation.x = -Math.PI / 2;
    terrain.position.y = -0.02;
    terrain.receiveShadow = true;
    terrain.castShadow = false;
    terrain.name = "snow-terrain";
    this.root.add(terrain);
    this.terrain = terrain;

    // Snow sparkle crystals, mostly visible in the flashlight.
    const sparkleCount = 950;
    const sparkleGeo = new THREE.BufferGeometry();
    const sparklePos = new Float32Array(sparkleCount * 3);
    const rng = mulberry32(seed + 9);
    for (let i = 0; i < sparkleCount; i++) {
      const a = rng() * Math.PI * 2;
      const r = 2 + Math.pow(rng(), 0.55) * 29;
      sparklePos[i * 3] = Math.cos(a) * r;
      sparklePos[i * 3 + 1] = 0.025 + rng() * 0.06;
      sparklePos[i * 3 + 2] = Math.sin(a) * r + 5;
    }
    sparkleGeo.setAttribute("position", new THREE.BufferAttribute(sparklePos, 3));
    const sparkleMat = new THREE.PointsMaterial({
      color: 0xdce9ec,
      size: 0.022,
      map: this.M.particleTexture,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const sparkles = new THREE.Points(sparkleGeo, sparkleMat);
    sparkles.name = "snow-sparkle";
    this.root.add(sparkles);
    this.sparkles = sparkles;

    // Boundary colliders keep the player in the designed slice of mountain.
    this.addCollider(0, 35.8, 60, 0.4, "ground", "boundary-north");
    this.addCollider(0, -19.8, 60, 0.4, "ground", "boundary-south");
    this.addCollider(-29.8, 6, 0.4, 58, "ground", "boundary-west");
    this.addCollider(29.8, 6, 0.4, 58, "ground", "boundary-east");

    // Blown snow drifts around the approach and the bunker.
    const driftMat = this.M.snow;
    const drift = (x, z, sx, sy, sz, ry = 0) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), driftMat);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x, -0.03, z);
      mesh.rotation.y = ry;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      this.root.add(mesh);
    };
    drift(-4.6, 15.4, 2.6, 0.33, 1.6, 0.2);
    drift(4.4, 15.8, 2.8, 0.4, 1.5, -0.3);
    drift(-7.6, 12.2, 2.2, 0.5, 3.2, 0.7);
    drift(8.0, 9.8, 3.1, 0.36, 2.2, 0.2);
    drift(-11.2, 4.6, 6.0, 0.65, 5.0, 0.4);
    drift(12.5, -2.0, 4.5, 0.52, 7.5, -0.7);
    drift(2.0, 18.4, 3.8, 0.3, 1.1, 0.1);
    drift(-2.8, 21.0, 3.2, 0.22, 1.2, -0.1);
  }

  /* ------------------------------------------------------------------ */
  /* Shell                                                               */
  /* ------------------------------------------------------------------ */

  buildShell() {
    const M = this.M;
    const wall = M.wall;
    const concrete = M.concreteDark;

    // Foundation and floors -------------------------------------------------
    this.box(14.8, 0.35, 29.4, concrete, 0, -0.17, 0.5, { cast: false, receive: true });
    this.box(12.8, 0.35, 7.0, concrete, 0, -0.17, -10.0, { cast: false, receive: true });

    this.floor(-6.95, 6.95, 8.0, 13.95, GROUND, M.lino);
    this.floor(-1.5, 1.5, -7.0, 8.0, GROUND, M.lino);
    this.floor(-6.95, -1.5, 1.0, 8.0, GROUND, M.lino);
    this.floor(1.5, 6.95, 1.0, 8.0, GROUND, M.floorConcrete);
    this.floor(-5.95, 5.95, -13.0, -7.0, GROUND, M.lino);
    // Dark floors behind the closed archive doors.
    this.floor(-6.95, -1.5, -7.0, 1.0, GROUND, M.floorConcreteDark);
    this.floor(1.5, 6.95, -7.0, 1.0, GROUND, M.floorConcreteDark);

    // Interior ceilings.
    this.ceiling(-6.95, 6.95, 8.0, 13.95, CEIL, M.ceiling);
    this.ceiling(-1.5, 1.5, -7.0, 8.0, CEIL, M.ceiling);
    this.ceiling(-6.95, -1.5, 1.0, 8.0, CEIL, M.ceiling);
    this.ceiling(1.5, 6.95, 1.0, 8.0, CEIL, M.ceiling);
    this.ceiling(-5.95, 5.95, -13.0, -7.0, CEIL, M.ceiling);
    this.ceiling(-6.95, -1.5, -7.0, 1.0, CEIL, M.ceiling);
    this.ceiling(1.5, 6.95, -7.0, 1.0, CEIL, M.ceiling);

    // Exterior shell. The thickness leaves a 0.15 m outer step for cladding.
    this.wallZ(14.08, -7.1, -1.1, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-front-west" });
    this.wallZ(14.08, 1.1, 7.1, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-front-east" });
    this.box(2.2, 1.08, 0.3, wall, 0, 3.36, 14.08, { collide: false, name: "outer-front-header" });
    this.wallX(-7.1, -7.0, 14.08, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-west" });
    this.wallX(7.1, -7.0, 14.08, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-east" });
    this.wallZ(-7.0, -7.1, -6.1, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-step-west" });
    this.wallZ(-7.0, 6.1, 7.1, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-step-east" });
    this.wallX(-6.1, -13.08, -7.0, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-control-west" });
    this.wallX(6.1, -13.08, -7.0, { y0: 0, height: 3.9, thickness: 0.3, material: wall, name: "outer-control-east" });

    // North control wall with a broad observation window.
    this.box(12.2, 1.15, 0.3, wall, 0, 0.575, -13.08, { collide: true, name: "control-window-sill" });
    this.box(12.2, 1.15, 0.3, wall, 0, 3.325, -13.08, { collide: false, name: "control-window-header" });
    this.box(1.2, 1.6, 0.3, wall, -5.5, 1.95, -13.08, { collide: true, name: "control-window-pillar-west" });
    this.box(1.2, 1.6, 0.3, wall, 5.5, 1.95, -13.08, { collide: true, name: "control-window-pillar-east" });
    this.box(0.22, 1.6, 0.32, wall, -1.72, 1.95, -13.08, { collide: false, name: "window-mullion-a" });
    this.box(0.22, 1.6, 0.32, wall, 1.72, 1.95, -13.08, { collide: false, name: "window-mullion-b" });

    // Window glass panes and frost.
    const frost = makeFrostTexture();
    const panes = [
      [-3.6, 3.35], [0, 3.35], [3.6, 3.35],
    ];
    for (const [x, w] of panes) {
      this.plane(w, 1.56, M.glass, x, 1.95, -12.91, { rx: 0, receive: false, unit: 1 });
      const f = new THREE.Mesh(
        new THREE.PlaneGeometry(w, 1.56),
        new THREE.MeshBasicMaterial({
          map: frost,
          transparent: true,
          opacity: 0.56,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
      );
      f.position.set(x, 1.95, -12.88);
      this.root.add(f);
    }
    // Window frame and sill.
    this.box(9.95, 0.12, 0.2, M.darkMetal, 0, 1.19, -12.84, { collide: false, cast: true });
    this.box(9.95, 0.12, 0.2, M.darkMetal, 0, 2.71, -12.84, { collide: false, cast: true });
    this.box(9.95, 0.08, 0.26, M.steelDark, 0, 1.15, -12.81, { collide: false });
    for (const x of [-5.0, -1.62, 1.62, 5.0]) {
      this.box(0.08, 1.6, 0.16, M.darkMetal, x, 1.95, -12.84, { collide: false, cast: true });
    }

    // Partition walls ------------------------------------------------------
    // Lobby's north wall / front wall of the side rooms, with a central double-door.
    this.wallZ(8.0, -7.0, -1.0, { name: "lobby-north-west" });
    this.wallZ(8.0, 1.0, 7.0, { name: "lobby-north-east" });
    this.box(2.0, WALL_H - 2.55, 0.16, wall, 0, GROUND + 2.55 + (WALL_H - 2.55) / 2, 8.0, {
      collide: false,
      name: "lobby-north-header",
    });

    // Corridor walls with openings to the break room and generator.
    const corridorDoorZ = 4.45;
    const archiveDoorZ = -3.1;
    const doorW = 1.12;
    for (const side of [-1, 1]) {
      const x = side * 1.5;
      this.wallX(x, -7.0, archiveDoorZ - doorW / 2, { name: `corridor-wall-${side}-a` });
      this.wallX(x, archiveDoorZ + doorW / 2, corridorDoorZ - doorW / 2, { name: `corridor-wall-${side}-b` });
      this.wallX(x, corridorDoorZ + doorW / 2, 8.0, { name: `corridor-wall-${side}-c` });
      this.box(0.16, WALL_H - 2.2, doorW, wall, x, GROUND + 2.2 + (WALL_H - 2.2) / 2, archiveDoorZ, {
        collide: false,
      });
      this.box(0.16, WALL_H - 2.2, doorW, wall, x, GROUND + 2.2 + (WALL_H - 2.2) / 2, corridorDoorZ, {
        collide: false,
      });
    }

    // Side rooms' shared north wall.
    this.wallZ(1.0, -7.0, -1.5, { name: "rooms-north-west" });
    this.wallZ(1.0, 1.5, 7.0, { name: "rooms-north-east" });

    // Control room south wall.
    this.wallZ(-7.0, -6.1, -1.5, { thickness: 0.18, name: "control-south-west" });
    this.wallZ(-7.0, 1.5, 6.1, { thickness: 0.18, name: "control-south-east" });
    this.box(3.0, WALL_H - 2.55, 0.18, wall, 0, GROUND + 2.55 + (WALL_H - 2.55) / 2, -7.0, {
      collide: false,
    });

    // Door trim and wainscoting.
    this.addDoorFrame(1.5, corridorDoorZ, "z", 1.12, 2.2);
    this.addDoorFrame(-1.5, corridorDoorZ, "z", 1.12, 2.2);
    this.addDoorFrame(1.5, archiveDoorZ, "z", 1.12, 2.2);
    this.addDoorFrame(-1.5, archiveDoorZ, "z", 1.12, 2.2);
    this.addDoorFrame(0, 8.0, "x", 2.0, 2.55);
    this.addDoorFrame(0, 14.08, "x", 2.2, 2.8, 0.34);

    for (const side of [-1, 1]) {
      this.addWainscotAlongX(side * 1.475, -6.9, -3.66);
      this.addWainscotAlongX(side * 1.475, -2.54, 3.89);
      this.addWainscotAlongX(side * 1.475, 5.01, 7.9);
      this.addWainscotAlongX(side * 6.94, 8.0, 13.9);
    }
    this.addWainscotAlongZ(13.93, -6.9, -1.15);
    this.addWainscotAlongZ(13.93, 1.15, 6.9);
    this.addWainscotAlongZ(8.12, -6.9, -1.0);
    this.addWainscotAlongZ(8.12, 1.0, 6.9);

    // Ceiling beams and pipe sleeves add scale to the corridor.
    for (const z of [-6.2, -2.4, 1.4, 5.2]) {
      this.box(3.14, 0.18, 0.24, M.concreteDark, 0, 3.09, z, { collide: false, receive: true });
    }

    // Roof, parapets and snow.
    this.box(14.5, 0.18, 29.3, concrete, 0, 3.82, 0.5, { collide: false });
    this.box(12.4, 0.18, 6.3, concrete, 0, 3.92, -10.05, { collide: false });
    const roofSnowMat = M.snow;
    this.box(14.0, 0.06, 28.8, roofSnowMat, 0, 3.94, 0.5, { cast: false, receive: true });
    this.box(11.9, 0.06, 5.8, roofSnowMat, 0, 4.04, -10.05, { cast: false, receive: true });
    for (const x of [-7.0, 7.0]) {
      this.box(0.22, 0.4, 29.0, concrete, x, 4.12, 0.5, { collide: false });
    }
    this.box(14.2, 0.4, 0.22, concrete, 0, 4.12, 14.2, { collide: false });
    this.box(12.2, 0.4, 0.22, concrete, 0, 4.22, -13.2, { collide: false });

    // Snow caps perched on the parapet and sills.
    this.box(0.3, 0.14, 29.0, roofSnowMat, -7.0, 4.36, 0.5, { cast: false });
    this.box(0.3, 0.14, 29.0, roofSnowMat, 7.0, 4.36, 0.5, { cast: false });
    this.box(14.2, 0.14, 0.3, roofSnowMat, 0, 4.36, 14.2, { cast: false });
    this.box(9.9, 0.08, 0.35, roofSnowMat, 0, 1.22, -12.78, { cast: false });

    // Exterior concrete cladding panels.
    this.addExteriorCladding(concrete, wall);

    // Entrance canopy and threshold.
    this.box(4.8, 0.26, 1.55, concrete, 0, 2.95, 14.82, { collide: false });
    this.box(4.9, 0.05, 1.62, roofSnowMat, 0, 3.1, 14.82, { cast: false });
    this.box(3.1, 0.14, 1.3, concrete, 0, 0.07, 14.85, { collide: false, receive: true });
    this.box(2.35, 0.14, 0.2, M.steelDark, 0, 0.16, 14.10, { collide: false });

    // Entrance blast door.
    this.door.group = new THREE.Group();
    this.door.group.position.set(0, 0, 0);
    this.root.add(this.door.group);
    const doorMesh = this.box(2.1, 2.72, 0.14, M.paintedMetalDark, 0, 1.42, 14.06, {
      parent: this.door.group,
      collide: false,
      cast: true,
      name: "blast-door",
    });
    for (let i = 0; i < 5; i++) {
      this.box(2.02, 0.06, 0.03, M.rustDark, 0, 0.38 + i * 0.52, 13.97, {
        parent: this.door.group,
        collide: false,
        cast: true,
      });
    }
    this.cyl(0.29, 0.29, 0.05, M.steel, 0, 1.43, 13.96, {
      rx: Math.PI / 2,
      parent: this.door.group,
      collide: false,
      segments: 24,
    });
    this.cyl(0.26, 0.26, 0.06, M.rustDark, 0, 1.43, 13.93, {
      rx: Math.PI / 2,
      parent: this.door.group,
      collide: false,
      segments: 24,
    });
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2;
      this.box(0.05, 0.5, 0.06, M.steelDark, Math.cos(angle) * 0.17, 1.43 + Math.sin(angle) * 0.17, 13.90, {
        rz: angle,
        parent: this.door.group,
        collide: false,
      });
    }
    this.box(0.16, 0.52, 0.1, M.brass, 0, 0.76, 13.92, { parent: this.door.group, collide: false });
    this.box(0.2, 0.28, 0.1, M.redPaint, 0, 1.42, 13.88, { parent: this.door.group, collide: false });

    this.door.closedY = 0;
    this.door.openY = 2.95;
    this.door.collider = this.addCollider(0, 14.08, 2.2, 0.35, "ground", "blast-door", true);
    this.door.t = 0;
    this.door.target = 0;

    // Hydraulic arms and hanging chains.
    for (const side of [-1, 1]) {
      this.cyl(0.05, 0.05, 0.82, M.steelDark, side * 1.36, 2.78, 14.48, {
        rz: Math.PI / 2.8 * side,
        collide: false,
      });
      this.cyl(0.035, 0.035, 0.9, M.rustDark, side * 0.84, 3.1, 13.98, { collide: false });
    }

    // Entry signage and lamp.
    const entrySign = makeSignTexture("KESTREL RIDGE", "RELAY STATION — 74.13 MHz", {
      width: 1200,
      height: 360,
      bg: "#252a24",
      fg: "#c9c1a8",
      accent: "#9c8151",
      titleSize: 96,
      subtitleSize: 27,
      height: 360,
    });
    this.addSign(entrySign, 3.3, 1.0, 0, 3.52, 14.29, 0);
    this.addSign(makeLabelTexture("AUTHORIZED PERSONNEL", { width: 700, height: 120, bg: "#b7ae93", fg: "#27271f", size: 34 }), 1.25, 0.2, 0, 2.72, 14.31, 0);
    this.buildEntranceLamp();

    // Stenciled numbers and small service hatch on the facade.
    this.addSign(makeLabelTexture("03", { width: 256, height: 256, bg: "#252a24", fg: "#a49b83", size: 140, border: false }), 0.34, 0.34, -2.62, 1.46, 14.31, 0);
    this.addSign(makeLabelTexture("KR-74", { width: 512, height: 160, bg: "#252a24", fg: "#a49b83", size: 58, border: false }), 0.62, 0.2, 2.95, 1.44, 14.31, 0);
    this.box(1.1, 0.8, 0.08, M.steelDark, 3.95, 0.62, 14.32, { collide: false });
    this.box(0.92, 0.64, 0.03, M.rustDark, 3.95, 0.62, 14.37, { collide: false });
    this.addSign(makeLabelTexture("CABLE VAULT", { width: 512, height: 140, bg: "#b1a78c", fg: "#25251f", size: 42 }), 0.8, 0.19, 3.95, 1.15, 14.40, 0);

    // Icicles along the canopy edge.
    for (let i = 0; i < 9; i++) {
      const x = -2.1 + i * 0.52;
      const len = 0.12 + ((i * 37) % 11) * 0.03;
      const icicle = new THREE.Mesh(new THREE.ConeGeometry(0.035, len, 5), M.glassFrost);
      icicle.position.set(x, 2.92 - len / 2, 15.57);
      icicle.rotation.x = Math.PI;
      icicle.castShadow = false;
      this.root.add(icicle);
    }

    // Window exterior frame cladding surrounds, but keeps the view open.
    this.box(12.2, 1.2, 0.06, concrete, 0, 0.57, -13.27, { collide: false, receive: true });
    this.box(12.2, 1.2, 0.06, concrete, 0, 3.34, -13.27, { collide: false, receive: true });
    this.box(1.2, 1.6, 0.06, concrete, -5.5, 1.95, -13.27, { collide: false, receive: true });
    this.box(1.2, 1.6, 0.06, concrete, 5.5, 1.95, -13.27, { collide: false, receive: true });
    this.box(11.0, 0.12, 0.7, concrete, 0, 1.12, -13.34, { collide: false, receive: true });
    this.box(11.0, 0.06, 0.72, roofSnowMat, 0, 1.19, -13.34, { collide: false });
  }

  addExteriorCladding(concrete, wall) {
    const M = this.M;
    // Front facade split around the blast door.
    this.box(5.85, 3.88, 0.09, concrete, -4.02, 1.95, 14.27, { collide: false, receive: true });
    this.box(5.85, 3.88, 0.09, concrete, 4.02, 1.95, 14.27, { collide: false, receive: true });
    this.box(2.22, 1.08, 0.09, concrete, 0, 3.37, 14.28, { collide: false, receive: true });
    // West / east side cladding.
    this.box(0.09, 3.88, 21.05, concrete, -7.25, 1.95, 3.55, { collide: false, receive: true });
    this.box(0.09, 3.88, 21.05, concrete, 7.25, 1.95, 3.55, { collide: false, receive: true });
    // Control extension sides and north face.
    this.box(0.09, 3.88, 5.95, concrete, -6.25, 1.95, -10.02, { collide: false, receive: true });
    this.box(0.09, 3.88, 5.95, concrete, 6.25, 1.95, -10.02, { collide: false, receive: true });
    // Horizontal reveal lines.
    for (const x of [-7.31, 7.31]) {
      for (const y of [1.18, 2.36, 3.45]) {
        this.box(0.035, 0.045, 20.9, M.steelDark, x, y, 3.55, { collide: false, cast: false });
      }
    }
    for (const y of [1.18, 2.36, 3.45]) {
      this.box(13.9, 0.045, 0.035, M.steelDark, 0, y, 14.34, { collide: false, cast: false });
    }
    // Vertical expansion joints.
    for (const x of [-5.3, -2.6, 2.6, 5.3]) {
      this.box(0.035, 3.8, 0.04, M.steelDark, x, 1.95, 14.34, { collide: false, cast: false });
    }
    // A few pale patches and rust runs.
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -7.31 : 7.31;
      this.addDecal(M.dirtDecal, 1.2 + (i % 3) * 0.6, 0.9 + (i % 2) * 0.8, side, 1.3 + (i % 3) * 0.56, -1.5 + i * 2.4, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0.4);
    }
    // External conduit and junction boxes.
    for (const side of [-1, 1]) {
      this.cyl(0.04, 0.04, 19.0, M.pipeMetal, side * 7.32, 2.9, 3.6, { collide: false, cast: false });
      this.box(0.22, 0.36, 0.16, M.steelDark, side * 7.34, 1.66, 7.9, { collide: false });
    }
    // Snow on ledges.
    this.box(13.9, 0.06, 0.12, M.snow, 0, 3.86, 14.3, { cast: false });
  }

  addDoorFrame(x, z, axis, width, height, extraDepth = 0) {
    const M = this.M;
    const depth = 0.18 + extraDepth;
    if (axis === "z") {
      this.box(0.09, height, depth, M.steelDark, x, GROUND + height / 2, z - width / 2, { collide: false });
      this.box(0.09, height, depth, M.steelDark, x, GROUND + height / 2, z + width / 2, { collide: false });
      this.box(0.09, 0.1, depth, M.steelDark, x, GROUND + height, z, { collide: false });
    } else {
      this.box(width, 0.1, depth, M.steelDark, x, GROUND + height, z, { collide: false });
      this.box(0.09, height, depth, M.steelDark, x - width / 2, GROUND + height / 2, z, { collide: false });
      this.box(0.09, height, depth, M.steelDark, x + width / 2, GROUND + height / 2, z, { collide: false });
    }
  }

  addWainscotAlongX(x, z0, z1) {
    const M = this.M;
    if (z1 - z0 < 0.1) return;
    this.box(0.035, 0.94, z1 - z0, M.greenPaint, x, GROUND + 0.47, (z0 + z1) / 2, { collide: false, cast: false });
    this.box(0.07, 0.06, z1 - z0, M.woodDark, x, GROUND + 0.97, (z0 + z1) / 2, { collide: false, cast: false });
    this.box(0.07, 0.08, z1 - z0, M.woodDark, x, GROUND + 0.04, (z0 + z1) / 2, { collide: false, cast: false });
    const count = Math.floor((z1 - z0) / 0.72);
    for (let i = 1; i < count; i++) {
      const z = z0 + (i / count) * (z1 - z0);
      this.box(0.045, 0.9, 0.025, M.woodDark, x, GROUND + 0.47, z, { collide: false, cast: false });
    }
  }

  addWainscotAlongZ(z, x0, x1) {
    const M = this.M;
    if (x1 - x0 < 0.1) return;
    this.box(x1 - x0, 0.94, 0.035, M.greenPaint, (x0 + x1) / 2, GROUND + 0.47, z, { collide: false, cast: false });
    this.box(x1 - x0, 0.06, 0.07, M.woodDark, (x0 + x1) / 2, GROUND + 0.97, z, { collide: false, cast: false });
    this.box(x1 - x0, 0.08, 0.07, M.woodDark, (x0 + x1) / 2, GROUND + 0.04, z, { collide: false, cast: false });
    const count = Math.floor((x1 - x0) / 0.72);
    for (let i = 1; i < count; i++) {
      const x = x0 + (i / count) * (x1 - x0);
      this.box(0.025, 0.9, 0.045, M.woodDark, x, GROUND + 0.47, z, { collide: false, cast: false });
    }
  }

  buildEntranceLamp() {
    const M = this.M;
    this.cyl(0.012, 0.012, 0.5, M.steelDark, 0, 2.95, 15.05, { collide: false });
    this.cyl(0.15, 0.18, 0.08, M.steelDark, 0, 2.72, 15.05, { collide: false });
    this.cyl(0.12, 0.12, 0.2, M.lampWarm, 0, 2.58, 15.05, { collide: false, segments: 16 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.cyl(0.007, 0.007, 0.34, M.steelDark, Math.cos(a) * 0.14, 2.58, 15.05, {
        collide: false,
        rz: Math.cos(a) * 0.65,
        rx: Math.sin(a) * 0.65,
      });
    }
    this.cyl(0.16, 0.16, 0.02, M.steelDark, 0, 2.72, 15.05, { collide: false });
  }

  /* ------------------------------------------------------------------ */
  /* Interior                                                            */
  /* ------------------------------------------------------------------ */

  buildInterior() {
    const M = this.M;
    const doorZ = 4.45;
    const archiveZ = -3.1;

    // Open doors into the break room and generator room.
    this.makeSwingDoor(1.5, doorZ, 1.12, 2.18, 86, "east-open", false);
    this.makeSwingDoor(-1.5, doorZ, 1.12, 2.18, -86, "west-open", false);

    // Sealed archive and washroom doors.
    this.makeSwingDoor(1.5, archiveZ, 1.12, 2.18, 0, "east-closed", true);
    this.makeSwingDoor(-1.5, archiveZ, 1.12, 2.18, 0, "west-closed", true);

    // Lobby double doors, pinned open.
    this.makeDoubleDoor(-1.0, 8.0, 1.0, 2.5);
    this.makeDoubleDoor(1.0, 8.0, 1.0, 2.5);

    // Door signage.
    this.addSign(makePlaqueTexture("GENERATOR", "KEEP CLEAR"), 0.72, 0.25, 1.405, 2.55, doorZ, -Math.PI / 2, { selfLit: true, emissiveIntensity: 0.12 });
    this.addSign(makePlaqueTexture("BREAK ROOM", "NIGHT STAFF"), 0.72, 0.25, -1.405, 2.55, doorZ, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.12 });
    this.addSign(makePlaqueTexture("ARCHIVE", "LOCKED"), 0.62, 0.22, 1.405, 2.55, archiveZ, -Math.PI / 2, { selfLit: true, emissiveIntensity: 0.09 });
    this.addSign(makePlaqueTexture("WASH ROOM", "OUT OF ORDER"), 0.62, 0.22, -1.405, 2.55, archiveZ, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.09 });

    // Signage above the lobby doors and beside the entrance.
    this.addSign(makeSignTexture("RELAY CONTROL", "AUTHORIZED PERSONNEL ONLY", { width: 960, height: 280, titleSize: 72, subtitleSize: 22 }), 1.25, 0.36, 0, 2.92, 7.89, Math.PI, { selfLit: true, emissiveIntensity: 0.1 });
    this.addSign(makeSignTexture("CONTROL", "→", { width: 512, height: 256, titleSize: 74 }), 0.5, 0.25, -1.41, 2.58, 6.25, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.13 });
    this.addSign(makeSignTexture("EXIT", "← LOBBY", { width: 512, height: 256, titleSize: 74, accent: "#a34431" }), 1.41, 2.58, 6.25, -Math.PI / 2, { selfLit: true, emissiveIntensity: 0.13 });

    // Notice board on the lobby wall.
    this.box(1.7, 1.05, 0.06, M.woodDark, 6.9, 1.92, 11.2, { collide: false });
    this.box(1.56, 0.91, 0.025, M.cork, 6.87, 1.92, 11.2, { collide: false });
    const noticeRng = mulberry32(402);
    for (let i = 0; i < 9; i++) {
      const py = 1.52 + (i % 3) * 0.25 + noticeRng() * 0.05;
      const pz = 10.55 + Math.floor(i / 3) * 0.48 + noticeRng() * 0.16;
      this.box(0.02, 0.19, 0.15, i === 4 ? M.paperDark : M.paper, 6.84, py, pz, {
        rx: (noticeRng() - 0.5) * 0.08,
        rz: (noticeRng() - 0.5) * 0.08,
        collide: false,
        cast: false,
      });
    }
    this.addSign(makeSignTexture("SILENCE", "IS MANDATORY", { width: 640, height: 420, bg: "#b1a78e", fg: "#282920", titleSize: 92, subtitleSize: 27, accent: "#9d342a", border: true }), 0.62, 0.45, -6.91, 2.08, 10.9, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.08 });

    // Clock stopped at 3:17.
    const clockTex = makeClockTexture();
    const clockMat = new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.62, metalness: 0.05, emissiveMap: clockTex, emissive: 0xffffff, emissiveIntensity: 0.035 });
    const clock = new THREE.Mesh(new THREE.CircleGeometry(0.32, 40), clockMat);
    clock.position.set(-6.89, 2.44, 12.3);
    clock.rotation.y = Math.PI / 2;
    clock.receiveShadow = true;
    this.root.add(clock);
    const clockRim = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.027, 8, 36), M.darkMetal);
    clockRim.position.copy(clock.position);
    clockRim.rotation.y = Math.PI / 2;
    clockRim.castShadow = true;
    this.root.add(clockRim);
    this.clock = clock;

    // Wall clock in the corridor too; the same time everywhere.
    const clock2 = clock.clone();
    clock2.material = clockMat;
    clock2.position.set(1.39, 2.42, -1.35);
    clock2.rotation.y = -Math.PI / 2;
    this.root.add(clock2);
    const clockRim2 = clockRim.clone();
    clockRim2.position.copy(clock2.position);
    clockRim2.rotation.y = -Math.PI / 2;
    this.root.add(clockRim2);

    // Crew photograph, pinned up like a warning.
    const photo = this.addSign(makeCrewPhotoTexture(), 0.8, 0.54, 1.39, 2.18, 1.75, -Math.PI / 2, { selfLit: true, emissiveIntensity: 0.06 });
    photo.userData.decor = true;

    // Corridor radiator.
    this.buildRadiator(-1.36, 1.1, 1.7, Math.PI / 2);
    this.buildRadiator(6.86, 9.65, 1.2, -Math.PI / 2);

    // Ceiling pipes running the length of the corridor.
    this.cyl(0.042, 0.042, 14.9, M.pipeMetal, -1.32, 3.02, 0.45, { rx: Math.PI / 2, collide: false, cast: false });
    this.cyl(0.028, 0.028, 14.9, M.pipeMetal, -1.18, 2.96, 0.45, { rx: Math.PI / 2, collide: false, cast: false });
    this.cyl(0.05, 0.05, 14.9, M.pipeMetal, 1.34, 3.04, 0.45, { rx: Math.PI / 2, collide: false, cast: false });
    for (let z = -6; z <= 7; z += 2.2) {
      this.box(2.9, 0.05, 0.06, M.steelDark, 0, 3.06, z, { collide: false, cast: false });
    }
    this.cable([V(-1.38, 3.06, -6.8), V(-1.34, 2.95, -3), V(-1.39, 3.03, 1), V(-1.35, 2.94, 5), V(-1.38, 3.02, 7.8)], 0.012, M.blackRubber);
    this.cable([V(1.36, 3.02, 7.8), V(1.33, 2.88, 4), V(1.4, 2.96, 0), V(1.32, 2.87, -4), V(1.36, 2.95, -6.8)], 0.01, M.blackRubber);

    // Pipe drops and valves.
    for (const z of [-5.5, 2.0, 6.3]) {
      this.cyl(0.04, 0.04, 2.2, M.pipeMetal, -1.33, 2.0, z, { collide: false, cast: false });
      this.cyl(0.08, 0.08, 0.08, M.rust, -1.33, 1.4, z, { rz: Math.PI / 2, collide: false });
    }

    // Emergency bulkhead lamps.
    for (const z of [12.7, 5.9, -5.8]) {
      this.box(0.24, 0.14, 0.08, M.steelDark, -1.38, 2.65, z, { collide: false });
      this.box(0.17, 0.08, 0.03, M.ledRed, -1.34, 2.65, z, { collide: false, cast: false });
    }

    // Fluorescent fixtures.
    this.addFluorescent(-3.1, 11.2, 0, 1.25);
    this.addFluorescent(3.1, 11.2, 0, 1.25);
    this.addFluorescent(0, 5.4, Math.PI / 2, 1.1);
    this.addFluorescent(0, 0.4, Math.PI / 2, 1.1);
    this.addFluorescent(0, -4.6, Math.PI / 2, 1.1);
    this.addFluorescent(-4.4, 4.25, 0, 1.2);
    this.addFluorescent(4.7, 4.25, Math.PI / 2, 1.25);
    this.addFluorescent(-2.9, -10.2, 0, 1.35);
    this.addFluorescent(2.9, -10.2, 0, 1.35);

    // Floor water and tracked snow.
    this.addPuddle(0.4, 12.35, 1.65, 1.0, 0.24);
    this.addPuddle(-1.2, 11.55, 0.65, 0.5, -0.4);
    this.addPuddle(0.15, 6.1, 1.1, 2.8, 0.18);
    this.addPuddle(-0.65, 2.7, 0.55, 1.2, -0.3);
    this.addPuddle(4.5, 1.9, 1.4, 1.1, 0.5);
    this.addSnowDrift(0.2, 12.95, 1.3, 0.08, 0.6);
    this.addSnowDrift(-1.1, 13.15, 0.7, 0.05, 0.35);

    // A wet-floor warning A-frame.
    const wetSign = makeLabelTexture("CAUTION", { width: 512, height: 640, bg: "#b8a05b", fg: "#24241e", size: 86 });
    const wetMat = new THREE.MeshStandardMaterial({ map: wetSign, roughness: 0.8, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.7), wetMat);
      p.position.set(1.5, 0.42, 12.2);
      p.rotation.x = side * 0.25;
      p.rotation.z = 0.18;
      p.position.z += side * 0.15;
      p.castShadow = true;
      this.root.add(p);
    }

    // Loose papers in the corridor and lobby.
    const paperRng = mulberry32(61);
    for (let i = 0; i < 13; i++) {
      this.box(0.21, 0.004, 0.29, M.paper, -4.5 + paperRng() * 9.4, GROUND + 0.008, 9.2 + paperRng() * 4.2, {
        ry: paperRng() * Math.PI,
        collide: false,
        cast: false,
      });
    }
    for (let i = 0; i < 5; i++) {
      this.box(0.21, 0.004, 0.29, M.paperDark, -0.9 + paperRng() * 1.8, GROUND + 0.008, -5.6 + paperRng() * 10, {
        ry: paperRng() * Math.PI,
        collide: false,
        cast: false,
      });
    }

    // Fire extinguisher and a wall phone.
    this.cyl(0.09, 0.09, 0.5, M.redPaint, 1.39, 1.15, -0.5, { collide: false, segments: 16 });
    this.cyl(0.035, 0.035, 0.22, M.steelDark, 1.39, 1.48, -0.5, { collide: false });
    this.box(0.16, 0.32, 0.25, M.blackRubber, -1.4, 1.5, 7.05, { collide: false });
    this.box(0.1, 0.25, 0.12, M.paperDark, -1.31, 1.5, 7.05, { collide: false });

    // Frost creeping under the lobby door.
    this.addDecal(M.dirtDecal, 1.7, 0.5, 0, 0.12, 13.2, 0, 0, 0.28);
  }

  makeSwingDoor(wallX, zHinge, width, height, openDegrees, key, closed = false) {
    const M = this.M;
    const side = Math.sign(wallX);
    const group = new THREE.Group();
    group.position.set(wallX + side * 0.04, GROUND, zHinge);
    const angle = THREE.MathUtils.degToRad(openDegrees);
    group.rotation.y = closed ? 0 : angle;
    this.root.add(group);

    const leaf = this.box(0.055, height, width, M.paintedMetalWarm, 0, height / 2, width / 2, {
      parent: group,
      collide: false,
      name: `interior-door-${key}`,
    });
    // Small wired-glass window.
    this.box(0.015, 0.42, width * 0.52, M.glass, side * -0.035, height - 0.48, width / 2, {
      parent: group,
      collide: false,
      cast: false,
    });
    this.box(0.015, 0.5, 0.04, M.steelDark, side * -0.04, height - 0.48, width / 2 - width * 0.29, {
      parent: group,
      collide: false,
    });
    this.box(0.015, 0.5, 0.04, M.steelDark, side * -0.04, height - 0.48, width / 2 + width * 0.29, {
      parent: group,
      collide: false,
    });
    this.box(0.015, 0.08, width * 0.56, M.steelDark, side * -0.04, height - 0.24, width / 2, {
      parent: group,
      collide: false,
    });
    // Kick plate and handle.
    this.box(0.02, 0.22, width * 0.86, M.steel, side * -0.045, 0.25, width / 2, {
      parent: group,
      collide: false,
      cast: false,
    });
    this.cyl(0.022, 0.022, 0.14, M.brass, side * -0.08, 1.04, width / 2 + width * 0.36, {
      rx: Math.PI / 2,
      parent: group,
      collide: false,
    });
    this.cyl(0.052, 0.052, 0.05, M.brass, side * -0.11, 1.04, width / 2 + width * 0.36, {
      rx: Math.PI / 2,
      parent: group,
      collide: false,
    });

    if (closed) {
      this.addCollider(wallX, zHinge + width / 2, 0.12, width, "ground", `closed-door-${key}`, true);
    }
    return group;
  }

  makeDoubleDoor(hingeX, z, width, height) {
    const M = this.M;
    const side = Math.sign(hingeX);
    const group = new THREE.Group();
    group.position.set(hingeX, GROUND, z);
    // Open into the corridor, away from the lobby.
    group.rotation.y = side > 0 ? -Math.PI * 0.57 : Math.PI * 0.57;
    this.root.add(group);
    const leaf = this.box(width, height, 0.055, M.paintedMetalWarm, -side * width / 2, height / 2, 0, {
      parent: group,
      collide: false,
    });
    this.box(width * 0.52, 1.2, 0.02, M.glass, -side * width / 2, 1.35, 0.04, {
      parent: group,
      collide: false,
      cast: false,
    });
    this.box(width * 0.58, 0.05, 0.08, M.steelDark, -side * width / 2, 0.75, 0.04, {
      parent: group,
      collide: false,
    });
    this.box(width * 0.58, 0.05, 0.08, M.steelDark, -side * width / 2, 1.95, 0.04, {
      parent: group,
      collide: false,
    });
    this.cyl(0.02, 0.02, 0.24, M.brass, -side * width * 0.83, 1.05, 0.07, {
      parent: group,
      collide: false,
    });
    return group;
  }

  addFluorescent(x, z, rotation = 0, length = 1.2) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotation;
    this.root.add(g);
    this.box(length, 0.09, 0.28, M.steelDark, 0, 3.08, 0, { parent: g, collide: false, cast: false });
    this.box(length * 0.84, 0.025, 0.1, M.lampCool, 0, 3.025, -0.07, { parent: g, collide: false, cast: false });
    this.box(length * 0.84, 0.025, 0.1, M.lampCool, 0, 3.025, 0.07, { parent: g, collide: false, cast: false });
    for (const side of [-1, 1]) {
      this.box(0.02, 0.22, 0.02, M.steelDark, side * (length * 0.3), 3.21, 0, { parent: g, collide: false, cast: false });
    }
    return g;
  }

  buildRadiator(x, z, length, ry) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(0.11, 0.9, length, M.rustDark, 0, GROUND + 0.7, 0, { parent: g, collide: false });
    for (let i = 0; i < Math.floor(length / 0.12); i++) {
      this.box(0.14, 0.74, 0.075, M.rust, 0, GROUND + 0.7, -length / 2 + 0.08 + i * 0.12, {
        parent: g,
        collide: false,
        cast: false,
      });
    }
    this.cyl(0.028, 0.028, length, M.pipeMetal, 0, GROUND + 0.29, 0, { rx: Math.PI / 2, parent: g, collide: false, cast: false });
    this.cyl(0.025, 0.025, 0.6, M.pipeMetal, 0, GROUND + 0.15, length / 2 + 0.05, { parent: g, collide: false });
  }

  addPuddle(x, z, width, depth, rotation = 0, y = null) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), this.M.water);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rotation;
    mesh.position.set(x, (y ?? GROUND) + 0.004, z);
    mesh.renderOrder = 2;
    mesh.receiveShadow = false;
    this.root.add(mesh);
    return mesh;
  }

  addSnowDrift(x, z, width, height, depth) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), this.M.snow);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, height * 0.1, z);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.root.add(mesh);
    return mesh;
  }

  /* ------------------------------------------------------------------ */
  /* Exterior set dressing                                               */
  /* ------------------------------------------------------------------ */

  buildExteriorDetails() {
    this.buildTower();
    this.buildTrees();
    this.buildPath();
    this.buildRoofDetails();
    this.buildSnowmobile();
  }

  buildTower() {
    const M = this.M;
    const tower = new THREE.Group();
    tower.position.set(-11.6, 0, -4.2);
    this.root.add(tower);
    this.tower = tower;

    const height = 22;
    const segments = 5;
    const base = 1.7;
    const top = 0.32;
    const legs = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        legs.push({ sx, sz });
      }
    }

    const pointAt = (leg, t) => {
      const half = lerp(base, top, t);
      return V(leg.sx * half, t * height, leg.sz * half);
    };

    for (const leg of legs) {
      for (let s = 0; s < segments; s++) {
        const t0 = s / segments;
        const t1 = (s + 1) / segments;
        this.beamBetween(pointAt(leg, t0), pointAt(leg, t1), 0.055, M.darkMetal, { parent: tower, cast: false });
      }
    }
    for (let s = 1; s <= segments; s++) {
      const t = s / segments;
      const half = lerp(base, top, t);
      const y = t * height;
      this.beamBetween(V(-half, y, -half), V(half, y, -half), 0.032, M.darkMetal, { parent: tower, cast: false });
      this.beamBetween(V(-half, y, half), V(half, y, half), 0.032, M.darkMetal, { parent: tower, cast: false });
      this.beamBetween(V(-half, y, -half), V(-half, y, half), 0.032, M.darkMetal, { parent: tower, cast: false });
      this.beamBetween(V(half, y, -half), V(half, y, half), 0.032, M.darkMetal, { parent: tower, cast: false });
    }
    for (let s = 0; s < segments; s++) {
      const t0 = s / segments;
      const t1 = (s + 1) / segments;
      for (const sx of [-1, 1]) {
        this.beamBetween(
          V(sx * lerp(base, top, t0), t0 * height, -lerp(base, top, t0)),
          V(sx * lerp(base, top, t1), t1 * height, lerp(base, top, t1)),
          0.025,
          M.rustDark,
          { parent: tower, cast: false },
        );
      }
      for (const sz of [-1, 1]) {
        this.beamBetween(
          V(-lerp(base, top, t0), t0 * height, sz * lerp(base, top, t0)),
          V(lerp(base, top, t1), t1 * height, sz * lerp(base, top, t1)),
          0.025,
          M.rustDark,
          { parent: tower, cast: false },
        );
      }
    }

    // Platforms.
    for (const [t, size] of [[0.55, 1.1], [0.82, 0.72], [1.0, 0.45]]) {
      const y = t * height;
      this.box(size * 2, 0.08, size * 2, M.steelDark, 0, y, 0, { parent: tower, collide: false, cast: false });
    }

    // Microwave dishes.
    for (const y of [11.8, 17.0]) {
      const dish = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 10, 0, Math.PI * 2, 0, Math.PI / 3.2), M.paleGreen);
      dish.position.set(0.75, y, 0.35);
      dish.rotation.x = Math.PI / 2.3;
      dish.rotation.z = -0.2;
      dish.castShadow = false;
      tower.add(dish);
      this.cyl(0.035, 0.035, 0.9, M.steelDark, 0.75, y - 0.45, 0.35, { parent: tower, collide: false, cast: false });
    }

    // Beacon tower cap and cables.
    this.cyl(0.02, 0.02, 2.0, M.steelDark, 0, height + 0.1, 0, { parent: tower, collide: false, cast: false });
    this.cyl(0.05, 0.05, 0.18, M.redPaint, 0, height + 1.0, 0, { parent: tower, collide: false, cast: false });

    // Guy wires.
    const wireMaterial = new THREE.LineBasicMaterial({ color: 0x1d2523, transparent: true, opacity: 0.5 });
    const wirePoints = [];
    const topPoint = V(-11.6, height - 1.0, -4.2);
    for (const anchor of [V(-20, 0, -12), V(-3.5, 0, -13), V(-18, 0, 4.5)]) {
      wirePoints.push(topPoint.clone(), anchor);
    }
    const wireGeo = new THREE.BufferGeometry().setFromPoints(wirePoints);
    const wires = new THREE.LineSegments(wireGeo, wireMaterial);
    this.root.add(wires);

    // Feed cable from the tower to the bunker roof.
    this.cable(
      [V(-11.5, 0.3, -4.0), V(-9.5, 0.2, -3.8), V(-8.0, 2.8, -3.2), V(-7.2, 3.9, -2.6), V(-5.8, 3.95, -2.2)],
      0.045,
      M.blackRubber,
      { cast: false },
    );

    // Base equipment hut.
    this.box(2.4, 1.8, 1.8, M.rustDark, -11.4, 0.9, -2.2, { collide: true, name: "tower-hut" });
    this.box(2.55, 0.08, 1.95, M.snow, -11.4, 1.84, -2.2, { cast: false });
    this.addSign(makeLabelTexture("MAST 03", { width: 512, height: 180, bg: "#8f876f", fg: "#24251f", size: 54 }), 0.7, 0.24, -10.19, 1.1, -2.2, Math.PI / 2);
    // Snow collars around the feet.
    for (const [x, z] of [[-10.2, -5.6], [-13.0, -5.6], [-10.2, -2.8], [-13.0, -2.8]]) {
      this.addSnowDrift(x, z, 0.9, 0.25, 0.9);
    }
  }

  buildTrees() {
    const M = this.M;
    const rng = mulberry32(2384);
    const count = 34;
    const transforms = [];
    for (let i = 0; i < count; i++) {
      let x, z;
      let attempts = 0;
      do {
        x = (rng() - 0.5) * 86;
        z = -20 + rng() * 58;
        attempts++;
      } while (
        attempts < 20 &&
        ((Math.abs(x) < 11 && z > -18 && z < 20) ||
          Math.hypot(x + 11.5, z + 4.2) < 6 ||
          (Math.abs(x) < 4.8 && z > 14) ||
          Math.hypot(x, z - 2) < 15)
      );
      const scale = 0.75 + rng() * 0.9;
      transforms.push({ x, z, scale, rot: rng() * Math.PI * 2, lean: (rng() - 0.5) * 0.05 });
    }

    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.24, 3.0, 6);
    trunkGeo.translate(0, 1.5, 0);
    const trunk = new THREE.InstancedMesh(trunkGeo, M.woodDark, count);
    const layer1Geo = new THREE.ConeGeometry(1.7, 3.8, 7);
    layer1Geo.translate(0, 3.2, 0);
    const layer2Geo = new THREE.ConeGeometry(1.35, 3.1, 7);
    layer2Geo.translate(0, 5.0, 0);
    const layer3Geo = new THREE.ConeGeometry(0.92, 2.7, 7);
    layer3Geo.translate(0, 6.8, 0);
    const branchMat = new THREE.MeshStandardMaterial({ color: 0x18241f, roughness: 0.92, metalness: 0 });
    const layer1 = new THREE.InstancedMesh(layer1Geo, branchMat, count);
    const layer2 = new THREE.InstancedMesh(layer2Geo, branchMat, count);
    const layer3 = new THREE.InstancedMesh(layer3Geo, branchMat, count);
    const snowGeo1 = new THREE.ConeGeometry(1.75, 0.46, 7);
    snowGeo1.translate(0, 4.7, 0);
    const snowGeo2 = new THREE.ConeGeometry(1.4, 0.4, 7);
    snowGeo2.translate(0, 6.1, 0);
    const snowGeo3 = new THREE.ConeGeometry(0.96, 0.34, 7);
    snowGeo3.translate(0, 7.8, 0);
    const snowLayer1 = new THREE.InstancedMesh(snowGeo1, M.snow, count);
    const snowLayer2 = new THREE.InstancedMesh(snowGeo2, M.snow, count);
    const snowLayer3 = new THREE.InstancedMesh(snowGeo3, M.snow, count);

    const dummy = new THREE.Object3D();
    transforms.forEach((t, i) => {
      dummy.position.set(t.x, 0, t.z);
      dummy.rotation.set(t.lean, t.rot, t.lean * 0.5);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      for (const mesh of [trunk, layer1, layer2, layer3, snowLayer1, snowLayer2, snowLayer3]) {
        mesh.setMatrixAt(i, dummy.matrix);
      }
    });
    for (const mesh of [trunk, layer1, layer2, layer3, snowLayer1, snowLayer2, snowLayer3]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    }
    this.trees = [trunk, layer1, layer2, layer3, snowLayer1, snowLayer2, snowLayer3];

    // Snow-covered rocks at the tree line.
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x2c302c, roughness: 0.94, metalness: 0.02 });
    for (let i = 0; i < 14; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = 17 + rng() * 25;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius + 4;
      if (Math.abs(x) < 10 && z > -16 && z < 20) continue;
      const scale = 0.45 + rng() * 1.4;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), rockMat);
      rock.position.set(x, scale * 0.4, z);
      rock.scale.y = 0.55 + rng() * 0.3;
      rock.rotation.set(rng(), rng(), rng());
      rock.receiveShadow = true;
      this.root.add(rock);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(scale * 0.9, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2.8), M.snow);
      cap.position.set(x, scale * 0.55, z);
      cap.scale.set(1.02, 0.45, 1.02);
      cap.receiveShadow = true;
      this.root.add(cap);
    }
  }

  buildPath() {
    const M = this.M;
    const postMat = M.steelDark;
    for (let i = 0; i < 6; i++) {
      const z = 17.4 + i * 2.25;
      for (const side of [-1, 1]) {
        const x = side * (2.6 + (i % 2) * 0.28);
        this.cyl(0.025, 0.03, 1.0, postMat, x, 0.48, z, { collide: false, segments: 6 });
        this.box(0.05, 0.15, 0.04, M.ledAmber, x, 0.78, z + 0.02, { collide: false, cast: false });
      }
    }

    // Chain-link fence fragment with a warning sign.
    for (let i = 0; i < 4; i++) {
      const x = -4.5 + i * 2.2;
      this.cyl(0.035, 0.035, 1.35, M.rustDark, x, 0.68, 18.9, { collide: false, segments: 6 });
    }
    const fenceMat = new THREE.LineBasicMaterial({ color: 0x3f463f, transparent: true, opacity: 0.42 });
    const fencePts = [];
    for (let i = 0; i < 4; i++) {
      for (let h = 0; h < 4; h++) {
        const y0 = 0.2 + h * 0.3;
        fencePts.push(V(-4.5 + i * 2.2, y0, 18.9), V(-4.5 + (i + 1) * 2.2, y0 + 0.3, 18.9));
        if (i < 3) {
          fencePts.push(V(-4.5 + i * 2.2, y0, 18.9), V(-4.5 + i * 2.2, y0 + 0.3, 18.9));
        }
      }
    }
    const fenceGeo = new THREE.BufferGeometry().setFromPoints(fencePts);
    this.root.add(new THREE.LineSegments(fenceGeo, fenceMat));

    const warning = makeSignTexture("NO TRESPASSING", "KESTREL RIDGE RELAY STATION", {
      width: 1200,
      height: 520,
      bg: "#a69b7e",
      fg: "#292923",
      accent: "#933d30",
      titleSize: 102,
      subtitleSize: 25,
      border: true,
    });
    this.addSign(warning, 1.35, 0.62, -3.3, 1.1, 18.85, 0, { selfLit: true, emissiveIntensity: 0.05 });

    // Snow-covered supply crate that never made it inside.
    this.box(1.3, 0.9, 0.9, M.woodDark, 9.1, 0.45, 16.8, { ry: 0.3, collide: true, name: "crate-outside" });
    this.box(1.4, 0.08, 1.0, M.snow, 9.1, 0.93, 16.8, { ry: 0.3, cast: false });
    this.box(0.55, 0.45, 0.5, M.cardboard, 10.2, 0.22, 17.5, { ry: -0.2, collide: false });
    this.box(0.65, 0.12, 0.55, M.snow, 10.2, 0.48, 17.5, { ry: -0.2, cast: false });

    // Wind-carved sastrugi ridges on the approach.
    const rng = mulberry32(765);
    for (let i = 0; i < 11; i++) {
      const x = (rng() - 0.5) * 12;
      const z = 19 + rng() * 20;
      if (Math.abs(x) < 1.6) continue;
      this.addSnowDrift(x, z, 0.8 + rng() * 1.8, 0.08 + rng() * 0.1, 0.35 + rng() * 0.5);
    }
  }

  buildRoofDetails() {
    const M = this.M;
    // Exhaust stack and snow-topped vents.
    this.cyl(0.18, 0.22, 2.4, M.rustDark, 4.8, 5.0, 2.5, { collide: false, segments: 12 });
    this.cyl(0.32, 0.24, 0.28, M.steelDark, 4.8, 6.16, 2.5, { collide: false, segments: 12 });
    this.box(0.9, 0.7, 0.9, M.steelDark, -3.2, 4.3, 5.0, { collide: false });
    this.box(1.0, 0.06, 1.0, M.snow, -3.2, 4.68, 5.0, { cast: false });
    this.box(1.0, 0.6, 1.0, M.steelDark, 2.0, 4.25, 10.2, { collide: false });
    this.box(1.12, 0.06, 1.12, M.snow, 2.0, 4.58, 10.2, { cast: false });
    this.cyl(0.06, 0.06, 1.5, M.pipeMetal, 6.4, 4.75, 8.0, { collide: false, rz: 0.4, cast: false });

    // Broad dish above the control room.
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 3.1), M.paleGreen);
    dish.position.set(-3.4, 4.6, -9.3);
    dish.rotation.x = -0.7;
    dish.rotation.z = 0.2;
    this.root.add(dish);
    this.cyl(0.07, 0.09, 1.2, M.steelDark, -3.4, 4.15, -9.3, { collide: false });
    this.box(0.8, 0.24, 0.8, M.steelDark, -3.4, 3.54, -9.3, { collide: false });
    this.box(0.9, 0.05, 0.9, M.snow, -3.4, 3.68, -9.3, { cast: false });
  }

  buildSnowmobile() {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(10.2, 0.1, 19.8);
    g.rotation.y = -0.55;
    this.root.add(g);
    // A tarp-covered snowmobile silhouette.
    this.box(2.1, 0.52, 0.9, M.greenPaint, 0, 0.54, 0, { parent: g, collide: false });
    this.box(2.05, 0.34, 0.84, M.greenPaint, 0, 0.86, 0.02, { parent: g, collide: false });
    this.cyl(0.33, 0.33, 0.22, M.blackRubber, -0.74, 0.29, 0, { rz: Math.PI / 2, parent: g, collide: false });
    this.cyl(0.33, 0.33, 0.22, M.blackRubber, 0.74, 0.29, 0, { rz: Math.PI / 2, parent: g, collide: false });
    this.box(0.1, 0.32, 1.15, M.steelDark, -1.1, 0.15, 0, { parent: g, collide: false });
    this.box(1.7, 0.1, 1.15, M.snow, 0, 1.12, 0.02, { parent: g, cast: false });
    this.box(0.6, 0.12, 0.6, M.snow, 0.9, 0.34, 0.5, { parent: g, cast: false });
    this.addCollider(10.2, 19.8, 2.2, 1.5, "ground", "snowmobile");
  }

  /* ------------------------------------------------------------------ */
  /* Furniture helpers                                                   */
  /* ------------------------------------------------------------------ */

  addChair(x, z, ry = 0, kind = "wood", fabric = null, y0 = GROUND) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y0, z);
    g.rotation.y = ry;
    this.root.add(g);
    if (kind === "office") {
      this.cyl(0.06, 0.08, 0.34, M.steelDark, 0, 0.33, 0, { parent: g, collide: false, segments: 8 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        this.box(0.34, 0.045, 0.05, M.blackRubber, Math.cos(a) * 0.17, 0.13, Math.sin(a) * 0.17, {
          ry: -a,
          parent: g,
          collide: false,
          cast: false,
        });
        this.cyl(0.036, 0.036, 0.05, M.blackRubber, Math.cos(a) * 0.33, 0.065, Math.sin(a) * 0.33, {
          rz: Math.PI / 2,
          parent: g,
          collide: false,
          cast: false,
        });
      }
      this.box(0.5, 0.1, 0.5, fabric ?? M.fabricBrown, 0, 0.55, 0, { parent: g, collide: false });
      this.box(0.48, 0.62, 0.09, fabric ?? M.fabricBrown, 0, 0.92, -0.23, { rx: -0.1, parent: g, collide: false });
      this.box(0.58, 0.08, 0.34, M.blackRubber, 0, 0.66, 0.0, { parent: g, collide: false, cast: false });
      return g;
    }
    this.box(0.46, 0.055, 0.46, M.wood, 0, 0.46, 0, { parent: g, collide: false });
    this.box(0.46, 0.5, 0.05, M.wood, 0, 0.74, -0.21, { rx: -0.06, parent: g, collide: false });
    for (const lx of [-0.19, 0.19]) {
      for (const lz of [-0.19, 0.19]) {
        this.box(0.045, 0.46, 0.045, M.steelDark, lx, 0.23, lz, { parent: g, collide: false, cast: false });
      }
    }
    this.box(0.38, 0.035, 0.035, M.steelDark, 0, 0.24, 0, { parent: g, collide: false, cast: false });
    return g;
  }

  addDesk(x, z, width, depth, ry = 0, collide = true, height = 0.76, y0 = GROUND, level = "ground") {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y0, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(width, 0.075, depth, M.wood, 0, height, 0, { parent: g, collide: false });
    for (const side of [-1, 1]) {
      this.box(0.06, height - 0.05, depth * 0.8, M.steelDark, side * (width / 2 - 0.1), (height - 0.05) / 2, 0, {
        parent: g,
        collide: false,
        cast: false,
      });
    }
    this.box(width * 0.42, height * 0.5, depth * 0.7, M.woodDark, -width * 0.16, height * 0.36, -0.04, {
      parent: g,
      collide: false,
    });
    if (collide) this.addCollider(x, z, width + 0.1, depth + 0.1, level, "desk");
    return g;
  }

  addMug(x, y, z, material = null) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = Math.random() * Math.PI * 2;
    this.root.add(g);
    this.cyl(0.045, 0.038, 0.095, material ?? M.ceramic, 0, 0.047, 0, { parent: g, collide: false, segments: 12 });
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.035, 0.009, 5, 10, Math.PI * 1.55),
      material ?? M.ceramic,
    );
    handle.position.set(0.052, 0.05, 0);
    handle.rotation.y = Math.PI / 2;
    handle.castShadow = false;
    g.add(handle);
    return g;
  }

  addBottle(x, y, z, ry = 0) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.cyl(0.032, 0.035, 0.18, M.greenPaint, 0, 0.09, 0, { parent: g, collide: false, segments: 8 });
    this.cyl(0.012, 0.018, 0.07, M.greenPaint, 0, 0.21, 0, { parent: g, collide: false, segments: 8 });
    this.cyl(0.014, 0.014, 0.025, M.brass, 0, 0.25, 0, { parent: g, collide: false, segments: 8 });
    return g;
  }

  addPapers(x, y, z, count = 5, ry = 0) {
    const M = this.M;
    for (let i = 0; i < count; i++) {
      this.box(0.21, 0.004, 0.29, i % 3 === 0 ? M.paperDark : M.paper, x + (i % 2) * 0.008, y + i * 0.004, z + (i % 3) * 0.006, {
        ry: ry + (i - count / 2) * 0.035,
        collide: false,
        cast: false,
      });
    }
  }

  addCRT(x, y, z, ry = 0) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(0.48, 0.4, 0.43, M.steelDark, 0, 0.21, 0, { parent: g, collide: false });
    this.box(0.42, 0.31, 0.04, M.screenDark, 0, 0.23, 0.22, { parent: g, collide: false, cast: false });
    const screenTex = makeSignTexture("NO SIGNAL", "CH 03", {
      width: 512,
      height: 384,
      bg: "#08110c",
      fg: "#79a781",
      accent: "#4d6d50",
      titleSize: 52,
      subtitleSize: 20,
      border: false,
      aged: false,
    });
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.25),
      new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }),
    );
    screen.position.set(0, 0.24, 0.245);
    g.add(screen);
    this.box(0.42, 0.045, 0.15, M.plasticBlack, 0, 0.035, 0.22, { parent: g, collide: false, cast: false });
    for (let i = 0; i < 9; i++) {
      this.box(0.035, 0.008, 0.03, M.paperDark, -0.15 + (i % 5) * 0.045, 0.055, 0.19 + Math.floor(i / 5) * 0.04, {
        parent: g,
        collide: false,
        cast: false,
      });
    }
    return g;
  }

  addTelephone(x, y, z, ry = 0) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(0.22, 0.075, 0.18, M.blackRubber, 0, 0.04, 0, { parent: g, collide: false });
    this.box(0.2, 0.055, 0.055, M.plasticBlack, 0, 0.11, 0.035, { parent: g, collide: false, cast: false });
    this.cyl(0.045, 0.045, 0.05, M.steelDark, -0.1, 0.055, 0.05, { rx: Math.PI / 2, parent: g, collide: false, segments: 10 });
    this.cable([V(x - 0.1, y + 0.05, z + 0.08), V(x - 0.22, y + 0.02, z + 0.12), V(x - 0.32, y + 0.02, z + 0.04)], 0.008, M.blackRubber);
    return g;
  }

  addCagedLamp(x, y, z, intensity = 2.3, distance = 5, color = 0xffbb78) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    this.root.add(g);
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0x3a2b18, emissive: color, emissiveIntensity: 2.3, roughness: 0.3 });
    this.cyl(0.016, 0.016, 0.46, M.steelDark, 0, 0.23, 0, { parent: g, collide: false, cast: false });
    this.cyl(0.1, 0.12, 0.07, M.steelDark, 0, 0.0, 0, { parent: g, collide: false, cast: false });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), bulbMat);
    bulb.position.y = -0.06;
    g.add(bulb);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.007, 4, 12), M.steelDark);
      ring.position.y = -0.06;
      ring.rotation.x = Math.PI / 2;
      ring.rotation.z = a;
      g.add(ring);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.cyl(0.006, 0.006, 0.24, M.steelDark, Math.cos(a) * 0.13, -0.06, Math.sin(a) * 0.13, {
        parent: g,
        collide: false,
        cast: false,
      });
    }
    const light = new THREE.PointLight(color, intensity, distance, 2);
    light.position.y = -0.08;
    g.add(light);
    return { group: g, light, bulbMat };
  }

  addLockerBank(x, z, count = 3, ry = 0) {
    const M = this.M;
    const width = count * 0.44;
    const g = new THREE.Group();
    g.position.set(x, GROUND, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(width, 1.92, 0.5, M.paintedMetalDark, 0, 0.96, 0, { parent: g, collide: false });
    for (let i = 0; i < count; i++) {
      const cx = -width / 2 + 0.22 + i * 0.44;
      const door = this.box(0.4, 1.82, 0.03, M.paintedMetal, cx, 0.96, 0.265, {
        parent: g,
        collide: false,
        name: "locker-door",
      });
      if (i === count - 1) {
        door.rotation.y = 0.38;
        door.position.z += 0.1;
        door.position.x -= 0.13;
      }
      for (let v = 0; v < 4; v++) {
        this.box(0.26, 0.012, 0.01, M.blackRubber, cx, 1.55 + v * 0.07, 0.287, {
          parent: g,
          collide: false,
          cast: false,
        });
      }
      this.box(0.03, 0.16, 0.03, M.steel, cx + 0.15, 0.95, 0.3, { parent: g, collide: false, cast: false });
    }
    this.addCollider(x, z, width, 0.65, "ground", "lockers");
    return g;
  }

  addCabinet(x, z, width = 1.0, depth = 0.45, height = 1.8, ry = 0) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, GROUND, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(width, height, depth, M.woodDark, 0, height / 2, 0, { parent: g, collide: false });
    this.box(width * 0.46, height * 0.86, 0.025, M.wood, -width * 0.24, height * 0.5, depth / 2 + 0.015, { parent: g, collide: false });
    this.box(width * 0.46, height * 0.86, 0.025, M.wood, width * 0.24, height * 0.5, depth / 2 + 0.015, { parent: g, collide: false });
    this.cyl(0.014, 0.014, 0.1, M.brass, -0.04, height * 0.52, depth / 2 + 0.045, { rx: Math.PI / 2, parent: g, collide: false, cast: false });
    this.cyl(0.014, 0.014, 0.1, M.brass, 0.04, height * 0.52, depth / 2 + 0.045, { rx: Math.PI / 2, parent: g, collide: false, cast: false });
    this.addCollider(x, z, width + 0.08, depth + 0.1, "ground", "cabinet");
    return g;
  }

  addSofa(x, z, ry = 0) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, GROUND, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(2.0, 0.38, 0.85, M.fabricGreen, 0, 0.25, 0, { parent: g, collide: false });
    this.box(1.85, 0.2, 0.66, M.fabricGreen, 0, 0.52, 0.02, { parent: g, collide: false });
    this.box(2.0, 0.7, 0.18, M.fabricGreen, 0, 0.6, -0.37, { parent: g, collide: false });
    this.box(0.18, 0.56, 0.82, M.fabricGreen, -0.92, 0.51, 0, { parent: g, collide: false });
    this.box(0.18, 0.56, 0.82, M.fabricGreen, 0.92, 0.51, 0, { parent: g, collide: false });
    this.box(0.82, 0.12, 0.62, M.fabricDark, -0.46, 0.66, 0.02, { parent: g, collide: false, cast: false });
    this.box(0.82, 0.12, 0.62, M.fabricDark, 0.46, 0.66, 0.02, { parent: g, collide: false, cast: false });
    for (const sx of [-0.8, 0.8]) {
      for (const sz of [-0.30, 0.30]) {
        this.box(0.06, 0.14, 0.06, M.woodDark, sx, 0.07, sz, { parent: g, collide: false, cast: false });
      }
    }
    this.addCollider(x, z, 2.2, 1.0, "ground", "sofa");
    return g;
  }

  addReelToReel(x, y, z, ry = 0) {
    const M = this.M;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.box(0.66, 0.36, 0.34, M.steelDark, 0, 0.18, 0, { parent: g, collide: false });
    this.box(0.58, 0.32, 0.02, M.paintMetal ?? M.paintedMetalWarm, 0, 0.2, 0.18, { parent: g, collide: false, cast: false });
    const reels = [];
    for (const rx of [-0.17, 0.17]) {
      this.cyl(0.16, 0.16, 0.045, M.plasticBlack, rx, 0.29, 0.17, { rx: Math.PI / 2, parent: g, collide: false, segments: 24 });
      this.cyl(0.055, 0.055, 0.05, M.brass, rx, 0.29, 0.2, { rx: Math.PI / 2, parent: g, collide: false, segments: 12 });
      const spokes = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        this.box(0.02, 0.29, 0.01, M.brass, 0, 0, 0.205, {
          rz: (i / 3) * Math.PI,
          parent: g,
          collide: false,
          cast: false,
        }).position.x += rx;
      }
    }
    this.box(0.1, 0.035, 0.05, M.ledAmber, 0.22, 0.08, 0.19, { parent: g, collide: false, cast: false });
    for (let i = 0; i < 3; i++) {
      this.cyl(0.025, 0.025, 0.025, M.steel, -0.23 + i * 0.08, 0.06, 0.2, { rx: Math.PI / 2, parent: g, collide: false, segments: 10 });
    }
    return { group: g, reels };
  }

  /* ------------------------------------------------------------------ */
  /* Room dressing                                                       */
  /* ------------------------------------------------------------------ */

  buildFurniture() {
    this.buildLobby();
    this.buildBreakRoom();
    this.buildGeneratorRoom();
    this.buildControlRoom();
  }

  buildLobby() {
    const M = this.M;
    // Reception counter.
    const counter = new THREE.Group();
    counter.position.set(-5.1, GROUND, 10.8);
    this.root.add(counter);
    this.box(1.28, 0.92, 2.65, M.woodDark, 0, 0.46, 0, { parent: counter, collide: false });
    this.box(1.55, 0.07, 2.88, M.wood, 0, 0.985, 0, { parent: counter, collide: false });
    this.box(0.05, 0.78, 2.5, M.greenPaint, 0.65, 0.45, 0, { parent: counter, collide: false });
    for (let i = 0; i < 5; i++) {
      this.box(0.055, 0.7, 0.025, M.woodDark, 0.665, 0.43, -1.05 + i * 0.52, { parent: counter, collide: false, cast: false });
    }
    this.addCollider(-5.1, 10.8, 1.75, 3.0, "ground", "reception-counter");

    this.addCRT(-5.35, 1.02, 9.95, 0.35);
    this.addTelephone(-4.95, 1.02, 11.1, 0.9);
    this.addPapers(-5.0, 1.03, 11.9, 6, 0.4);
    this.addMug(-4.55, 1.02, 10.2, M.ceramic);
    this.addBottle(-5.6, 1.02, 11.75, 0.3);
    this.cyl(0.06, 0.075, 0.015, M.brass, -4.55, 1.04, 11.4, { collide: false, cast: false, segments: 20 });
    this.box(0.3, 0.03, 0.22, M.paper, -4.45, 1.07, 10.75, { ry: 0.2, collide: false, cast: false });

    // Pigeonhole key cabinet and shelf behind the desk.
    this.box(0.28, 1.5, 3.0, M.woodDark, -6.77, 1.75, 10.9, { collide: false });
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 6; col++) {
        this.box(0.03, 0.26, 0.4, M.wood, -6.61, 1.1 + row * 0.33, 9.65 + col * 0.48, { collide: false, cast: false });
      }
    }
    for (let i = 0; i < 4; i++) {
      this.cyl(0.01, 0.01, 0.07, M.brass, -6.57, 1.18 + (i % 2) * 0.33, 9.85 + i * 0.55, { rx: Math.PI / 2, collide: false, cast: false });
    }
    this.box(0.8, 0.05, 2.8, M.wood, -6.25, 1.0, 10.9, { collide: false });

    // Waiting bench.
    const bench = new THREE.Group();
    bench.position.set(6.3, GROUND, 11.3);
    this.root.add(bench);
    for (let i = 0; i < 3; i++) {
      this.box(0.07, 0.06, 2.0, M.wood, 0.0, 0.46 + i * 0.02, 0, { parent: bench, collide: false });
    }
    this.box(0.07, 0.6, 2.0, M.woodDark, 0.28, 0.72, 0, { parent: bench, rx: -0.08, collide: false });
    for (const z of [-0.86, 0.86]) {
      this.box(0.55, 0.45, 0.06, M.paintedMetalDark, 0, 0.23, z, { parent: bench, collide: false });
      this.cyl(0.026, 0.026, 0.44, M.steelDark, 0.26, 0.22, z, { parent: bench, collide: false });
    }
    this.addCollider(6.3, 11.3, 0.8, 2.15, "ground", "bench");

    // Coat rack and abandoned boots.
    this.cyl(0.03, 0.035, 1.85, M.woodDark, -2.55, 0.93, 13.05, { collide: false });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      this.cyl(0.015, 0.015, 0.24, M.brass, -2.55 + Math.cos(a) * 0.1, 1.7, 13.05 + Math.sin(a) * 0.1, {
        rz: Math.cos(a) * 0.7,
        rx: Math.sin(a) * 0.7,
        collide: false,
      });
    }
    this.box(0.52, 0.86, 0.18, M.fabricDark, -2.55, 1.16, 13.08, { rz: 0.02, collide: false });
    this.box(0.22, 0.18, 0.38, M.blackRubber, -2.2, 0.1, 13.36, { collide: false });
    this.box(0.22, 0.18, 0.38, M.blackRubber, -1.9, 0.1, 13.3, { ry: 0.25, collide: false });

    // A dead plant by the inner door.
    this.cyl(0.2, 0.26, 0.48, M.ceramic, 6.1, 0.24, 8.8, { collide: false, segments: 16 });
    this.cyl(0.25, 0.25, 0.03, M.dirt ?? M.cork, 6.1, 0.47, 8.8, { collide: false, segments: 16 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      this.cyl(0.01, 0.017, 0.8 + (i % 3) * 0.2, M.woodDark, 6.1 + Math.cos(a) * 0.09, 0.86, 8.8 + Math.sin(a) * 0.09, {
        rz: Math.cos(a) * 0.22,
        rx: Math.sin(a) * 0.22,
        collide: false,
        cast: false,
      });
    }

    // Handwritten shift note on the counter.
    const noteTex = makeSignTexture("WE HEARD IT AGAIN", "03:17 — DO NOT ANSWER", {
      width: 700,
      height: 380,
      bg: "#c0b799",
      fg: "#2a2a23",
      accent: "#853a2d",
      titleSize: 56,
      subtitleSize: 27,
      border: false,
      align: "center",
    });
    this.addSign(noteTex, 0.34, 0.19, -4.57, 1.13, 11.8, 0.2, { selfLit: true, emissiveIntensity: 0.08 });

    // Wall map beside the front door.
    const routeTex = makeSignTexture("KR-74", "SITE PLAN / LEVEL 0", {
      width: 700,
      height: 520,
      bg: "#8d856e",
      fg: "#24251f",
      accent: "#7e2f26",
      titleSize: 82,
      subtitleSize: 22,
      border: true,
    });
    this.addSign(routeTex, 0.9, 0.67, -1.8, 1.72, 13.9, Math.PI, { selfLit: true, emissiveIntensity: 0.045 });

    // Emergency strip light and wall vents.
    this.box(0.5, 0.1, 0.05, M.ledRed, -6.9, 2.8, 13.3, { collide: false, cast: false });
    for (let i = 0; i < 3; i++) {
      this.box(0.8, 0.3, 0.06, M.steelDark, 6.92, 1.0 + i * 0.6, 9.2, { collide: false, cast: false });
    }
    this.addDecal(M.waterStain, 1.7, 1.2, 5.7, 2.7, 8.08, Math.PI, 0, 0.3);
    this.addDecal(M.waterStain, 1.3, 0.9, -6.93, 2.7, 12.1, Math.PI / 2, 0, 0.24);
  }

  buildBreakRoom() {
    const M = this.M;
    // Rug.
    this.plane(3.2, 2.2, M.fabricBrown, -4.2, GROUND + 0.008, 4.35, { rx: -Math.PI / 2, receive: true, unit: 4 });
    // Table and chairs.
    this.addDesk(-4.35, 4.35, 1.75, 0.9, 0, true, 0.75);
    this.addChair(-4.55, 3.25, 0, "wood");
    this.addChair(-4.0, 5.4, Math.PI, "wood");
    this.addChair(-5.55, 4.35, Math.PI / 2, "wood");
    this.addChair(-3.15, 4.35, -Math.PI / 2, "wood");
    this.addMug(-4.8, 0.86, 4.25);
    this.addMug(-4.0, 0.86, 4.6);
    this.cyl(0.06, 0.07, 0.26, M.steel, -4.22, 0.9, 4.1, { collide: false, segments: 14 });
    this.cyl(0.035, 0.045, 0.05, M.blackRubber, -4.22, 1.05, 4.1, { collide: false, segments: 12 });
    this.addPapers(-4.3, 0.855, 4.5, 4, 0.5);
    this.addBottle(-3.8, 0.855, 4.0, 0.8);
    // Cards.
    const cardRng = mulberry32(44);
    for (let i = 0; i < 11; i++) {
      const a = cardRng() * Math.PI;
      this.box(0.055, 0.002, 0.08, M.paper, -4.55 + cardRng() * 0.65, 0.86, 4.3 + cardRng() * 0.35, {
        ry: a,
        collide: false,
        cast: false,
      });
    }
    // Ashtray.
    this.cyl(0.09, 0.075, 0.035, M.ceramic, -3.75, 0.88, 4.5, { collide: false, segments: 20 });

    // Kitchen counter along the north wall.
    this.box(3.3, 0.88, 0.62, M.paleGreen, -4.95, 0.5, 1.36, { collide: true, name: "kitchen-counter" });
    this.box(3.4, 0.06, 0.7, M.wood, -4.95, 0.97, 1.36, { collide: false });
    this.box(0.54, 0.05, 0.4, M.steelDark, -4.4, 1.015, 1.35, { collide: false });
    this.box(0.48, 0.02, 0.34, M.blackRubber, -4.4, 1.0, 1.35, { collide: false, cast: false });
    this.cyl(0.016, 0.02, 0.36, M.steel, -4.4, 1.2, 1.46, { collide: false, cast: false });
    this.cyl(0.015, 0.015, 0.24, M.steel, -4.4, 1.36, 1.35, { rx: Math.PI / 2, collide: false, cast: false });
    for (let i = 0; i < 4; i++) {
      this.box(0.6, 0.6, 0.02, M.paleGreen, -6.1 + i * 0.68, 1.82, 1.08, { collide: false, cast: false });
      this.cyl(0.012, 0.012, 0.05, M.brass, -6.1 + i * 0.68, 1.57, 1.1, { rz: Math.PI / 2, collide: false, cast: false });
    }
    // Kettle and cups.
    this.cyl(0.11, 0.14, 0.2, M.steel, -5.55, 1.1, 1.36, { collide: false, segments: 16 });
    this.cyl(0.025, 0.025, 0.25, M.blackRubber, -5.55, 1.2, 1.24, { collide: false, cast: false });
    this.addMug(-5.7, 1.0, 1.32);
    this.addMug(-5.1, 1.0, 1.32);
    // Fridge.
    this.box(0.72, 1.75, 0.65, M.ceramic, -6.5, 0.93, 2.4, { collide: true, name: "fridge" });
    this.box(0.68, 0.8, 0.02, M.paleGreen, -6.5, 1.46, 2.74, { collide: false, cast: false });
    this.box(0.68, 0.84, 0.02, M.paleGreen, -6.5, 0.6, 2.74, { collide: false, cast: false });
    this.cyl(0.014, 0.014, 0.3, M.steel, -6.2, 1.3, 2.77, { collide: false, cast: false });
    this.addSign(makeLabelTexture("DO NOT OPEN", { width: 384, height: 200, bg: "#c3b895", fg: "#432d26", size: 40 }), 0.24, 0.12, -6.46, 1.55, 2.78, 0, { selfLit: true, emissiveIntensity: 0.05 });
    // Sofa along the west wall.
    this.addSofa(-6.1, 4.6, Math.PI / 2);
    // Lockers.
    this.addLockerBank(-4.4, 7.66, 3, Math.PI);
    // Side table with a boombox.
    this.box(0.6, 0.5, 0.45, M.woodDark, -2.15, 0.28, 6.8, { collide: true });
    this.box(0.36, 0.2, 0.18, M.plasticBlack, -2.15, 0.62, 6.8, { collide: false });
    this.box(0.12, 0.1, 0.01, M.screenDark, -2.25, 0.64, 6.7, { collide: false, cast: false });
    this.cyl(0.03, 0.03, 0.02, M.ledAmber, -2.03, 0.65, 6.71, { rx: Math.PI / 2, collide: false, cast: false });
    // A wall of warning.
    this.addSign(makeWarningPoster(), 0.75, 1.05, -5.3, 2.03, 1.1, 0, { selfLit: true, emissiveIntensity: 0.04 });
    // Wall memo.
    this.addSign(makeSignTexture("NIGHT LOG", "DO NOT ANSWER THE PAGE", {
      width: 700,
      height: 480,
      bg: "#b4aa8d",
      fg: "#292922",
      accent: "#843a2c",
      titleSize: 62,
      subtitleSize: 25,
    }), 0.5, 0.34, -1.62, 2.2, 6.1, -Math.PI / 2, { selfLit: true, emissiveIntensity: 0.06 });
    // Shadows and grime.
    this.addDecal(M.dirtDecal, 1.4, 1.0, -2.9, 0.02, 4.9, -Math.PI / 2, 0, 0.35);
    this.addDecal(M.waterStain, 1.5, 0.9, -3.2, 2.9, 1.08, 0, 0, 0.25);
    // Paper on the floor.
    this.addPapers(-3.3, GROUND + 0.01, 6.4, 3, 1.2);
  }

  buildGeneratorRoom() {
    const M = this.M;
    // Diesel generator on its plinth.
    const gen = new THREE.Group();
    gen.position.set(4.25, GROUND, 2.32);
    this.root.add(gen);
    this.box(3.05, 0.16, 1.45, M.concreteDark, 0, 0.08, 0, { parent: gen, collide: false });
    this.box(2.75, 1.06, 1.08, M.paintedMetalDark, 0, 0.68, 0, { parent: gen, collide: false });
    this.box(2.85, 0.14, 1.18, M.rustDark, 0, 1.26, 0, { parent: gen, collide: false });
    this.box(2.3, 0.65, 1.16, M.rust, -0.05, 0.58, 0.0, { parent: gen, collide: false });
    // Radiator grille at the front.
    for (let i = 0; i < 12; i++) {
      this.box(2.2, 0.02, 0.025, M.blackRubber, 0, 0.36 + i * 0.045, 0.57, {
        parent: gen,
        collide: false,
        cast: false,
      });
    }
    this.box(0.65, 0.5, 0.08, M.steelDark, 0.95, 0.7, 0.57, { parent: gen, collide: false });
    this.box(0.55, 0.4, 0.02, M.screenDark, 0.95, 0.7, 0.615, { parent: gen, collide: false, cast: false });
    for (let i = 0; i < 3; i++) {
      this.cyl(0.07, 0.07, 0.025, M.ceramic, 0.82 + i * 0.13, 0.76, 0.63, { rx: Math.PI / 2, parent: gen, collide: false, segments: 16 });
      this.cyl(0.005, 0.005, 0.06, M.ledRed, 0.82 + i * 0.13, 0.63, 0.63, { parent: gen, collide: false, cast: false });
    }
    // Cylinder head, injector lines and a big flywheel.
    this.cyl(0.28, 0.28, 2.2, M.steelDark, 0, 1.43, 0, { rz: Math.PI / 2, parent: gen, collide: false, segments: 16 });
    for (let i = 0; i < 6; i++) {
      this.cyl(0.08, 0.08, 0.26, M.steel, -0.9 + i * 0.36, 1.24, 0.44, { parent: gen, collide: false, segments: 10 });
    }
    const wheel = new THREE.Group();
    wheel.position.set(-1.5, 0.65, 0);
    gen.add(wheel);
    this.cyl(0.43, 0.43, 0.17, M.rustDark, 0, 0, 0, { rz: Math.PI / 2, parent: wheel, collide: false, segments: 26 });
    this.cyl(0.1, 0.1, 0.22, M.brass, 0, 0, 0, { rz: Math.PI / 2, parent: wheel, collide: false, segments: 14 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.box(0.06, 0.78, 0.06, M.steel, 0, 0, 0, {
        rz: Math.PI / 2 + a,
        parent: wheel,
        collide: false,
        cast: false,
      });
    }
    this.flywheel = wheel;
    // Exhaust to the ceiling.
    this.cyl(0.11, 0.11, 1.9, M.rust, 1.1, 2.15, -0.2, { parent: gen, collide: false, segments: 12, cast: false });
    this.cyl(0.17, 0.11, 0.18, M.steelDark, 1.1, 3.06, -0.2, { parent: gen, collide: false, segments: 12, cast: false });
    this.addCollider(4.25, 2.32, 3.2, 1.6, "ground", "generator");

    // Control placards.
    this.addSign(makePlaqueTexture("KOHLER 30kW", "DIESEL GENERATOR / UNIT 02"), 0.9, 0.28, 4.9, 1.12, 2.9, 0.05, { selfLit: true, emissiveIntensity: 0.06 });

    // Breaker panel on the east wall.
    const panel = new THREE.Group();
    panel.position.set(6.83, GROUND, 2.4);
    this.root.add(panel);
    this.box(0.1, 1.25, 0.92, M.steelDark, 0, 1.15, 0, { parent: panel, collide: false });
    this.box(0.055, 1.15, 0.82, M.paintedMetalWarm, -0.075, 1.15, 0, { parent: panel, collide: false, cast: false });
    this.addSign(makeSignTexture("MAIN BREAKER", "415V — DANGER", {
      width: 700,
      height: 280,
      bg: "#8c7d59",
      fg: "#27271f",
      accent: "#842e24",
      titleSize: 65,
      subtitleSize: 24,
      border: false,
    }), 0.67, 0.27, -0.106, 1.53, 0, -Math.PI / 2, { selfLit: true, emissiveIntensity: 0.1 });
    this.box(0.06, 0.47, 0.15, M.steelDark, -0.14, 1.0, 0, { parent: panel, collide: false });
    this.box(0.045, 0.34, 0.18, M.rust, -0.19, 1.0, 0, { parent: panel, collide: false });
    const lever = new THREE.Group();
    lever.position.set(-0.22, 0.87, 0);
    panel.add(lever);
    this.box(0.08, 0.06, 0.19, M.redPaint, 0, 0, 0, { parent: lever, collide: false });
    this.cyl(0.032, 0.032, 0.22, M.steel, 0, 0.0, 0, { rx: Math.PI / 2, parent: lever, collide: false });
    this.breakerLever = lever;
    for (let i = 0; i < 3; i++) {
      this.cyl(0.035, 0.035, 0.025, i === 0 ? M.ledGreen : M.ledRed, -0.12, 0.83 + i * 0.09, 0.33, {
        rx: Math.PI / 2,
        parent: panel,
        collide: false,
        segments: 12,
        cast: false,
      });
    }
    this.box(0.2, 0.5, 0.28, M.steelDark, -0.03, 2.2, 0.0, { parent: panel, collide: false });
    this.cylinderBreakerCable = this.cable(
      [V(6.70, 2.65, 2.4), V(6.5, 3.05, 2.4), V(5.0, 3.08, 2.2), V(4.8, 3.08, 1.0)],
      0.035,
      M.blackRubber,
      { cast: false },
    );

    // Workbench and pegboard along the south wall.
    const bench = new THREE.Group();
    bench.position.set(4.2, GROUND, 7.55);
    this.root.add(bench);
    this.box(2.6, 0.08, 0.7, M.wood, 0, 0.86, 0, { parent: bench, collide: false });
    for (const x of [-1.15, 1.15]) {
      this.box(0.08, 0.86, 0.6, M.steelDark, x, 0.43, 0, { parent: bench, collide: false });
    }
    this.box(2.4, 0.9, 0.03, M.cork, 0, 1.75, -0.3, { parent: bench, collide: false, cast: false });
    this.box(0.34, 0.26, 0.2, M.steelDark, -0.55, 1.02, 0, { parent: bench, collide: false });
    this.box(0.17, 0.17, 0.45, M.redPaint, 0.38, 0.94, 0.06, { parent: bench, collide: false });
    this.box(0.5, 0.06, 0.09, M.steel, 0.95, 0.92, 0.12, { parent: bench, collide: false });
    for (let i = 0; i < 6; i++) {
      this.box(0.03, 0.14 + (i % 3) * 0.06, 0.03, M.steel, -1.05 + i * 0.15, 1.5, -0.28, {
        parent: bench,
        collide: false,
        cast: false,
      });
    }
    this.addCollider(4.2, 7.55, 2.8, 0.9, "ground", "workbench");
    // Tool chest.
    this.box(0.9, 1.0, 0.55, M.redPaint, 2.35, 0.56, 7.55, { collide: true });
    for (let i = 0; i < 4; i++) {
      this.box(0.82, 0.02, 0.02, M.steelDark, 2.35, 0.35 + i * 0.2, 7.83, { collide: false, cast: false });
    }

    // Barrels, cans and cables.
    for (const [x, z] of [[2.2, 2.0], [2.85, 2.2]]) {
      this.cyl(0.28, 0.28, 0.9, M.rustDark, x, 0.45, z, { collide: true, segments: 20 });
      this.cyl(0.3, 0.3, 0.05, M.steelDark, x, 0.9, z, { collide: false, segments: 20 });
      this.cyl(0.3, 0.3, 0.05, M.steelDark, x, 0.28, z, { collide: false, segments: 20 });
    }
    this.box(0.3, 0.45, 0.2, M.yellowPaint, 6.7, 0.23, 1.35, { ry: 0.2, collide: false });
    this.box(0.3, 0.45, 0.2, M.yellowPaint, 6.35, 0.23, 1.55, { ry: -0.2, collide: false });
    this.cable([V(3.0, 0.05, 2.4), V(3.4, 0.04, 3.7), V(3.1, 0.04, 4.8), V(3.5, 0.05, 6.9)], 0.025, M.blackRubber);
    this.cable([V(6.6, 2.7, 2.4), V(6.3, 2.5, 4.0), V(6.8, 1.8, 5.2), V(6.7, 0.5, 5.6)], 0.018, M.blackRubber);

    // Floor hatch and ladder.
    this.buildHatch();

    // Work lamp and cable tree.
    this.cagedWorkLamp = this.addCagedLamp(4.6, 2.4, 5.2, 2.5, 5.5, 0xffbf7e);
    this.addSign(makeSignTexture("TRANSMITTER ACCESS", "DO NOT DESCEND ALONE", {
      width: 780,
      height: 320,
      bg: "#9b8e6c",
      fg: "#27271f",
      accent: "#8a3327",
      titleSize: 64,
      subtitleSize: 23,
      border: true,
    }), 0.8, 0.33, 5.58, 2.5, 4.92, 0, { selfLit: true, emissiveIntensity: 0.06 });

    // Oil and water on the floor.
    this.addPuddle(3.1, 5.7, 1.5, 1.0, 0.4, GROUND + 0.002);
    this.addDecal(M.dirtDecal, 2.3, 1.3, 4.7, GROUND + 0.006, 6.0, -Math.PI / 2, 0, 0.5);
    this.addDecal(M.waterStain, 1.4, 1.0, 6.9, 2.75, 5.5, -Math.PI / 2, 0, 0.3);
    // Warning stripes by the hatch.
    for (let i = 0; i < 4; i++) {
      this.box(0.06, 0.012, 1.0, M.yellowPaint, 5.82 + i * 0.1, GROUND + 0.012, 5.5, { collide: false, cast: false });
    }
    this.addSign(makePlaqueTexture("KEEP CLEAR", "HIGH VOLTAGE BELOW"), 0.5, 0.17, 5.6, 1.5, 6.0, 0);
  }

  buildHatch() {
    const M = this.M;
    const centerX = 6.45;
    const centerZ = 5.5;
    // A black void, a shallow steel shaft edge, and the ladder.
    this.box(0.74, 0.02, 1.24, M.blackRubber, centerX, GROUND + 0.012, centerZ, { collide: false, cast: false });
    this.addCollider(centerX, centerZ, 0.78, 1.28, "ground", "hatch-collider");
    for (const [x, z, w, d] of [
      [centerX, centerZ - 0.64, 0.9, 0.06],
      [centerX, centerZ + 0.64, 0.9, 0.06],
      [centerX - 0.39, centerZ, 0.06, 1.28],
    ]) {
      this.box(w, 0.09, d, M.yellowPaint, x, GROUND + 0.045, z, { collide: false });
    }
    // Hatch cover, open and resting against the east wall.
    const cover = new THREE.Group();
    cover.position.set(6.58, GROUND + 0.06, 6.35);
    cover.rotation.z = Math.PI / 2;
    cover.rotation.x = 0.2;
    this.root.add(cover);
    this.box(1.1, 0.06, 0.76, M.steelDark, 0, 0, 0, { parent: cover, collide: false });
    this.box(1.0, 0.012, 0.68, M.yellowPaint, 0, -0.04, 0, { parent: cover, collide: false, cast: false });
    this.box(0.26, 0.04, 0.06, M.steel, 0.34, -0.05, 0.25, { parent: cover, collide: false, cast: false });
    // Ladder rails and rungs against the east wall.
    for (const z of [4.98, 6.02]) {
      this.cyl(0.026, 0.026, 4.25, M.rust, 6.87, -2.04, z, { collide: false, segments: 8, cast: false });
    }
    for (let i = 0; i < 14; i++) {
      const y = GROUND - 0.2 - i * 0.3;
      this.cyl(0.018, 0.018, 1.06, M.rustDark, 6.87, y, centerZ, { rx: Math.PI / 2, collide: false, segments: 6, cast: false });
    }
    this.ladderUnlocked = false;
  }

  buildControlRoom() {
    const M = this.M;
    // Main console along the north window.
    const consoleGroup = new THREE.Group();
    consoleGroup.position.set(0, GROUND, -12.38);
    this.root.add(consoleGroup);
    this.box(6.35, 0.78, 0.86, M.woodDark, 0, 0.42, 0, { parent: consoleGroup, collide: false });
    this.box(6.5, 0.07, 1.05, M.wood, 0, 0.865, 0.05, { parent: consoleGroup, collide: false });
    this.box(6.1, 0.08, 0.8, M.wood, 0, 0.98, -0.14, { rx: -0.22, parent: consoleGroup, collide: false });
    this.addCollider(0, -12.4, 6.55, 1.2, "ground", "radio-console");

    // Rack units and receiver faces.
    for (const x of [-2.35, -1.0, 0.65, 2.25]) {
      this.box(0.92, 0.44, 0.4, M.steelDark, x, 1.12, 0.04, { parent: consoleGroup, collide: false });
      this.box(0.78, 0.31, 0.02, M.screenDark, x, 1.12, 0.25, { parent: consoleGroup, collide: false, cast: false });
      for (let i = 0; i < 3; i++) {
        this.cyl(0.021, 0.021, 0.02, M.brass, x - 0.24 + i * 0.075, 0.99, 0.27, { rx: Math.PI / 2, parent: consoleGroup, collide: false, segments: 10 });
      }
      this.cyl(0.01, 0.01, 0.02, M.ledGreen, x - 0.3, 1.23, 0.27, { rx: Math.PI / 2, parent: consoleGroup, collide: false, segments: 8, cast: false });
      this.cyl(0.01, 0.01, 0.02, M.ledAmber, x - 0.23, 1.23, 0.27, { rx: Math.PI / 2, parent: consoleGroup, collide: false, segments: 8, cast: false });
    }

    // Frequency display, split into a physical bezel and a glowing face.
    this.box(1.65, 0.46, 0.12, M.steelDark, 0, 1.24, 0.42, { parent: consoleGroup, collide: false });
    const dialTex = makeRadioDialTexture();
    const dialMat = new THREE.MeshStandardMaterial({
      map: dialTex,
      roughness: 0.32,
      metalness: 0.1,
      emissiveMap: dialTex,
      emissive: 0xffffff,
      emissiveIntensity: 0,
    });
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.39), dialMat);
    dial.position.set(0, 1.24, 0.486);
    consoleGroup.add(dial);
    this.radioDialMaterial = dialMat;
    this.radioDial = dial;

    // Oscilloscope screen.
    const scope = makeScopeTexture();
    this.scope = scope;
    const scopeMat = new THREE.MeshBasicMaterial({ map: scope.texture, toneMapped: false, color: 0x0b1510 });
    const scopeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.24), scopeMat);
    scopeMesh.position.set(-1.15, 0.94, 0.52);
    scopeMesh.rotation.x = -0.22;
    consoleGroup.add(scopeMesh);
    this.radioScopeMaterial = scopeMat;
    this.radioScopeMesh = scopeMesh;
    this.box(0.86, 0.34, 0.1, M.steelDark, -1.15, 0.94, 0.41, { parent: consoleGroup, collide: false, rx: -0.05 });

    // A pair of VU meters and the microphone.
    const gaugeTex = makeGaugeTexture();
    const gaugeMat = new THREE.MeshStandardMaterial({
      map: gaugeTex,
      roughness: 0.62,
      metalness: 0.08,
      emissiveMap: gaugeTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.06,
    });
    for (const [x, needleAngle] of [[0.95, -0.55], [1.35, 0.35]]) {
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.015, 6, 20), M.steel);
      bezel.position.set(x, 1.02, 0.538);
      consoleGroup.add(bezel);
      this.cyl(0.095, 0.095, 0.018, M.steelDark, x, 1.02, 0.524, { rx: Math.PI / 2, parent: consoleGroup, collide: false, segments: 24 });
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.094, 24), gaugeMat);
      face.position.set(x, 1.02, 0.536);
      consoleGroup.add(face);
      this.box(0.072, 0.005, 0.003, M.blackRubber, x + Math.cos(needleAngle) * 0.034, 1.02 + Math.sin(needleAngle) * 0.034, 0.539, {
        rz: needleAngle,
        parent: consoleGroup,
        collide: false,
        cast: false,
      });
      this.cyl(0.011, 0.011, 0.012, M.brass, x, 1.02, 0.542, { rx: Math.PI / 2, parent: consoleGroup, collide: false, segments: 8, cast: false });
    }
    this.cyl(0.03, 0.04, 0.5, M.steelDark, -0.25, 1.27, 0.2, { rz: -0.25, parent: consoleGroup, collide: false });
    this.cyl(0.06, 0.075, 0.15, M.blackRubber, -0.16, 1.51, 0.2, { rz: -0.25, parent: consoleGroup, collide: false, segments: 12 });
    this.cyl(0.022, 0.022, 0.3, M.brass, 0.3, 1.11, 0.34, { rx: Math.PI / 2, rz: 0.3, parent: consoleGroup, collide: false });

    // Reel to reel.
    this.reelDeck = this.addReelToReel(2.45, 1.03, 0.05, 0);
    this.reelDeck.group.position.set(2.45, 1.03, -12.28);
    this.addSign(makeLabelTexture("LOG 03", { width: 256, height: 120, bg: "#b7ad93", fg: "#282820", size: 40 }), 0.17, 0.08, 2.45, 1.32, -11.98, 0, { selfLit: true, emissiveIntensity: 0.04 });
    this.addPapers(-0.35, 0.91, -11.95, 7, 0.2);
    this.addMug(1.15, 0.9, -11.98, M.ceramic);
    this.addBottle(1.8, 0.9, -12.12, 1.2);
    this.cyl(0.055, 0.055, 0.08, M.glassDark ?? M.steelDark, 2.0, 0.94, -12.2, { collide: false, segments: 16 });
    // Headphones resting on the desk.
    const hp = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.013, 5, 16, Math.PI), M.blackRubber);
    hp.position.set(-0.4, 0.95, -12.1);
    hp.rotation.x = Math.PI / 2;
    this.root.add(hp);
    // Desk lamp.
    this.cyl(0.08, 0.12, 0.05, M.steelDark, 3.1, 0.95, -12.0, { collide: false, segments: 12 });
    this.cyl(0.014, 0.014, 0.55, M.steelDark, 3.1, 1.22, -12.0, { rz: 0.4, collide: false, cast: false });
    const lampHead = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 12, 1, true), M.steelDark);
    lampHead.position.set(2.92, 1.47, -12.0);
    lampHead.rotation.z = 2.7;
    this.root.add(lampHead);
    const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3b2d1b, emissive: 0xffbe7d, emissiveIntensity: 0.2, roughness: 0.3 }));
    lampBulb.position.set(2.88, 1.4, -12.0);
    this.root.add(lampBulb);
    const deskLight = new THREE.PointLight(0xffbd7d, 0.9, 2.6, 2);
    deskLight.position.set(2.85, 1.33, -11.9);
    this.root.add(deskLight);
    this.deskLamp = { light: deskLight, bulb: lampBulb.material };

    // Swivel chair.
    this.addChair(1.6, -11.15, 2.35, "office", M.fabricBrown);

    // Operator wall.
    const onAir = makeSignTexture("ON AIR", "BROADCAST IN PROGRESS", {
      width: 800,
      height: 260,
      bg: "#541d18",
      fg: "#e1c9a7",
      accent: "#d84c3c",
      titleSize: 85,
      subtitleSize: 22,
      border: true,
    });
    this.onAirSign = this.addSign(onAir, 0.95, 0.31, 0, 2.93, -12.91, 0, { selfLit: true, emissiveIntensity: 0 });
    this.onAirLight.position.set(0, 2.4, -12.4);

    // Map wall on the west.
    this.addSign(makeTopoMapTexture(), 3.0, 2.06, -5.92, 1.91, -10.0, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.035 });
    const stringMat = new THREE.LineBasicMaterial({ color: 0x742f26, transparent: true, opacity: 0.8 });
    const pins = [V(-4.55, 2.2, -10.8), V(-4.55, 1.2, -9.1), V(-4.55, 2.0, -8.6)];
    const stringPts = [pins[0], pins[1], pins[1], pins[2]];
    this.root.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(stringPts), stringMat));
    for (const p of pins) {
      this.cyl(0.025, 0.025, 0.08, M.ledAmber, p.x + 0.02, p.y, p.z, { rx: Math.PI / 2, collide: false, segments: 8, cast: false });
    }
    // Planning table.
    this.addDesk(-4.25, -9.2, 1.65, 0.92, 0.0, true, 0.82);
    this.plane(1.1, 0.65, M.mapPaper, -4.25, 0.9, -9.2, { rx: -Math.PI / 2, receive: true, unit: 3 });
    this.addPapers(-4.55, 0.9, -9.15, 4, 0.4);
    this.addMug(-3.7, 0.9, -9.1);
    // Low map cabinet.
    this.box(1.3, 0.72, 0.5, M.steelDark, -4.25, 0.42, -8.25, { collide: true });
    for (let i = 0; i < 4; i++) {
      this.box(1.2, 0.02, 0.02, M.brass, -4.25, 0.28 + i * 0.13, -7.99, { collide: false, cast: false });
    }

    // Equipment racks on the east wall.
    for (const z of [-10.9, -9.6, -8.3]) {
      this.box(0.62, 1.95, 0.78, M.blackRubber, 5.65, 1.03, z, { collide: true });
      for (let i = 0; i < 5; i++) {
        this.box(0.02, 0.16, 0.66, M.steelDark, 5.33, 0.45 + i * 0.34, z, { collide: false, cast: false });
        for (let j = 0; j < 3; j++) {
          this.cyl(0.009, 0.009, 0.015, j === 0 ? M.ledGreen : j === 1 ? M.ledAmber : M.ledRed, 5.32, 0.45 + i * 0.34 + j * 0.03, z - 0.25 + j * 0.06, {
            rx: Math.PI / 2,
            collide: false,
            cast: false,
            segments: 8,
          });
        }
      }
    }
    // Wall of reels.
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 6; i++) {
        this.cyl(0.13, 0.13, 0.05, M.plasticBlack, 5.96, 1.65 + row * 0.45, -11.5 + i * 0.32, { rx: Math.PI / 2, collide: false, segments: 16, cast: false });
        this.cyl(0.043, 0.043, 0.055, M.brass, 5.96, 1.65 + row * 0.45, -11.5 + i * 0.32, { rx: Math.PI / 2, collide: false, segments: 10, cast: false });
      }
    }
    this.box(0.1, 0.06, 1.95, M.wood, 5.96, 1.42, -10.85, { collide: false, cast: false });

    // Clock on the east wall.
    const clockTex = makeClockTexture();
    const clockMat = new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.65, emissiveMap: clockTex, emissive: 0xffffff, emissiveIntensity: 0.03 });
    const clock = new THREE.Mesh(new THREE.CircleGeometry(0.27, 36), clockMat);
    clock.position.set(5.9, 2.38, -7.6);
    clock.rotation.y = -Math.PI / 2;
    this.root.add(clock);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.023, 8, 28), M.darkMetal);
    rim.position.copy(clock.position);
    rim.rotation.y = -Math.PI / 2;
    this.root.add(rim);

    // Filing cabinet, waste bin and floor debris.
    this.box(0.62, 1.35, 0.55, M.steelDark, -2.8, 0.74, -7.65, { collide: true });
    for (let i = 0; i < 3; i++) {
      this.box(0.56, 0.015, 0.02, M.steel, -2.8, 0.37 + i * 0.37, -7.36, { collide: false, cast: false });
      this.box(0.15, 0.03, 0.03, M.brass, -2.8, 0.52 + i * 0.37, -7.34, { collide: false, cast: false });
    }
    this.cyl(0.16, 0.19, 0.4, M.blackRubber, 4.8, 0.26, -7.65, { collide: false, segments: 12 });
    this.addPapers(4.2, GROUND + 0.01, -8.1, 8, 0.3);
    this.cable([V(-4.8, 0.06, -7.8), V(-3.2, 0.04, -8.5), V(-1.0, 0.04, -8.1), V(1.0, 0.04, -7.7), V(2.1, 0.04, -8.4)], 0.022, M.blackRubber);
    this.cable([V(5.3, 0.06, -10.9), V(4.3, 0.04, -9.7), V(4.5, 0.04, -8.2), V(3.1, 0.04, -7.8)], 0.018, M.blackRubber);
    this.addDecal(M.dirtDecal, 1.8, 1.1, -0.6, GROUND + 0.006, -8.9, -Math.PI / 2, 0, 0.26);
    this.addDecal(M.waterStain, 2.0, 1.0, 1.8, 2.9, -7.08, 0, 0, 0.28);

    // Control room emergency strip.
    this.box(0.5, 0.1, 0.05, M.ledRed, -5.92, 2.9, -8.4, { collide: false, cast: false });

    // Power indicator lights on the console face.
    this.consoleIndicators = new THREE.Group();
    this.root.add(this.consoleIndicators);
    for (let i = 0; i < 5; i++) {
      this.cyl(0.012, 0.012, 0.02, i % 2 ? M.ledAmber : M.ledGreen, -2.5 + i * 0.06, 1.32, -11.88, {
        rx: Math.PI / 2,
        collide: false,
        segments: 8,
        cast: false,
      });
    }

    this.radioConsolePoint = V(0, 1.2, -11.6);
  }

  /* ------------------------------------------------------------------ */
  /* Basement / transmitter                                              */
  /* ------------------------------------------------------------------ */

  buildBasement() {
    const M = this.M;
    const level = "basement";
    const floorY = BS;
    const h = BS_H;

    // Concrete shell.
    this.box(15.1, 0.25, 6.2, M.floorConcreteDark, -0.45, floorY - 0.12, 4.55, { cast: false, receive: true, level });
    // Tunnel floor and chamber floor are separate to avoid z-fighting at the junction.
    this.floor(-8.0, -4.0, 1.55, 7.35, floorY + 0.005, M.floorConcreteDark);
    this.floor(-4.0, 7.0, 4.1, 6.7, floorY + 0.005, M.floorConcreteDark);
    this.ceiling(-8.0, -4.0, 1.55, 7.35, BS_CEIL, M.concreteDark);
    this.ceiling(-4.0, 7.0, 4.1, 6.7, BS_CEIL, M.concreteDark);
    // Chamber walls.
    this.wallZ(1.55, -8.0, -4.0, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-chamber-north" });
    this.wallZ(7.35, -8.0, -4.0, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-chamber-south" });
    this.wallX(-8.0, 1.55, 7.35, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-chamber-west" });
    this.wallX(-4.0, 1.55, 4.1, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-chamber-east-a" });
    this.wallX(-4.0, 6.7, 7.35, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-chamber-east-b" });
    // Tunnel walls.
    this.wallZ(4.1, -4.0, 7.0, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-tunnel-north" });
    this.wallZ(6.7, -4.0, 7.0, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-tunnel-south" });
    this.wallX(7.0, 4.1, 6.7, { y0: floorY, height: h, thickness: 0.22, material: M.concreteDark, level, name: "basement-tunnel-east" });

    // Structural ribs and beams.
    for (let x = -3.2; x <= 6.3; x += 2.4) {
      this.box(0.18, h, 0.12, M.steelDark, x, floorY + h / 2, 4.2, { cast: false, receive: true, level });
      this.box(0.18, h, 0.12, M.steelDark, x, floorY + h / 2, 6.6, { cast: false, receive: true, level });
      this.box(0.22, 0.16, 2.5, M.steelDark, x, BS_CEIL - 0.08, 5.4, { cast: false, receive: true, level });
    }
    for (let x = -6.6; x <= -4.5; x += 1.8) {
      this.box(0.25, h, 0.25, M.steelDark, x, floorY + h / 2, 2.0, { cast: false, receive: true, level });
      this.box(0.25, h, 0.25, M.steelDark, x, floorY + h / 2, 6.9, { cast: false, receive: true, level });
    }

    // Pipes, conduits and heavy cable runs.
    this.cyl(0.11, 0.11, 11.0, M.pipeMetal, -1.0, BS_CEIL - 0.28, 4.3, { rx: Math.PI / 2, collide: false, cast: false });
    this.cyl(0.06, 0.06, 11.0, M.pipeMetal, -0.72, BS_CEIL - 0.22, 4.3, { rx: Math.PI / 2, collide: false, cast: false });
    this.cyl(0.13, 0.13, 11.0, M.rustDark, 1.2, BS_CEIL - 0.32, 6.5, { rx: Math.PI / 2, collide: false, cast: false });
    this.cable([V(-7.7, BS_CEIL - 0.3, 6.3), V(-5.5, BS_CEIL - 0.5, 5.9), V(-3.8, BS_CEIL - 0.22, 5.7), V(-1.0, BS_CEIL - 0.45, 5.4), V(2.2, BS_CEIL - 0.25, 5.4), V(6.8, BS_CEIL - 0.32, 5.0)], 0.065, M.blackRubber);
    this.cable([V(-7.5, BS_CEIL - 0.45, 3.0), V(-5.0, BS_CEIL - 0.28, 4.0), V(-4.2, BS_CEIL - 0.4, 5.2)], 0.035, M.blackRubber);
    for (let x = -2; x <= 6; x += 2.1) {
      this.cyl(0.04, 0.04, 1.2, M.pipeMetal, x, floorY + 0.65, 4.18, { collide: false, cast: false });
      this.cyl(0.08, 0.08, 0.1, M.rust, x, floorY + 0.65, 4.28, { rx: Math.PI / 2, collide: false, segments: 10 });
    }

    // Transmitter bank. A cathedral of copper, ceramic and cast iron.
    const tx = new THREE.Group();
    tx.position.set(-6.9, floorY, 4.25);
    this.root.add(tx);
    this.box(1.3, 0.16, 2.65, M.concreteDark, 0, 0.08, 0, { parent: tx, collide: false, level });
    this.box(1.2, 1.9, 2.4, M.steelDark, 0, 1.04, 0, { parent: tx, collide: false, level });
    this.box(1.28, 0.18, 2.5, M.rust, 0, 2.02, 0, { parent: tx, collide: false, level });
    for (let i = 0; i < 5; i++) {
      const z = -0.9 + i * 0.45;
      this.cyl(0.22, 0.22, 0.9, M.copper, 0.64, 1.25, z, { rz: Math.PI / 2, parent: tx, collide: false, segments: 16, cast: false });
      // Dark end collars stop the tube ends from reading as hot glowing balls under the torch.
      this.cyl(0.235, 0.235, 0.05, M.steelDark, 1.095, 1.25, z, { rz: Math.PI / 2, parent: tx, collide: false, segments: 16, cast: false });
      this.cyl(0.09, 0.09, 0.06, M.blackRubber, 1.13, 1.25, z, { rz: Math.PI / 2, parent: tx, collide: false, segments: 12, cast: false });
    }
    for (let i = 0; i < 4; i++) {
      for (const side of [-1, 1]) {
        this.cyl(0.11, 0.16, 0.5, M.ceramic, 0.68, 1.6 + i * 0.1, side * (0.75 + i * 0.1), { parent: tx, collide: false, segments: 12, cast: false });
      }
    }
    // Coils and gauges.
    this.cyl(0.5, 0.5, 0.12, M.copper, -0.55, 1.5, 0.75, { rx: Math.PI / 2, parent: tx, collide: false, segments: 24, cast: false });
    this.cyl(0.5, 0.5, 0.12, M.copper, -0.55, 1.5, -0.75, { rx: Math.PI / 2, parent: tx, collide: false, segments: 24, cast: false });
    this.box(0.65, 0.55, 0.06, M.rustedMetal ?? M.rustDark, 0.66, 1.1, 0.45, { ry: Math.PI / 2, parent: tx, collide: false, cast: false });
    this.cyl(0.09, 0.09, 0.03, M.ceramic, 0.7, 1.22, 0.45, { rz: Math.PI / 2, parent: tx, collide: false, segments: 16, cast: false });
    this.cyl(0.075, 0.075, 0.03, M.ledRed, 0.72, 1.1, 0.3, { rz: Math.PI / 2, parent: tx, collide: false, segments: 16, cast: false });
    // Insulator stacks on top.
    for (let i = 0; i < 4; i++) {
      this.cyl(0.11, 0.14, 0.28, M.ceramic, 0.2 + (i % 2) * 0.35, 2.24, -0.7 + Math.floor(i / 2) * 0.8, { parent: tx, collide: false, segments: 12, cast: false });
    }
    this.addCollider(-6.9, 4.25, 1.55, 2.9, "basement", "transmitter");
    // Danger stripes on the floor.
    this.box(0.12, 0.014, 2.9, M.yellowPaint, -5.98, floorY + 0.012, 4.25, { collide: false, cast: false, level });
    this.box(1.2, 0.014, 0.1, M.yellowPaint, -6.9, floorY + 0.012, 5.82, { collide: false, cast: false, level });

    // Master feed switch on the front of the bank.
    this.box(0.32, 0.72, 0.46, M.rustedMetal ?? M.rust, -5.98, BS + 1.27, 4.25, { collide: false, level });
    this.addSign(makeSignTexture("MASTER FEED", "PULL TO TERMINATE", {
      width: 620,
      height: 280,
      bg: "#9a3b2e",
      fg: "#e0d4b8",
      accent: "#21130f",
      titleSize: 55,
      subtitleSize: 22,
      border: true,
    }), 0.4, 0.18, -6.3, BS + 1.82, 4.25, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.12 });
    this.box(0.06, 0.46, 0.08, M.steelDark, -5.78, BS + 1.18, 4.25, { collide: false, level });
    const master = new THREE.Group();
    master.position.set(-5.75, BS + 1.18, 4.25);
    this.root.add(master);
    this.box(0.16, 0.09, 0.09, M.redPaint, 0.03, 0, 0, { parent: master, collide: false });
    this.cyl(0.026, 0.026, 0.26, M.steel, 0.12, 0, 0, { rz: Math.PI / 2, parent: master, collide: false });
    this.cyl(0.045, 0.045, 0.12, M.ceramic, -0.1, -0.1, 0.25, { rx: Math.PI / 2, parent: master, collide: false, segments: 10 });
    this.masterLever = master;
    this.masterLeverBaseRotation = 0;
    this.masterLever.rotation.z = 0.8;

    // Maintenance console and the empty chair.
    this.addDesk(-6.1, 2.45, 1.1, 0.62, Math.PI / 2, true, 0.72, BS, level);
    this.box(0.48, 0.28, 0.35, M.steelDark, -6.3, BS + 0.86, 2.3, { collide: false, level });
    this.box(0.36, 0.22, 0.02, M.screenDark, -6.1, BS + 0.87, 2.3, { collide: false, cast: false, level });
    this.addChair(-5.5, 2.5, Math.PI / 2, "office", M.fabricDark, BS);
    this.cable([V(-6.3, BS + 0.74, 2.0), V(-5.1, BS + 0.72, 1.7), V(-4.0, BS + 0.72, 2.4), V(-3.2, BS + 0.72, 3.8)], 0.018, M.blackRubber);
    this.addPapers(-6.1, BS + 0.78, 2.6, 4, 0.2);
    this.addMug(-5.8, BS + 0.77, 2.2, M.porcelain);

    // Tallies and warnings on the tunnel wall.
    const tally = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.7),
      new THREE.MeshStandardMaterial({ map: makeTallyTexture(), transparent: true, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.02 }),
    );
    tally.position.set(-4.65, BS + 1.4, 1.72);
    tally.rotation.y = 0;
    this.root.add(tally);
    this.addSign(makeScrawlTexture("DO NOT LET IT SPEAK", { width: 640, height: 160, size: 52, color: "rgba(150,43,32,0.78)" }), 1.6, 0.4, 1.0, BS + 1.9, 6.56, Math.PI, { transparent: true, selfLit: true, emissiveIntensity: 0.05 });

    // Freestanding entry frame between the tunnel and the transmitter chamber.
    for (const z of [4.24, 6.56]) {
      this.box(0.16, h, 0.16, M.steelDark, -4.03, floorY + h / 2, z, { collide: false, level });
    }
    this.box(0.18, 0.18, 2.48, M.steelDark, -4.03, BS_CEIL - 0.12, 5.4, { collide: false, level });
    this.addSign(makePlaqueTexture("TRANSMITTER VAULT", "CLASS 4 — NO UNAUTHORIZED ENTRY"), 1.4, 0.38, -3.93, BS + 1.86, 5.4, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.1 });
    this.addSign(makePlaqueTexture("FEED ROOM", "MASTER FEED →"), 0.8, 0.24, -3.93, BS + 2.19, 5.4, Math.PI / 2, { selfLit: true, emissiveIntensity: 0.08 });

    // Emergency lamps. The basement runs on the backup circuit.
    this.basementLampA = this.addCagedLamp(5.2, BS_CEIL - 0.18, 5.4, 4.2, 6.4, 0xff7758);
    this.basementLampB = this.addCagedLamp(1.0, BS_CEIL - 0.2, 5.4, 3.2, 5.8, 0xff7758);
    this.basementLampC = this.addCagedLamp(-3.4, BS_CEIL - 0.20, 5.1, 4.0, 6.2, 0xff8a60);
    this.basementLampD = this.addCagedLamp(-5.2, BS_CEIL - 0.2, 2.5, 3.6, 5.6, 0xff623f);
    this.redFeedLight = new THREE.PointLight(0xb52e22, 1.6, 7, 2);
    this.redFeedLight.position.set(-5.5, BS + 1.8, 4.2);
    this.root.add(this.redFeedLight);

    // Strewn paper, cable and water.
    this.addPuddle(2.6, 5.5, 1.2, 0.6, 0.2, BS + 0.002);
    this.addPuddle(-1.0, 5.9, 0.8, 0.4, -0.4, BS + 0.002);
    this.addPuddle(-5.2, 3.4, 0.7, 0.5, 0.3, BS + 0.002);
    this.addPapers(-2.3, BS + 0.01, 5.2, 5, 0.5);
    this.addDecal(M.dirtDecal, 1.3, 1.0, -4.6, BS + 0.006, 3.3, -Math.PI / 2, 0, 0.3);
    this.addDecal(M.waterStain, 1.6, 0.8, 2.0, BS + 2.1, 4.14, 0, 0, 0.3);
    this.cyl(0.018, 0.018, 1.0, M.steel, -0.3, BS + 0.5, 6.5, { collide: false, cast: false });
    this.box(0.4, 0.5, 0.3, M.cardboard, 3.0, BS + 0.25, 6.15, { ry: 0.2, collide: false });

    // Ladder contact wake points.
    this.basementLadderPoint = V(6.0, BS + 0.8, 5.5);
    this.masterFeedPoint = V(-5.65, BS + 1.0, 4.25);
    this.basementEntitySpawn = V(-7.2, BS, 5.7);
    this.basementEntityLook = V(-5.5, BS + 1.2, 4.4);
    this.basementChairDocumentPoint = V(-5.6, BS + 0.8, 2.7);

    // After the feed is cut, this warning reveals itself.
    const runScrawl = this.addSign(
      makeScrawlTexture("IT IS ALREADY BEHIND YOU", { width: 1024, height: 220, size: 66, color: "rgba(177,48,36,0.9)" }),
      2.5,
      0.55,
      3.4,
      BS + 1.65,
      6.56,
      Math.PI,
      { transparent: true, selfLit: true, emissiveIntensity: 0.06 },
    );
    runScrawl.visible = false;
    this.runScrawl = runScrawl;
  }

  /* ------------------------------------------------------------------ */
  /* Atmosphere                                                          */
  /* ------------------------------------------------------------------ */

  buildAtmosphere() {
    const M = this.M;
    const count = 4200;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const rng = mulberry32(991);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = rng() * 50;
      positions[i * 3 + 1] = rng() * 18;
      positions[i * 3 + 2] = rng() * 50;
      speeds[i] = 0.35 + rng() * 1.3;
      sizes[i] = 0.012 + rng() * 0.028;
      phases[i] = rng();
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
    geom.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

    const snowMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
        uIntensity: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aSpeed;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform vec3 uCamPos;
        uniform float uPixelRatio;
        uniform float uIntensity;
        varying float vFade;

        void main() {
          vec3 p = position;
          float fall = uTime * (1.3 + aSpeed * 2.2);
          p.y = mod(p.y - fall, 18.0);
          float windX = uTime * 1.3 + sin(uTime * 0.23 + aPhase * 6.283) * 1.7;
          float windZ = cos(uTime * 0.17 + aPhase * 4.1) * 0.9;
          p.x = uCamPos.x + mod(p.x - uCamPos.x + 25.0 + windX, 50.0) - 25.0;
          p.z = uCamPos.z + mod(p.z - uCamPos.z + 25.0 + windZ, 50.0) - 25.0;

          if (p.x > -7.15 && p.x < 7.15 && p.z > -13.15 && p.z < 14.15 && p.y < 3.95) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            vFade = 0.0;
            return;
          }

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(1.0, -mv.z);
          gl_PointSize = aSize * uPixelRatio * (340.0 / dist) * (0.7 + aSpeed * 0.4);
          gl_Position = projectionMatrix * mv;
          vFade = (1.0 - smoothstep(18.0, 46.0, dist)) * uIntensity;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vFade;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p);
          float a = smoothstep(0.5, 0.05, d);
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.70, 0.80, 0.84, a * vFade * 0.75);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      toneMapped: false,
    });
    const snow = new THREE.Points(geom, snowMaterial);
    snow.frustumCulled = false;
    snow.renderOrder = 3;
    this.root.add(snow);
    this.snow = snow;
    this.snowMaterial = snowMaterial;

    // Indoor dust.
    const dustCount = 420;
    const dustPositions = new Float32Array(dustCount * 3);
    const dustGeo = new THREE.BufferGeometry();
    const drng = mulberry32(171);
    for (let i = 0; i < dustCount; i++) {
      let x;
      let z;
      if (i < 160) {
        x = -6.5 + drng() * 13;
        z = 8.2 + drng() * 5.4;
      } else if (i < 280) {
        x = -1.2 + drng() * 2.4;
        z = -6.6 + drng() * 14.2;
      } else {
        x = -5.4 + drng() * 10.8;
        z = -12.6 + drng() * 5.2;
      }
      dustPositions[i * 3] = x;
      dustPositions[i * 3 + 1] = 0.6 + drng() * 2.3;
      dustPositions[i * 3 + 2] = z;
    }
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xb9ad92,
      size: 0.018,
      map: M.particleTexture,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.renderOrder = 2;
    this.root.add(dust);
    this.dust = dust;

    // Low steam curls at the basement vents.
    const steamCount = 70;
    const steamPositions = new Float32Array(steamCount * 3);
    const steamSeed = [];
    const srng = mulberry32(602);
    for (let i = 0; i < steamCount; i++) {
      const x = -3.9 + srng() * 0.5;
      const z = 1.8 + srng() * 0.4;
      const y = BS + 0.1 + srng() * 2.0;
      steamPositions[i * 3] = x;
      steamPositions[i * 3 + 1] = y;
      steamPositions[i * 3 + 2] = z;
      steamSeed.push({ x, z, offset: srng(), speed: 0.06 + srng() * 0.09, drift: srng() * Math.PI * 2 });
    }
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute("position", new THREE.BufferAttribute(steamPositions, 3));
    const steamMat = new THREE.PointsMaterial({
      color: 0x8a948c,
      size: 0.55,
      map: M.particleTexture,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const steam = new THREE.Points(steamGeo, steamMat);
    steam.renderOrder = 2;
    this.root.add(steam);
    this.steam = steam;
    this.steamSeed = steamSeed;

    // A thin cone of visible light at the flashlight aperture.
    this.buildFlashlightVolume();
  }

  buildFlashlightVolume() {
    const geometry = new THREE.ConeGeometry(0.32, 4.0, 32, 1, true);
    geometry.translate(0, -2.0, 0);
    geometry.rotateX(Math.PI / 2);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffd7a0) },
        uOpacity: { value: 0.032 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        varying vec3 vNormal;
        void main() {
          vPos = position;
          vNormal = normalMatrix * normal;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vPos;
        varying vec3 vNormal;
        void main() {
          float edge = pow(1.0 - abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0))), 1.7);
          float lengthFade = smoothstep(0.0, 0.25, -vPos.z) * (1.0 - smoothstep(2.8, 4.0, -vPos.z));
          gl_FragColor = vec4(uColor, edge * lengthFade * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const cone = new THREE.Mesh(geometry, material);
    cone.position.z = -0.2;
    cone.frustumCulled = false;
    cone.renderOrder = 4;
    cone.name = "flashlight-volume";
    this.flashlightVolume = cone;
  }

  /* ------------------------------------------------------------------ */
  /* State and animation                                                 */
  /* ------------------------------------------------------------------ */

  setPower(on) {
    this.powered = on;
    if (on) this.emergency = false;
    this.M.lampCool.emissiveIntensity = on ? 2.5 : 0.01;
    this.radioDialMaterial.emissiveIntensity = on ? 0.72 : 0.0;
    this.radioScopeMaterial.color.set(on ? 0xffffff : 0x0a120d);
    this.onAirSign.material.emissiveIntensity = on ? 1.15 : 0;
    this.consoleLight.intensity = on ? 2.2 : 0;
    this.onAirLight.intensity = on ? 1.4 : 0;
    this.deskLamp.light.intensity = 0.9;
    this.deskLamp.bulb.emissiveIntensity = 0.2;
    if (!on) {
      for (const { light } of this.poweredLights) light.intensity = 0;
    }
    if (on) this.flicker(0.55, 0.95);
  }

  setEmergency(on) {
    this.emergency = on;
    if (on) {
      this.powered = false;
      this.M.lampCool.emissiveIntensity = 0.01;
      this.radioDialMaterial.emissiveIntensity = 0;
      this.radioScopeMaterial.color.set(0x07100b);
      this.onAirSign.material.emissiveIntensity = 0;
      this.consoleLight.intensity = 0;
      this.onAirLight.intensity = 0;
      for (const { light } of this.poweredLights) light.intensity = 0;
      for (const light of this.emergencyLights) light.intensity = (light.userData.base ?? 1) * 2.6;
      this.redFeedLight.intensity = 2.8;
    } else {
      for (const light of this.emergencyLights) light.intensity = light.userData.base ?? 1;
    }
  }

  cutMasterFeed() {
    this.feedCut = true;
    this.masterLeverTarget = -0.72;
    this.runScrawl.visible = true;
    this.redFeedLight.intensity = 3.2;
    this.flicker(1.0, 1);
  }

  flicker(duration = 0.5, strength = 0.7) {
    this.flickerTime = Math.max(this.flickerTime, duration);
    this.flickerStrength = Math.max(this.flickerStrength, strength);
  }

  setTuning(active, progress = 0) {
    this.tuning.active = active;
    this.tuning.progress = clamp(progress, 0, 100);
    this.tuning.frequency = 66.3 + (this.tuning.progress / 100) * 7.83;
  }

  openEntrance(open = true) {
    this.door.target = open ? 1 : 0;
    if (open) this.door.collider.enabled = false;
  }

  isEntranceOpen() {
    return this.door.t > 0.85;
  }

  setWindowApparition(on, intensity = 2.4) {
    this.windowApparitionLight.intensity = on ? intensity : 0;
  }

  setBasementRedEmergency(on) {
    for (const lamp of [this.basementLampA, this.basementLampB, this.basementLampC, this.basementLampD]) {
      if (!lamp) continue;
      lamp.light.intensity = on ? 2.8 : lamp.light.userData.base ?? 1.5;
    }
    this.redFeedLight.intensity = on ? 3.2 : 1.6;
  }

  enableHatch() {
    // The hatch and ladder are always physically present; this hook is for audio / game timing.
    this.hatchEnabled = true;
  }

  update(dt, camera = null) {
    this.time += dt;
    const t = this.time;

    if (this.skyUniforms) this.skyUniforms.uTime.value = t;

    if (camera && this.snowMaterial) {
      this.snowMaterial.uniforms.uTime.value = t;
      this.snowMaterial.uniforms.uCamPos.value.set(camera.position.x, 0, camera.position.z);
      this.snowMaterial.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);
    }

    // Door motion.
    if (this.door.group) {
      const speed = 0.52;
      this.door.t = damp(this.door.t, this.door.target, 5.2, dt);
      if (Math.abs(this.door.t - this.door.target) < 0.002) this.door.t = this.door.target;
      const eased = smoothstep(0, 1, this.door.t);
      this.door.group.position.y = lerp(this.door.closedY, this.door.openY, eased);
      if (this.door.collider) this.door.collider.enabled = this.door.t < 0.23;
    }

    // Beacon.
    this.beaconPhase += dt;
    const beaconPulse = ((this.beaconPhase + 0.7) % 2.4) < 0.16 ? 1 : 0.03;
    if (this.beacon) this.beacon.intensity = 0.4 + beaconPulse * 2.7;
    if (this.towerLamp) {
      const glow = 0.18 + beaconPulse * 0.82;
      this.towerLamp.material.color.setRGB(glow, glow * 0.15, glow * 0.08);
    }

    // Flicker.
    if (this.flickerTime > 0) {
      this.flickerTime -= dt;
      const strobe = Math.sin(t * 97.0) * Math.sin(t * 43.0 + 1.3) + Math.random() * 0.7;
      this.lightFlicker = 1 - this.flickerStrength * clamp(strobe * 0.55 + 0.16, 0, 0.95);
      if (this.flickerTime <= 0) {
        this.flickerStrength = 0;
        this.lightFlicker = 1;
      }
    } else {
      this.lightFlicker = 1;
    }

    if (this.powered) {
      this.M.lampCool.emissiveIntensity = 2.5 * clamp(this.lightFlicker, 0.18, 1);
      for (const item of this.poweredLights) {
        const local = item.flicker
          ? 0.88 + 0.12 * Math.sin(t * 17 + item.phase) + Math.sin(t * 61 + item.phase) * item.flicker * 0.1
          : 1;
        item.light.intensity = item.base * local * clamp(this.lightFlicker, 0.06, 1);
      }
      this.consoleLight.intensity = 2.2 * this.lightFlicker;
      this.onAirLight.intensity = (1.4 + Math.sin(t * 5.1) * 0.1) * this.lightFlicker;
    } else if (!this.emergency) {
      this.M.lampCool.emissiveIntensity = 0.01;
      for (const item of this.poweredLights) item.light.intensity = 0;
      this.consoleLight.intensity = 0;
      this.onAirLight.intensity = 0;
    }

    if (this.emergency) {
      for (let i = 0; i < this.emergencyLights.length; i++) {
        const light = this.emergencyLights[i];
        const base = light.userData.base ?? 1;
        light.intensity = base * 2.6 * (0.84 + 0.16 * Math.sin(t * 9 + i * 2.2)) * clamp(this.lightFlicker, 0.2, 1);
      }
    }

    // Power light flicker on the emergency strip.
    if (this.emergency) {
      this.M.ledRed.emissiveIntensity = 3.1 + Math.sin(t * 8.4) * 0.4;
    }

    // Radio scope sweep.
    if (this.scope && this.powered) {
      this.scopeAccum += dt;
      if (this.scopeAccum > 0.055) {
        this.scopeAccum = 0;
        drawScope(
          this.scope.canvas,
          this.scope.ctx,
          this.scope.texture,
          this.tuning.frequency,
          this.tuning.progress,
          t,
          true,
        );
      }
    } else if (this.scope && this.scopeAccum > -1) {
      this.scopeAccum = -1;
      this.scope.ctx.clearRect(0, 0, this.scope.canvas.width, this.scope.canvas.height);
      this.scope.texture.needsUpdate = true;
    }

    if (this.flywheel && this.powered) {
      this.flywheel.rotation.x += dt * 2.2;
    }

    if (this.masterLeverTarget !== undefined) {
      this.masterLever.rotation.z = damp(this.masterLever.rotation.z, this.masterLeverTarget, 4.5, dt);
    }

    // Gentle on-air sign breathing when in broadcast.
    if (this.onAirSign && this.onAirSign.material.emissiveIntensity > 0) {
      this.onAirSign.material.emissiveIntensity = 1.05 + Math.sin(t * 2.1) * 0.1;
    }

    // Steam drift.
    if (this.steam) {
      const pos = this.steam.geometry.attributes.position;
      for (let i = 0; i < this.steamSeed.length; i++) {
        const s = this.steamSeed[i];
        const y = BS + 0.1 + ((t * s.speed + s.offset) % 1) * 2.4;
        pos.setXYZ(
          i,
          s.x + Math.sin(t * 0.25 + s.drift) * 0.24,
          y,
          s.z + Math.cos(t * 0.18 + s.drift * 1.7) * 0.18,
        );
      }
      pos.needsUpdate = true;
    }

    // Ladder work lamp and emergency feed light pulse.
    if (this.cagedWorkLamp) {
      this.cagedWorkLamp.light.intensity = 2.3 + Math.sin(t * 22.3) * 0.08;
    }
    if (this.redFeedLight && this.feedCut) {
      this.redFeedLight.intensity = 2.6 + Math.sin(t * 7.1) * 1.1;
    }

    // Faint slow drift of indoor dust.
    if (this.dust) {
      this.dust.rotation.y = t * 0.003;
    }

    // Breathe the flashlight volume.
    if (this.flashlightVolume) {
      this.flashlightVolume.material.uniforms.uOpacity.value = 0.03 + Math.sin(t * 1.8) * 0.003;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Interaction points and readable documents                           */
  /* ------------------------------------------------------------------ */

  buildPoints() {
    const addPoint = (id, x, y, z, radius, type, level, label, extra = {}) => {
      this.points[id] = {
        id,
        position: V(x, y, z),
        radius,
        type,
        level,
        label,
        ...extra,
      };
    };

    addPoint("entrance", 0, 1.3, 14.75, 2.15, "entrance", "ground", "拉开舱门");
    addPoint("exit", 0, 1.2, 13.1, 2.7, "exit", "ground", "冲出门外");
    addPoint("breaker", 6.05, 1.1, 2.4, 2.25, "breaker", "ground", "合上主断路器");
    addPoint("radio", 0, 1.15, -11.15, 2.35, "radio", "ground", "调谐紧急频段");
    addPoint("hatch", 5.9, 0.75, 5.5, 1.95, "hatch", "ground", "下到发射机室");
    addPoint("master", -5.0, this.basementY + 1.3, 4.25, 2.0, "master", "basement", "切断主馈线");
    addPoint("ladder-up", 5.85, this.basementY + 0.9, 5.5, 2.0, "ladder-up", "basement", "爬回地面");

    addPoint("desk-note", -4.45, 1.1, 11.8, 2.1, "document", "ground", "阅读接待台便条", {
      documentId: "desk-note",
    });
    addPoint("memo", -1.48, 1.9, 6.1, 2.0, "document", "ground", "阅读夜班守则", {
      documentId: "memo",
    });
    addPoint("reel", 2.45, 1.2, -11.95, 2.05, "document", "ground", "查看磁带日志", {
      documentId: "log03",
    });
    addPoint("operator-log", -4.25, 1.05, -9.2, 2.0, "document", "ground", "阅读控制室日志", {
      documentId: "operator-log",
    });
    addPoint("maintenance-log", -5.6, this.basementY + 0.9, 2.45, 2.0, "document", "basement", "阅读维修便签", {
      documentId: "maintenance-log",
    });
    addPoint("tally", -4.65, this.basementY + 1.2, 2.35, 1.9, "document", "basement", "查看墙上的划痕", {
      documentId: "tally",
    });

    this.documents["desk-note"] = {
      kicker: "INTERNAL MEMO / 内部备忘",
      index: "— 01 —",
      title: "接待台便条",
      body: [
        "03:17。信号自己回来了。",
        "值班表上没有任何人应该在这个时间发声，但调度台亮了，红色的小灯一下一下地闪，像在等谁接起来。",
        '如果你听到自己的名字，<em>不要回答</em>。不要碰无线电。不要让它知道你在这里。',
        '<span class="scribble">—— 上一班的人，没有留下名字</span>',
      ],
    };

    this.documents.memo = {
      kicker: "NIGHT ORDERS / 夜班守则",
      index: "— 02 —",
      title: "夜班守则",
      body: [
        '<span class="typed">22:00 后，禁止接听第 3 频道。</span>',
        '<span class="typed">如电台开始播放你自己的声音，立即切断主馈线。</span>',
        '<span class="typed">任何人不得单独下到发射机室。</span>',
        "第四条被人用指甲划花了。下面只剩一句话：",
        '<span class="scribble">它学得很快。先学声音，再学名字。</span>',
      ],
    };

    this.documents.log03 = {
      kicker: "REEL LOG / 磁带日志",
      index: "— 03 —",
      title: "磁带日志 · LOG 03",
      body: [
        '<span class="typed">[ 03:11:02 ] 这是……第 19 天。</span>',
        '<span class="typed">[ 03:12:40 ] 它已经能完整地模仿人声。今晚它用我母亲的声音叫我吃饭。</span>',
        '<span class="typed">[ 03:14:18 ] 我切断了外部天线。可它还在广播。</span>',
        '<span class="typed">[ 03:16:09 ] 它用的不是塔。它用的是我们的电线。</span>',
        '<span class="typed">[ 03:17:00 ] 如果有人听见这段录音——</span>',
        '<span class="scribble">[ 磁带在此处被扯断 ]</span>',
      ],
    };

    this.documents["operator-log"] = {
      kicker: "AUTOMATIC TRANSCRIPT / 自动转录",
      index: "— 04 —",
      title: "控制室日志",
      body: [
        '<span class="typed">03:17:00 — “这里是指挥站。请回答。”</span>',
        '<span class="typed">03:17:04 — “这里是指挥站。请回答。”</span>',
        '<span class="typed">03:17:09 — “这里是指挥站。请回答。”</span>',
        "自动记录显示，这句话在同一个频段上重复了四十一次。",
        "我们的发射机不产生这个频率。它只是把我们当成了放大器。",
        '<span class="scribble">第 42 次，它换了声音。它用了值班员的声音。</span>',
      ],
    };

    this.documents["maintenance-log"] = {
      kicker: "MAINTENANCE NOTE / 维修便签",
      index: "— 05 —",
      title: "发射机室便签",
      body: [
        "主馈线不是电源线。",
        "它把发射机接到塔上，也把它接到我们身上。切断馈线，它会失去声音——但它会知道是谁干的。",
        "不要走检修梯。检修梯离馈线太近。",
        "<em>往回跑。不要停。不要回头。</em>",
      ],
    };

    this.documents.tally = {
      kicker: "TUNNEL WALL / 隧道墙壁",
      index: "— 06 —",
      title: "墙上的划痕",
      body: [
        "四十六道划痕。每一道旁边都有一个日期，最后一道是今天。",
        "在划痕下面，有人用红漆写了一行很小的字：",
        '<span class="scribble">它数的是我们下去的次数。不是天数。</span>',
      ],
    };

    // Proximity triggers used by the game director.
    this.triggerPoints = {
      lobby: V(0, 0, 10.5),
      corridor: V(0, 0, 2.2),
      controlDoor: V(0, 0, -6.4),
      generator: V(3.6, 0, 4.6),
      breakRoom: V(-3.6, 0, 4.2),
      basementChamber: V(0, this.basementY, 5.3),
      feedRoom: V(-4.8, this.basementY, 4.3),
    };
  }
}
