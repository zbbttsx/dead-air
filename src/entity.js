import * as THREE from "three";
import { clamp, damp, mulberry32 } from "./utils.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Announcer {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = "announcer";
    this.group.visible = false;
    scene.add(this.group);

    this.time = 0;
    this.mode = "hidden";
    this.trail = [];
    this.trailTimer = 0;
    this.grace = 0;
    this.caught = false;
    this.climbCooldown = 0;
    this.cameoTimer = 0;
    this.lookTarget = new THREE.Vector3();
    this.onClimb = null;
    this.onCatch = null;
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();

    this.build();
  }

  /* ------------------------------------------------------------------ */
  /* Model                                                               */
  /* ------------------------------------------------------------------ */

  build() {
    const coat = new THREE.MeshStandardMaterial({
      color: 0x070908,
      roughness: 0.91,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const coatSheen = new THREE.MeshStandardMaterial({
      color: 0x101613,
      roughness: 0.72,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });
    const metal = new THREE.MeshStandardMaterial({
      color: 0x1a1d1a,
      roughness: 0.34,
      metalness: 0.88,
    });
    const grille = new THREE.MeshStandardMaterial({
      color: 0x2a2a24,
      roughness: 0.42,
      metalness: 0.82,
    });
    const skin = new THREE.MeshStandardMaterial({
      color: 0x9a927d,
      roughness: 0.78,
      metalness: 0.02,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2f1d, toneMapped: false });
    this.eyeMat = eyeMat;

    this.body = new THREE.Group();
    this.group.add(this.body);

    // Boots, coat, shoulders.
    for (const side of [-1, 1]) {
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.46), metal);
      boot.position.set(side * 0.16, 0.09, 0.06);
      boot.castShadow = true;
      this.body.add(boot);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.5, 7), coat);
      shin.position.set(side * 0.16, 0.42, 0);
      shin.castShadow = true;
      this.body.add(shin);
    }

    const coatMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.55, 1.78, 12, 3, true), coat);
    coatMesh.position.y = 1.08;
    coatMesh.castShadow = true;
    this.body.add(coatMesh);
    this.coat = coatMesh;

    // Ragged coat tails.
    const tailRng = mulberry32(707);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55 + tailRng() * 0.35, 0.015), coat);
      tail.position.set(Math.cos(a) * 0.48, 0.27, Math.sin(a) * 0.48);
      tail.rotation.y = -a;
      tail.rotation.z = (tailRng() - 0.5) * 0.12;
      tail.castShadow = true;
      this.body.add(tail);
    }

    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.16, 0.36), coatSheen);
    shoulder.position.y = 1.96;
    shoulder.castShadow = true;
    this.body.add(shoulder);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 6, 16), coatSheen);
    collar.position.y = 2.12;
    collar.rotation.x = Math.PI / 2;
    this.body.add(collar);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.075, 0.3, 8), skin);
    neck.position.y = 2.2;
    this.body.add(neck);

    // Head group: a vintage microphone where a face should be.
    this.head = new THREE.Group();
    this.head.position.y = 2.36;
    this.body.add(this.head);

    const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.022, 6, 24, Math.PI), metal);
    yoke.position.y = 0.22;
    yoke.rotation.z = Math.PI;
    this.head.add(yoke);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.32, 6), metal);
      arm.position.set(side * 0.29, 0.36, 0);
      arm.rotation.z = side * 0.1;
      this.head.add(arm);
    }

    const micBody = new THREE.Mesh(new THREE.SphereGeometry(0.31, 28, 20), grille);
    micBody.scale.set(0.94, 1.18, 0.82);
    micBody.position.y = 0.44;
    micBody.castShadow = true;
    this.head.add(micBody);
    this.micBody = micBody;

    // Horizontal grille slats.
    for (let i = 0; i < 11; i++) {
      const t = -0.24 + i * 0.048;
      const radius = Math.sqrt(Math.max(0.001, 1 - (t / 0.365) ** 2));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.292 * radius, 0.008, 4, 28), metal);
      ring.position.y = 0.44 + t;
      ring.rotation.x = Math.PI / 2;
      ring.scale.z = 0.84;
      this.head.add(ring);
    }
    // Vertical seam and badge.
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.66, 0.02), metal);
    seam.position.set(0, 0.44, 0.255);
    this.head.add(seam);
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.062, 16), new THREE.MeshStandardMaterial({ color: 0x6d5533, roughness: 0.36, metalness: 0.8 }));
    badge.position.set(0, 0.33, 0.297);
    this.head.add(badge);

    // Eyes stare through the grille.
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), eyeMat);
      eye.position.set(side * 0.105, 0.52, 0.275);
      this.head.add(eye);
    }
    const eyeGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeGlowTexture(),
        color: 0xff2c18,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.55,
        toneMapped: false,
      }),
    );
    eyeGlow.scale.set(0.55, 0.36, 1);
    eyeGlow.position.set(0, 0.48, 0.24);
    this.head.add(eyeGlow);
    this.eyeGlow = eyeGlow;

    // Trailing mic cable.
    const cablePts = [];
    for (let i = 0; i < 7; i++) {
      cablePts.push(V(0.1 + Math.sin(i * 1.7) * 0.08, 2.2 - i * 0.33, -0.18 - i * 0.02));
    }
    const cable = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 22, 0.012, 4, false),
      metal,
    );
    cable.castShadow = false;
    this.body.add(cable);

    // Arms.
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulderGroup = new THREE.Group();
      shoulderGroup.position.set(side * 0.39, 1.92, 0);
      this.body.add(shoulderGroup);

      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.86, 7), coat);
      upper.position.y = -0.42;
      upper.castShadow = true;
      shoulderGroup.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.84;
      shoulderGroup.add(elbow);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.94, 7), coat);
      fore.position.y = -0.46;
      fore.castShadow = true;
      elbow.add(fore);

      const hand = new THREE.Group();
      hand.position.y = -0.94;
      elbow.add(hand);
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.13, 0.04), skin);
      palm.position.y = -0.05;
      hand.add(palm);
      for (let f = 0; f < 4; f++) {
        const finger = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 0.2 + f * 0.015, 5), skin);
        finger.position.set(-0.032 + f * 0.021, -0.2, 0);
        finger.rotation.x = 0.1 + f * 0.04;
        hand.add(finger);
      }

      this.arms.push({ side, shoulder: shoulderGroup, elbow });
    }

    // A crown of thin antennae.
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.006, 0.65 + i * 0.12, 4), metal);
      antenna.position.set(Math.cos(a) * 0.16, 0.75, Math.sin(a) * 0.16);
      antenna.rotation.z = Math.cos(a) * 0.22;
      antenna.rotation.x = Math.sin(a) * 0.22;
      this.head.add(antenna);
    }

    // Static aura.
    const count = 320;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const rng = mulberry32(1401);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.pow(rng(), 0.6) * 0.62;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.05 + rng() * 2.85;
      positions[i * 3 + 2] = Math.sin(a) * r * 0.8;
      seeds[i] = rng();
      sizes[i] = 0.5 + rng() * 1.7;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    this.staticMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float twitch = step(0.78, fract(aSeed * 31.7 + floor(uTime * 14.0) * 0.137));
          p.x += (fract(aSeed * 12.9 + uTime * 1.7) - 0.5) * 0.16 * twitch;
          p.z += (fract(aSeed * 7.3 + uTime * 1.3) - 0.5) * 0.13 * twitch;
          p.y += sin(uTime * 2.0 + aSeed * 9.0) * 0.02;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixelRatio * (52.0 / max(2.0, -mv.z)) * uIntensity;
          vAlpha = (0.22 + fract(aSeed * 43.1) * 0.55) * uIntensity;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p);
          float a = smoothstep(0.5, 0.05, d);
          if (a < 0.02) discard;
          gl_FragColor = vec4(0.92, 0.22, 0.12, a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const staticPoints = new THREE.Points(geo, this.staticMaterial);
    staticPoints.frustumCulled = false;
    staticPoints.renderOrder = 5;
    this.body.add(staticPoints);
    this.staticPoints = staticPoints;

    // A sickly red carrier light.
    this.light = new THREE.PointLight(0xb32d20, 0, 7.5, 2);
    this.light.position.set(0, 2.6, 0.4);
    this.body.add(this.light);

    this.baseScale = 0.8;
    this.group.scale.setScalar(this.baseScale);
  }

  /* ------------------------------------------------------------------ */
  /* Placement                                                           */
  /* ------------------------------------------------------------------ */

  show(position, mode = "scripted", duration = 0) {
    this.group.position.copy(position);
    this.group.visible = true;
    this.mode = mode;
    this.cameoTimer = duration;
    this.caught = false;
    this.light.intensity = mode === "chase" ? 3.0 : 2.2;
    this.staticMaterial.uniforms.uIntensity.value = mode === "chase" ? 1.25 : 0.9;
    this.group.scale.setScalar(this.baseScale * (mode === "chase" ? 1.02 : 1));
    this.arms.forEach((arm) => {
      arm.shoulder.rotation.set(0, 0, 0);
      arm.elbow.rotation.set(0, 0, 0);
    });
  }

  vanish() {
    this.group.visible = false;
    this.mode = "hidden";
    this.light.intensity = 0;
    this.trail.length = 0;
    this.caught = false;
  }

  lookAt(target) {
    const dx = target.x - this.group.position.x;
    const dz = target.z - this.group.position.z;
    this.group.rotation.y = Math.atan2(dx, dz);
    this.lookTarget.copy(target);
  }

  startChase(position, grace = 1.7) {
    this.trail.length = 0;
    this.show(position, "chase");
    this.grace = grace;
    this.mode = "chase";
    this.caught = false;
    this.light.intensity = 3.4;
  }

  setApparition(position, lookTarget, duration = 3.2) {
    this.show(position, "cameo", duration);
    this.lookAt(lookTarget);
    this.group.scale.setScalar(this.baseScale);
  }

  /* ------------------------------------------------------------------ */
  /* Update                                                              */
  /* ------------------------------------------------------------------ */

  update(dt, player, audio = null) {
    this.time += dt;
    this.staticMaterial.uniforms.uTime.value = this.time;
    this.staticMaterial.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);

    if (!this.group.visible) return { caught: false, distance: Infinity, proximity: 0, pan: 0 };

    const groundY = this.group.position.y;
    const bob = Math.sin(this.time * (this.mode === "chase" ? 5.2 : 1.3)) * (this.mode === "chase" ? 0.035 : 0.022);
    this.body.position.y = bob;
    this.head.rotation.z = Math.sin(this.time * 0.9) * 0.026 + (Math.sin(this.time * 17.3) > 0.94 ? 0.14 : 0);
    this.head.rotation.x = Math.sin(this.time * 1.7) * 0.02;
    this.eyeGlow.material.opacity = 0.4 + Math.sin(this.time * 9.1) * 0.14;
    this.light.intensity =
      (this.mode === "chase" ? 3.4 : 2.0) * (0.82 + Math.sin(this.time * 11.3) * 0.14 + Math.random() * 0.04);

    // Breathing / twitching pose.
    const chasing = this.mode === "chase";
    const moving = chasing && this.grace <= 0;
    const sway = Math.sin(this.time * 2.2) * 0.035;
    this.coat.rotation.z = sway * 0.4;
    this.body.rotation.z = chasing ? Math.sin(this.time * 4.7) * 0.02 : Math.sin(this.time * 0.8) * 0.014;
    this.arms.forEach((arm, i) => {
      const phase = i === 0 ? 0 : Math.PI;
      const targetShoulderX = moving ? -0.95 + Math.sin(this.time * 6.4 + phase) * 0.28 : -0.08 + Math.sin(this.time * 1.1 + phase) * 0.045;
      const targetShoulderZ = arm.side * (moving ? 0.28 : 0.06);
      arm.shoulder.rotation.x = damp(arm.shoulder.rotation.x, targetShoulderX, 5, dt);
      arm.shoulder.rotation.z = damp(arm.shoulder.rotation.z, targetShoulderZ, 5, dt);
      arm.elbow.rotation.x = damp(arm.elbow.rotation.x, moving ? 0.55 : 0.1, 4, dt);
    });

    const playerFeet = this.tmp2.set(player.position.x, player.floor, player.position.z);
    const dx = playerFeet.x - this.group.position.x;
    const dz = playerFeet.z - this.group.position.z;
    const horizontal = Math.hypot(dx, dz);
    const vertical = Math.abs(player.floor - this.group.position.y);
    const distance = Math.hypot(horizontal, vertical);

    if (this.mode === "cameo") {
      this.lookAt(playerFeet);
      this.cameoTimer -= dt;
      if (this.cameoTimer <= 0) this.vanish();
    } else if (this.mode === "chase") {
      this.grace -= dt;
      this.climbCooldown = Math.max(0, this.climbCooldown - dt);

      // Record a breadcrumb trail. Following it makes the entity pass through
      // the same doorways the player did without needing a navmesh.
      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = 0.14;
        const last = this.trail[this.trail.length - 1];
        if (!last || last.distanceToSquared(playerFeet) > 0.12) {
          this.trail.push(playerFeet.clone());
          if (this.trail.length > 110) this.trail.shift();
        }
      }

      while (this.trail.length > 1 && this.group.position.distanceTo(this.trail[0]) < 0.55) {
        this.trail.shift();
      }

      if (this.grace <= 0) {
        let target = this.trail[0];
        if (!target) target = playerFeet;
        const tdx = target.x - this.group.position.x;
        const tdz = target.z - this.group.position.z;
        const tdist = Math.hypot(tdx, tdz);
        const dy = target.y - this.group.position.y;

        // Climbing between floors: a short static lurch, then it is upstairs.
        if (Math.abs(dy) > 1.0 && this.climbCooldown <= 0) {
          this.climbCooldown = 2.2;
          if (this.onClimb) this.onClimb(dy > 0 ? "up" : "down");
          this.group.position.set(target.x, target.y, target.z);
          this.trail.length = 0;
          this.grace = 0.7;
        } else if (tdist > 0.04) {
          const playerDistance = Math.hypot(horizontal, vertical);
          let speed = playerDistance > 15 ? 5.8 : playerDistance > 7 ? 4.85 : 4.15;
          if (playerDistance < 2.6) speed = 3.9;
          const step = Math.min(tdist, speed * dt);
          this.group.position.x += (tdx / tdist) * step;
          this.group.position.z += (tdz / tdist) * step;
          this.group.position.y = damp(this.group.position.y, target.y, 10, dt);
          this.group.rotation.y = Math.atan2(tdx, tdz);
        }

        // When it is very close it stops pretending to walk.
        if (horizontal < 3.2 && vertical < 1.8) {
          this.lookAt(playerFeet);
        }
      } else {
        this.lookAt(playerFeet);
      }

      // Camera shake scaled by proximity and a low laugh-like pulse.
      const proximity = clamp(1 - distance / 17, 0, 1);
      this.staticMaterial.uniforms.uIntensity.value = 0.9 + proximity * 1.1;
      if (horizontal < 1.2 && vertical < 1.7 && !this.caught && this.grace <= 0) {
        this.caught = true;
        if (this.onCatch) this.onCatch();
      }
    } else {
      this.lookAt(playerFeet);
    }

    // Report audio values.
    const prox = clamp(1 - distance / 18, 0, 1);
    let pan = 0;
    if (audio && player) {
      const right = this.tmp.set(1, 0, 0).applyQuaternion(player.camera.quaternion);
      const dirX = dx / Math.max(0.001, horizontal);
      const dirZ = dz / Math.max(0.001, horizontal);
      pan = clamp(right.x * dirX + right.z * dirZ, -1, 1) * 0.9;
    }

    return { caught: this.caught, distance, proximity: prox, pan, horizontal, vertical };
  }

  /* ------------------------------------------------------------------ */
  /* State queries                                                       */
  /* ------------------------------------------------------------------ */

  get position() {
    return this.group.position;
  }

  setWindowLight(on, intensity = 2.4) {
    if (this.light) this.light.intensity = on ? intensity : 0;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}

let glowTexture = null;
function makeGlowTexture() {
  if (glowTexture) return glowTexture;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,120,90,1)");
  gradient.addColorStop(0.25, "rgba(255,58,32,0.55)");
  gradient.addColorStop(0.6, "rgba(190,26,16,0.16)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}
