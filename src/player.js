import * as THREE from "three";
import { clamp, damp } from "./utils.js";

const GROUND_Y = 0.06;
const EYE_HEIGHT = 1.66;
const WALK_SPEED = 2.45;
const RUN_SPEED = 4.55;
const ACCEL = 15.5;
const DECEL = 13.0;

const FORWARD = new THREE.Vector3();
const RIGHT = new THREE.Vector3();
const WISH = new THREE.Vector3();

export class Player {
  constructor(camera, world, options = {}) {
    this.camera = camera;
    this.world = world;
    this.canvas = options.canvas ?? document.getElementById("scene");
    this.position = world.spawn.clone();
    this.position.y = GROUND_Y;
    this.level = "ground";
    this.yaw = 0.0;
    this.pitch = -0.025;
    this.velocity = new THREE.Vector2(0, 0);
    this.keys = new Set();
    this.enabled = false;
    this.movementLocked = false;
    this.lookLocked = false;
    this.allowUnlocked = new URLSearchParams(window.location.search).has("nolock");
    this.dragging = false;
    this.radius = 0.27;
    this.eyeHeight = EYE_HEIGHT;
    this.sensitivity = 0.00215;
    this.sprint = false;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.stepDistance = 0;
    this.shake = 0;
    this.shakeTime = 0;
    this.time = 0;
    this.flashlightOn = true;
    this.flashlightPower = 1;
    this.flashlightInstability = 0;
    this.flashlightNoise = 0;
    this.onFootstep = null;
    this.onFlashlight = null;
    this.onLockChange = null;
    this.floor = GROUND_Y;
    this.distanceWalked = 0;
    this.landingPulse = 0;

    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    this.camera.position.set(this.position.x, this.floor + this.eyeHeight, this.position.z);

    this.buildFlashlight();
    this.bindEvents();
  }

  /* ------------------------------------------------------------------ */
  /* Setup                                                               */
  /* ------------------------------------------------------------------ */

  buildFlashlight() {
    const spot = new THREE.SpotLight(0xffd6a2, 34, 28, 0.54, 0.82, 1.2);
    spot.name = "flashlight";
    spot.position.set(0.18, -0.12, 0.02);
    spot.target.position.set(0.06, -0.08, -1.0);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.camera.near = 0.12;
    spot.shadow.camera.far = 24;
    spot.shadow.bias = -0.0005;
    spot.shadow.normalBias = 0.026;
    spot.shadow.radius = 2.4;
    this.camera.add(spot, spot.target);
    this.flashlight = spot;

    // A faint warm spill so the lamp never leaves the hands in total black.
    const spill = new THREE.PointLight(0xffc58b, 0.38, 2.6, 2);
    spill.position.set(0.1, -0.2, 0.1);
    this.camera.add(spill);
    this.spill = spill;

    if (this.world.flashlightVolume) {
      const cone = this.world.flashlightVolume;
      cone.position.set(0.16, -0.13, -0.05);
      cone.rotation.set(0, 0, 0);
      this.camera.add(cone);
    }
  }

  bindEvents() {
    this.onKeyDown = (event) => {
      if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
        this.sprint = true;
        return;
      }
      if (event.code === "KeyW" || event.code === "KeyA" || event.code === "KeyS" || event.code === "KeyD") {
        this.keys.add(event.code);
      }
      if (event.code === "KeyF" && !event.repeat) {
        this.toggleFlashlight();
      }
    };
    this.onKeyUp = (event) => {
      if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
        this.sprint = false;
        return;
      }
      this.keys.delete(event.code);
    };
    this.onMouseMove = (event) => {
      if (!this.enabled || this.lookLocked) return;
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && !(this.allowUnlocked && this.dragging)) return;
      const dx = event.movementX || 0;
      const dy = event.movementY || 0;
      this.yaw -= dx * this.sensitivity;
      this.pitch -= dy * this.sensitivity;
      this.pitch = clamp(this.pitch, -1.42, 1.42);
    };
    this.onMouseDown = (event) => {
      if (event.button === 0 && this.allowUnlocked && event.target === this.canvas) {
        this.dragging = true;
      }
    };
    this.onMouseUp = () => {
      this.dragging = false;
    };
    this.onLock = () => {
      if (this.onLockChange) this.onLockChange(this.isLocked());
    };
    this.onBlur = () => {
      this.keys.clear();
      this.sprint = false;
    };

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("pointerlockchange", this.onLock);
  }

  /* ------------------------------------------------------------------ */
  /* Pointer lock                                                        */
  /* ------------------------------------------------------------------ */

  requestLock() {
    if (this.allowUnlocked) return;
    if (document.pointerLockElement === this.canvas) return;
    try {
      const promise = this.canvas.requestPointerLock({ unadjustedMovement: true });
      if (promise && typeof promise.catch === "function") {
        promise.catch(() => {
          this.allowUnlocked = true;
          try {
            const retry = this.canvas.requestPointerLock();
            if (retry && typeof retry.catch === "function") retry.catch(() => {});
          } catch {
            // Pointer lock refused; drag-look stays available.
          }
        });
      }
    } catch {
      this.allowUnlocked = true;
    }
  }

  releaseLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  isLocked() {
    return document.pointerLockElement === this.canvas;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.sprint = false;
      this.velocity.set(0, 0);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Teleports and bounds                                                */
  /* ------------------------------------------------------------------ */

  setLevel(level) {
    this.level = level;
    this.floor = level === "basement" ? this.world.basementY : GROUND_Y;
    this.position.y = this.floor;
  }

  teleport(x, z, level, yaw = null) {
    this.setLevel(level);
    this.position.x = x;
    this.position.z = z;
    this.velocity.set(0, 0);
    this.bobPhase = 0;
    this.stepDistance = 0;
    if (yaw !== null) this.yaw = yaw;
    this.landingPulse = 1;
    this.applyCamera(0, 0, 0);
  }

  respawn(x, z, level, yaw = 0, pitch = 0) {
    this.teleport(x, z, level, yaw);
    this.pitch = pitch;
    this.applyCamera(0, 0, 0);
  }

  getEyePosition(target = new THREE.Vector3()) {
    return target.set(this.position.x, this.floor + this.eyeHeight, this.position.z);
  }

  getForward(target = new THREE.Vector3()) {
    this.camera.getWorldDirection(target);
    return target;
  }

  getFlatForward(target = new THREE.Vector3()) {
    FORWARD.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return target.copy(FORWARD);
  }

  /* ------------------------------------------------------------------ */
  /* Flashlight                                                          */
  /* ------------------------------------------------------------------ */

  toggleFlashlight() {
    if (!this.enabled) return;
    this.flashlightOn = !this.flashlightOn;
    if (this.onFlashlight) this.onFlashlight(this.flashlightOn);
  }

  setFlashlightInstability(value) {
    this.flashlightInstability = clamp(value, 0, 1);
  }

  addShake(amount) {
    this.shake = Math.max(this.shake, amount);
  }

  /* ------------------------------------------------------------------ */
  /* Collision                                                           */
  /* ------------------------------------------------------------------ */

  resolveAxis(axis, delta) {
    if (delta === 0) return;
    this.position[axis] += delta;
    const r = this.radius;
    const colliders = this.world.colliders;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.enabled || c.level !== this.level) continue;
      if (
        this.position.x + r <= c.minX ||
        this.position.x - r >= c.maxX ||
        this.position.z + r <= c.minZ ||
        this.position.z - r >= c.maxZ
      ) {
        continue;
      }
      if (axis === "x") {
        if (delta > 0) this.position.x = c.minX - r;
        else this.position.x = c.maxX + r;
      } else {
        if (delta > 0) this.position.z = c.minZ - r;
        else this.position.z = c.maxZ + r;
      }
    }
  }

  applyCamera(speedRatio, swayX, swayZ) {
    const bob = Math.sin(this.bobPhase * 2) * 0.022 * this.bobAmount * (0.6 + speedRatio * 0.7);
    const sway = Math.cos(this.bobPhase) * 0.018 * this.bobAmount;

    this.shakeTime += 0.016;
    const shake = this.shake * this.shake;
    const sx = (Math.sin(this.shakeTime * 71.0) + Math.sin(this.shakeTime * 39.0) * 0.6) * 0.012 * shake;
    const sy = (Math.cos(this.shakeTime * 57.0) + Math.sin(this.shakeTime * 91.0) * 0.5) * 0.01 * shake;
    const sr = Math.sin(this.shakeTime * 47.0) * 0.014 * shake;

    this.camera.position.set(
      this.position.x + sway + swayX + sx,
      this.floor + this.eyeHeight + bob + sy,
      this.position.z + swayZ,
    );
    this.camera.rotation.set(this.pitch + sy * 0.5, this.yaw + sx * 0.4, sr + sway * 0.2);
  }

  /* ------------------------------------------------------------------ */
  /* Update                                                              */
  /* ------------------------------------------------------------------ */

  update(dt) {
    this.time += dt;
    const locked = this.isLocked() || this.allowUnlocked;
    const canMove = this.enabled && locked && !this.movementLocked;

    let ix = 0;
    let iz = 0;
    if (canMove) {
      if (this.keys.has("KeyW")) iz += 1;
      if (this.keys.has("KeyS")) iz -= 1;
      if (this.keys.has("KeyD")) ix += 1;
      if (this.keys.has("KeyA")) ix -= 1;
    }

    const moving = ix !== 0 || iz !== 0;
    const running = moving && this.sprint && iz > 0;

    FORWARD.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    RIGHT.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    WISH.set(0, 0, 0).addScaledVector(FORWARD, iz).addScaledVector(RIGHT, ix);
    if (WISH.lengthSq() > 1) WISH.normalize();

    const targetSpeed = running ? RUN_SPEED : WALK_SPEED;
    const targetVX = WISH.x * targetSpeed;
    const targetVZ = WISH.z * targetSpeed;
    const rate = moving ? ACCEL : DECEL;
    this.velocity.x = damp(this.velocity.x, targetVX, rate, dt);
    this.velocity.y = damp(this.velocity.y, targetVZ, rate, dt);
    if (Math.abs(this.velocity.x) < 0.005) this.velocity.x = 0;
    if (Math.abs(this.velocity.y) < 0.005) this.velocity.y = 0;

    if (this.enabled && locked) {
      const dx = this.velocity.x * dt;
      const dz = this.velocity.y * dt;
      this.resolveAxis("x", dx);
      this.resolveAxis("z", dz);
    }

    // Keep within the playable slice of mountain in case a boundary is missed.
    this.position.x = clamp(this.position.x, -29.2, 29.2);
    this.position.z = clamp(this.position.z, -19.2, 35.2);

    const speed = Math.hypot(this.velocity.x, this.velocity.y);
    const speedRatio = clamp(speed / RUN_SPEED, 0, 1);
    if (speed > 0.15) {
      this.distanceWalked += speed * dt;
      this.bobAmount = damp(this.bobAmount, clamp(speed / WALK_SPEED, 0, 1.3), 8, dt);
      this.bobPhase += dt * (6.2 + speedRatio * 6.8);
      this.stepDistance += speed * dt;
      const stride = running ? 1.75 : 1.28;
      if (this.stepDistance >= stride) {
        this.stepDistance = 0;
        if (this.onFootstep) this.onFootstep(running, this.level);
      }
    } else {
      this.bobAmount = damp(this.bobAmount, 0, 7, dt);
    }

    // Smoothly settle onto this level's floor (teleports set it directly).
    const targetFloor = this.level === "basement" ? this.world.basementY : GROUND_Y;
    this.floor = damp(this.floor, targetFloor, 16, dt);
    this.position.y = this.floor;

    // FOV expands a touch at a run.
    const targetFov = running ? 74 : 68;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = damp(this.camera.fov, targetFov, 3.4, dt);
      this.camera.updateProjectionMatrix();
    }

    // Flashlight life.
    this.flashlightNoise = damp(
      this.flashlightNoise,
      Math.random() < 0.08 ? Math.random() : 0.12,
      8,
      dt,
    );
    const instability = this.flashlightInstability;
    const flicker =
      1 - instability * clamp(this.flashlightNoise * 0.8 + Math.abs(Math.sin(this.time * 57)) * 0.15, 0, 0.85);
    const power = this.flashlightOn ? clamp(this.flashlightPower * flicker, 0, 1.2) : 0;
    if (this.flashlight) {
      this.flashlight.intensity = 34 * power;
      this.flashlight.visible = power > 0.015;
    }
    if (this.spill) this.spill.intensity = 0.38 * power;
    if (this.world.flashlightVolume) {
      this.world.flashlightVolume.visible = power > 0.015;
    }

    this.shake = Math.max(0, this.shake - dt * 1.4);
    this.shakeTime += dt;

    this.applyCamera(speedRatio, 0, 0);
  }

  dispose() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("pointerlockchange", this.onLock);
  }
}
