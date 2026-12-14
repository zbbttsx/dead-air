import * as THREE from "three";
import { clamp } from "./utils.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);

const HOLD_TIMES = {
  entrance: 1.65,
  breaker: 1.15,
  master: 1.7,
};

const TOTAL_DOCUMENTS = 6;

const AREA_LABELS = {
  exterior: "EXTERIOR / 冰原",
  lobby: "LOBBY / 接待厅",
  corridor: "CENTRAL CORRIDOR / 中央走廊",
  generator: "GENERATOR / 发电机房",
  break: "BREAK ROOM / 休息室",
  control: "CONTROL ROOM / 控制室",
  basement: "TRANSMITTER VAULT / 发射机室",
};

export class Game {
  constructor({ world, player, entity, audio, ui, camera, post }) {
    this.world = world;
    this.player = player;
    this.entity = entity;
    this.audio = audio;
    this.ui = ui;
    this.camera = camera;
    this.post = post;

    this.state = "title";
    this.time = 0;
    this.titleTime = 0;
    this.elapsed = 0;
    this.timeSinceStart = 0;
    this.lockGrace = 0;
    this.deaths = 0;
    this.docsFound = new Set();
    this.timers = [];
    this.area = "";
    this.activePoint = null;
    this.eDown = false;
    this.ePressed = false;
    this.hold = { active: false, time: 0, completed: false };
    this.tuning = { holding: false, progress: 0 };
    this.chase = { active: false, upstairs: false, started: false };
    this.flags = {
      intro: false,
      entranceHint: false,
      corridorScare: false,
      basementScare: false,
      windowScare: false,
      controlAmbient: false,
      lobbyAmbient: false,
      chaseLobbyBark: false,
      chaseUpstairsBark: false,
      outsideWarning: false,
    };
    this.progress = {
      entranceOpened: false,
      power: false,
      tuned: false,
      feedCut: false,
      escaped: false,
    };
    this.dying = false;
    this.timeUpdateAccum = 0;

    this.player.onFootstep = (running, level) => this.onFootstep(running, level);
    this.player.onFlashlight = (on) => this.onFlashlight(on);
    this.player.onLockChange = (locked) => this.onLockChange(locked);

    this.entity.onCatch = () => this.die();
    this.entity.onClimb = (direction) => this.onEntityClimb(direction);

    this.bindUI();
    this.bindEvents();
    document.body.classList.remove("playing");
  }

  /* ------------------------------------------------------------------ */
  /* UI and input                                                        */
  /* ------------------------------------------------------------------ */

  bindUI() {
    const on = (id, event, handler) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(event, handler);
    };
    on("start-button", "click", () => this.start());
    on("resume-button", "click", () => this.resume());
    on("restart-button", "click", () => window.location.reload());
    on("quit-button", "click", () => window.location.reload());
    on("retry-button", "click", () => this.retry());
    on("death-menu-button", "click", () => window.location.reload());
    on("ending-restart-button", "click", () => window.location.reload());
    on("ending-menu-button", "click", () => window.location.reload());
    on("close-document", "click", () => this.closeDocument());
    on("mute-button", "click", () => this.toggleMute());
    on("quality-button", "click", () => this.toggleQuality());

    this.canvas = document.getElementById("scene");
    this.canvas?.addEventListener("click", () => {
      if (this.state === "playing" && !this.player.isLocked()) this.player.requestLock();
    });
  }

  bindEvents() {
    this.onKeyDown = (event) => {
      if (event.code === "KeyE" && !event.repeat) {
        if (this.state === "document") {
          event.preventDefault();
          this.closeDocument();
          return;
        }
        if (this.state === "playing") {
          this.eDown = true;
          this.ePressed = true;
        }
      }
      if (event.code === "Escape") {
        if (this.state === "playing") {
          event.preventDefault();
          this.pause();
        }
        return;
      }
    };
    this.onKeyUp = (event) => {
      if (event.code === "KeyE") {
        this.eDown = false;
        this.ePressed = false;
        if (this.hold.active) {
          this.hold.active = false;
          this.hold.time = 0;
          this.ui.stopHolding();
        }
        if (this.tuning.holding) this.endTuningHold();
      }
    };
    this.onVisibility = () => {
      if (document.hidden && this.state === "playing") this.pause();
    };
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                           */
  /* ------------------------------------------------------------------ */

  showTitle() {
    this.state = "title";
    this.titleTime = 0;
    this.player.setEnabled(false);
    this.entity.vanish();
    this.ui.showTitle();
    this.ui.setSignal(1);
    this.world.update(0, this.camera);
  }

  async start() {
    if (this.state !== "title") return;
    this.state = "starting";
    this.player.setEnabled(false);
    this.player.requestLock();
    try {
      await this.audio.init();
      this.audio.start();
    } catch (err) {
      console.warn("[dead-air] audio unavailable", err);
    }

    this.resetWorldToStart();
    this.player.respawn(this.world.spawn.x, this.world.spawn.z, "ground", 0, -0.02);
    this.player.setEnabled(true);
    this.player.movementLocked = false;
    this.player.flashlightOn = true;
    this.player.setFlashlightInstability(0);

    this.elapsed = 0;
    this.lockGrace = 1.1;
    this.state = "playing";
    this.ui.enterGame();
    this.ui.clearSubtitles();
    this.ui.setFlashlight(true);
    this.ui.setArea(AREA_LABELS.exterior);
    this.area = "exterior";
    this.ui.setObjective("前往中继站", "沿着红色引导灯，找到入口。");
    this.ui.setSignal(2);
    this.ui.setTime(0);
    this.audio.setScene("exterior");
    this.audio.setPower(false);
    this.audio.setEmergency(false);
    this.audio.setChase(false);
    this.audio.setEntity(0, 0);
    this.audio.setTension(0.08);
    this.player.requestLock();

    this.flags.intro = true;
    this.schedule(1.4, () => {
      this.ui.say("03:17。暴风雪比预报早到了六个小时。", { speaker: "值班记录 / 你", duration: 4.8 });
    });
    this.schedule(6.8, () => {
      this.ui.say("最后一班岗。接替的人不会来了。", { speaker: "值班记录 / 你", duration: 4.2 });
    });
  }

  resetWorldToStart() {
    this.progress = {
      entranceOpened: false,
      power: false,
      tuned: false,
      feedCut: false,
      escaped: false,
    };
    this.tuning = { holding: false, progress: 0 };
    this.chase = { active: false, upstairs: false, started: false };
    this.docsFound = new Set();
    this.deaths = 0;
    this.timers.length = 0;
    this.flags = {
      intro: false,
      entranceHint: false,
      corridorScare: false,
      basementScare: false,
      windowScare: false,
      controlAmbient: false,
      lobbyAmbient: false,
      chaseLobbyBark: false,
      chaseUpstairsBark: false,
      outsideWarning: false,
    };
    this.entity.vanish();
    this.world.setPower(false);
    this.world.setEmergency(false);
    this.world.openEntrance(false);
    this.world.setTuning(false, 0);
    this.world.setWindowApparition(false);
    this.world.feedCut = false;
    this.world.masterLeverTarget = 0.8;
    if (this.world.masterLever) this.world.masterLever.rotation.z = 0.8;
    if (this.world.runScrawl) this.world.runScrawl.visible = false;
    this.world.setBasementRedEmergency(false);
  }

  pause() {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.player.setEnabled(false);
    this.cancelHold();
    this.ui.setPause(true);
    this.audio.setChase(this.chase.active);
  }

  resume() {
    if (this.state !== "paused") return;
    this.ui.setPause(false);
    this.state = "playing";
    this.player.setEnabled(true);
    this.player.movementLocked = false;
    this.lockGrace = 0.7;
    this.player.requestLock();
  }

  onLockChange(locked) {
    if (locked) return;
    if (this.state === "playing") {
      this.pause();
    } else if (this.state === "document") {
      this.closeDocument(true);
      this.pause();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Timers                                                              */
  /* ------------------------------------------------------------------ */

  schedule(delay, fn) {
    this.timers.push({ t: delay, fn });
  }

  updateTimers(dt) {
    if (this.timers.length === 0) return;
    const ready = [];
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const timer = this.timers[i];
      timer.t -= dt;
      if (timer.t <= 0) {
        ready.push(timer.fn);
        this.timers.splice(i, 1);
      }
    }
    for (const fn of ready.reverse()) fn();
  }

  /* ------------------------------------------------------------------ */
  /* Per-frame                                                           */
  /* ------------------------------------------------------------------ */

  update(dt) {
    this.time += dt;

    if (this.state === "title") {
      this.updateTitleCamera(dt);
      return;
    }

    if (this.state === "ending") {
      this.updateTimers(dt);
      return;
    }

    if (this.state === "paused" || this.state === "document" || this.state === "dead") {
      return;
    }

    if (this.state === "transition") {
      this.updateTimers(dt);
      this.player.update(dt);
      this.entity.update(dt, this.player, this.audio);
      return;
    }

    if (this.state === "dying") {
      this.updateTimers(dt);
      this.player.update(dt);
      this.entity.update(dt, this.player, this.audio);
      this.audio.setTension(1);
      return;
    }

    if (this.state !== "playing") return;

    this.elapsed += dt;
    this.lockGrace -= dt;
    if (this.lockGrace <= 0 && this.player.enabled && !this.player.isLocked() && !this.player.allowUnlocked && !this.tuning.holding) {
      this.pause();
      return;
    }

    this.updateTimers(dt);
    this.player.update(dt);
    this.updateArea();
    this.updateInteraction(dt);
    this.updateEntity(dt);
    if (this.state !== "playing") return;
    this.updateChase(dt);
    this.updateScripted();

    this.timeUpdateAccum += dt;
    if (this.timeUpdateAccum > 0.22) {
      this.timeUpdateAccum = 0;
      this.ui.setTime(this.elapsed);
    }
  }

  updateTitleCamera(dt) {
    this.titleTime += dt;
    const t = this.titleTime;
    const x = 12.4 + Math.sin(t * 0.055) * 2.6;
    const z = 24.5 + Math.cos(t * 0.043) * 2.1;
    const y = 2.4 + Math.sin(t * 0.08) * 0.22;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(-1.2, 2.45, 5.5);
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
  }

  /* ------------------------------------------------------------------ */
  /* Areas and atmosphere                                                */
  /* ------------------------------------------------------------------ */

  updateArea() {
    let area;
    if (this.player.level === "basement") {
      area = "basement";
    } else if (this.player.position.z > 14.15) {
      area = "exterior";
    } else if (this.player.position.z > 8.0) {
      area = "lobby";
    } else if (this.player.position.z > -7.0) {
      if (this.player.position.x < -1.5) area = "break";
      else if (this.player.position.x > 1.5) area = "generator";
      else area = "corridor";
    } else {
      area = "control";
    }

    if (area !== this.area) {
      this.area = area;
      this.ui.setArea(AREA_LABELS[area] ?? AREA_LABELS.corridor);
      this.audio.setScene(area === "basement" ? "basement" : area === "exterior" ? "exterior" : "interior");
      this.onAreaEntered(area);
    }
  }

  onAreaEntered(area) {
    if (area === "lobby" && !this.flags.lobbyAmbient) {
      this.flags.lobbyAmbient = true;
      this.schedule(0.8, () => {
        this.ui.say("暖气早就停了。可地板是湿的——有人刚从外面进来。", { duration: 5 });
      });
    }
    if (area === "control" && !this.flags.controlAmbient) {
      this.flags.controlAmbient = true;
      this.schedule(0.7, () => {
        this.ui.say("全部设备都停在 03:17。包括那台没有接电的发射机。", { duration: 5 });
      });
    }
    if (area === "exterior" && this.progress.entranceOpened && !this.progress.feedCut && !this.flags.outsideWarning) {
      this.flags.outsideWarning = true;
      this.schedule(1.0, () => {
        this.ui.say("现在还不能走。发射机还在说话。", { duration: 3.6 });
      });
    }
    if (area === "lobby" && this.chase.active && !this.flags.chaseLobbyBark) {
      this.flags.chaseLobbyBark = true;
      this.ui.say("门就在前面。别回头。", { speaker: "你", duration: 2.8, priority: true });
    }
  }

  updateScripted() {
    // A silhouette in the corridor once the lights come on.
    if (
      this.progress.power &&
      !this.flags.corridorScare &&
      this.player.level === "ground" &&
      this.player.position.z < 7.4 &&
      this.player.position.z > -6.4 &&
      Math.abs(this.player.position.x) < 1.55 &&
      !this.entity.group.visible
    ) {
      this.flags.corridorScare = true;
      this.entity.setApparition(V(0, 0, -6.55), this.player.getEyePosition(), 2.5);
      this.world.flicker(1.2, 0.9);
      this.audio.scare(0.6);
      this.audio.announcerVoice("whisper");
      this.ui.glitch(0.3);
      this.post?.setGlitch(0.28);
      this.schedule(0.65, () => {
        this.ui.say("走廊尽头站着一个人。它没有脸——只有一圈生锈的金属格栅。", {
          duration: 4.6,
          priority: true,
        });
      });
      this.schedule(2.6, () => {
        if (this.entity.mode === "cameo") this.entity.vanish();
      });
    }

    // Something moves behind the transmitter when you enter the vault.
    if (
      this.player.level === "basement" &&
      !this.flags.basementScare &&
      this.player.position.x < 4.0 &&
      !this.progress.feedCut
    ) {
      this.flags.basementScare = true;
      this.schedule(1.0, () => {
        if (this.progress.feedCut) return;
        this.entity.setApparition(V(-5.5, this.world.basementY, 6.15), this.player.getEyePosition(), 2.2);
        this.world.flicker(0.7, 0.6);
        this.audio.announcerVoice("whisper");
        this.schedule(1.3, () => {
          this.ui.say("发射机后面有东西。它刚才动了。", { duration: 3.8 });
        });
        this.schedule(2.3, () => {
          if (this.entity.mode === "cameo") this.entity.vanish();
        });
      });
    }
  }

  updateEntity(dt) {
    if (!this.entity.group.visible) {
      this.audio.setEntity(0, 0);
      if (!this.chase.active) this.player.setFlashlightInstability(0);
      return;
    }

    const info = this.entity.update(dt, this.player, this.audio);
    this.audio.setEntity(info.proximity, info.pan);

    if (this.entity.mode === "chase" && this.chase.active) {
      this.audio.setTension(0.6 + info.proximity * 0.4);
      this.player.setFlashlightInstability(0.25 + info.proximity * 0.75);
      if (info.proximity > 0.55 && Math.random() < dt * 0.4) {
        this.post?.setGlitch(0.2);
      }
    } else {
      this.audio.setTension(0.22 + info.proximity * 0.2);
      this.player.setFlashlightInstability(info.proximity * 0.25);
    }

    if (info.caught && this.state === "playing") {
      this.die();
    }
  }

  updateChase(dt) {
    if (!this.chase.active) return;

    if (this.player.level === "ground" && this.player.position.z > 15.1) {
      this.finishEnding();
      return;
    }

    if (this.player.level === "ground" && !this.chase.upstairs) {
      this.chase.upstairs = true;
      this.ui.setObjective("离开中继站", "穿过大厅，冲出舱门。不要停。");
      this.ui.setSignal(5);
      this.audio.setScene("interior");
      this.ui.say("它跟着你上来了。", { speaker: "你", duration: 2.4, priority: true });
      this.schedule(0.9, () => {
        this.audio.announcerVoice("scream");
        this.audio.scare(0.7);
      });
    }

    if (this.area === "lobby" && !this.flags.chaseLobbyBark) {
      this.flags.chaseLobbyBark = true;
      this.ui.say("门就在前面。别回头。", { speaker: "你", duration: 2.8, priority: true });
    }
  }

  onEntityClimb(direction) {
    this.audio.scare(0.95);
    this.audio.announcerVoice("scream");
    this.player.addShake(1.1);
    this.ui.glitch(0.5);
    this.post?.setGlitch(0.45);
    this.ui.say(direction === "up" ? "它上来了。" : "它下来了。", {
      speaker: "你",
      duration: 2,
      priority: true,
    });
  }

  /* ------------------------------------------------------------------ */
  /* Interaction                                                         */
  /* ------------------------------------------------------------------ */

  findPoint() {
    const eye = this.player.getEyePosition();
    const forward = this.player.getForward(this._tmpForward ?? (this._tmpForward = new THREE.Vector3()));
    forward.y = 0;
    forward.normalize();
    const dx = (p) => p.x - this.player.position.x;
    const dz = (p) => p.z - this.player.position.z;
    let best = null;
    let bestScore = -Infinity;

    for (const id in this.world.points) {
      const point = this.world.points[id];
      if (point.level !== this.player.level) continue;
      if (!this.isPointAvailable(point)) continue;
      const distance = eye.distanceTo(point.position);
      if (distance > point.radius) continue;
      const length = Math.hypot(dx(point.position), dz(point.position));
      if (length < 0.05) continue;
      const dot = (dx(point.position) / length) * forward.x + (dz(point.position) / length) * forward.z;
      if (dot < 0.08) continue;
      const score = dot * 1.8 + (1 - distance / point.radius) * 0.9;
      if (score > bestScore) {
        bestScore = score;
        best = point;
      }
    }
    return best;
  }

  isPointAvailable(point) {
    switch (point.type) {
      case "entrance":
        return !this.progress.entranceOpened;
      case "exit":
        return this.progress.feedCut;
      case "breaker":
        return !this.progress.power;
      case "radio":
        return this.progress.power && !this.progress.tuned;
      case "hatch":
        return this.progress.tuned && !this.progress.feedCut;
      case "master":
        return this.player.level === "basement" && this.progress.tuned && !this.progress.feedCut;
      case "ladder-up":
        return this.player.level === "basement";
      case "document":
        return true;
      default:
        return false;
    }
  }

  updateInteraction(dt) {
    if (this.state !== "playing") {
      this.ui.setInteraction(null);
      this.ePressed = false;
      return;
    }

    const point = this.findPoint();
    if (!point) {
      if (this.activePoint) {
        this.activePoint = null;
        this.cancelHold();
        this.ui.setInteraction(null);
      }
      this.ePressed = false;
      return;
    }

    if (!this.activePoint || this.activePoint.id !== point.id) {
      this.cancelHold();
      this.activePoint = point;
      this.ui.setInteraction(point, null);
    }

    if (point.type === "radio") {
      if (this.eDown && !this.progress.tuned) {
        if (!this.tuning.holding) this.beginTuningHold();
        this.advanceTuning(dt);
        if (this.state === "playing") this.ui.setInteraction(point, this.tuning.progress / 100);
      } else {
        if (this.tuning.holding) this.endTuningHold();
        this.ui.setInteraction(point, null);
      }
      this.ePressed = false;
      return;
    }

    const holdTime = HOLD_TIMES[point.type];
    if (holdTime) {
      if (this.eDown) {
        this.hold.active = true;
        this.hold.time += dt;
        this.ui.setInteraction(point, this.hold.time / holdTime);
        this.ui.setHolding(this.hold.time / holdTime);
        if (this.hold.time >= holdTime) {
          this.hold.time = 0;
          this.hold.active = false;
          this.ePressed = false;
          this.completePoint(point);
          return;
        }
      } else if (this.hold.active) {
        this.cancelHold();
        this.ui.setInteraction(point, null);
      }
    } else {
      this.ui.setInteraction(point, null);
      if (this.ePressed) {
        this.ePressed = false;
        this.completePoint(point);
        return;
      }
    }
    this.ePressed = false;
  }

  cancelHold() {
    this.hold.active = false;
    this.hold.time = 0;
    this.ui.stopHolding();
    if (this.tuning.holding) this.endTuningHold();
  }

  completePoint(point) {
    switch (point.type) {
      case "entrance":
        this.openEntrance();
        break;
      case "breaker":
        this.turnPowerOn();
        break;
      case "master":
        this.cutMasterFeed();
        break;
      case "hatch":
        this.descendToBasement();
        break;
      case "ladder-up":
        this.climbToGround();
        break;
      case "exit":
        this.finishEnding();
        break;
      case "document":
        this.openDocument(point.documentId);
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Story actions                                                       */
  /* ------------------------------------------------------------------ */

  openEntrance() {
    this.progress.entranceOpened = true;
    this.world.openEntrance(true);
    this.audio.door();
    this.player.addShake(0.45);
    this.ui.setInteraction(null);
    this.ui.setObjective("恢复中继站供电", "进入站内，在发电机房合上主断路器。");
    this.ui.setSignal(2);
    this.schedule(1.4, () => {
      this.ui.say("里面比外面更冷。", { speaker: "你", duration: 3.4 });
    });
    this.schedule(5.0, () => {
      this.ui.say("中继站的灯还亮着。有人比你早到。", { speaker: "你", duration: 4 });
    });
  }

  turnPowerOn() {
    this.progress.power = true;
    this.world.setPower(true);
    this.world.flicker(1.4, 0.85);
    this.audio.breaker();
    this.audio.powerOnSwell();
    this.audio.setPower(true);
    this.player.addShake(0.55);
    this.ui.flash(0.25, 0.18);
    this.ui.setInteraction(null);
    this.ui.setObjective("调谐紧急频段 74.13 MHz", "回到控制室，用主控台扫描并锁定紧急波段。");
    this.ui.setSignal(3);
    this.schedule(0.9, () => {
      this.ui.say("继电器闭合。整栋楼的灯一盏盏亮了起来。", { speaker: "你", duration: 4.2 });
    });
    this.schedule(4.2, () => {
      this.ui.say("……这里是中继站。有人吗？", {
        radio: true,
        speaker: "CH 03 / 未登记载波",
        duration: 5.0,
        priority: true,
      });
    });
  }

  beginTuningHold() {
    this.tuning.holding = true;
    this.player.movementLocked = true;
    this.ui.showTuning(true);
    this.ui.updateTuning(this.world.tuning.frequency, this.tuning.progress);
    this.audio.setTuning(true, this.tuning.progress);
    this.world.setTuning(true, this.tuning.progress);
    this.audio.switchClick();
  }

  endTuningHold() {
    this.tuning.holding = false;
    this.player.movementLocked = false;
    this.ui.showTuning(false);
    this.audio.setTuning(false, this.tuning.progress);
    this.world.setTuning(false, this.tuning.progress);
    this.audio.setScene(this.area === "basement" ? "basement" : this.area === "exterior" ? "exterior" : "interior");
  }

  advanceTuning(dt) {
    this.tuning.progress = clamp(this.tuning.progress + dt * 23, 0, 100);
    this.world.setTuning(true, this.tuning.progress);
    this.audio.setTuning(true, this.tuning.progress);
    this.ui.updateTuning(this.world.tuning.frequency, this.tuning.progress);
    this.world.flicker(dt * 3.5, 0.25);

    if (this.tuning.progress >= 46 && !this.flags.windowScare) {
      this.flags.windowScare = true;
      this.entity.setApparition(V(1.15, 0.02, -15.3), this.player.getEyePosition(), 3.2);
      this.world.setWindowApparition(true, 3.4);
      this.world.flicker(1.4, 0.95);
      this.audio.announcerVoice("whisper");
      this.audio.scare(0.65);
      this.player.addShake(0.25);
      this.ui.glitch(0.4);
      this.post?.setGlitch(0.38);
      this.schedule(1.2, () => {
        this.ui.say("窗外有人。它正把脸贴在玻璃上。", { duration: 4, priority: true });
      });
      this.schedule(3.0, () => {
        this.world.setWindowApparition(false);
        if (this.entity.mode === "cameo") this.entity.vanish();
      });
    }

    if (this.tuning.progress >= 100 && !this.progress.tuned) {
      this.completeTuning();
    }
  }

  completeTuning() {
    this.progress.tuned = true;
    this.tuning.holding = false;
    this.tuning.progress = 100;
    this.player.movementLocked = false;
    this.audio.setTuning(false, 100);
    this.world.setTuning(false, 100);
    this.ui.updateTuning(74.13, 100);
    this.schedule(1.5, () => this.ui.showTuning(false));
    this.audio.tuneLock();
    this.audio.announcerVoice("page");
    this.world.flicker(1.0, 0.7);
    this.player.addShake(0.3);
    this.ui.setInteraction(null);
    this.ui.setObjective("前往发射机室", "机房的地板门已解锁。下去，找到主馈线。");
    this.ui.setSignal(4);

    this.ui.say("……这里是指挥站。请报告你的名字。", {
      radio: true,
      speaker: "CH 03 / 不明载波",
      duration: 5.2,
      priority: true,
    });
    this.schedule(4.8, () => {
      this.ui.say("不用报告。我已经知道了。", {
        radio: true,
        speaker: "CH 03 / 不明载波",
        duration: 4,
        priority: true,
      });
      this.ui.glitch(0.4);
      this.post?.setGlitch(0.32);
    });
    this.schedule(9.0, () => {
      this.ui.say("控制台自己切断了输出。地板下面传来金属摩擦的声音。", {
        speaker: "你",
        duration: 4.4,
      });
    });
  }

  descendToBasement() {
    if (this.state !== "playing") return;
    this.state = "transition";
    this.player.setEnabled(false);
    this.player.movementLocked = false;
    this.ui.setInteraction(null);
    this.ui.setFade(true);
    this.audio.ladder();
    this.schedule(0.55, () => {
      this.player.respawn(this.world.basementSpawn.x, this.world.basementSpawn.z, "basement", Math.PI / 2, -0.08);
      this.audio.setScene("basement");
      this.ui.setArea(AREA_LABELS.basement);
      this.area = "basement";
      this.ui.setObjective("找到主馈线", "穿过隧道，在发射机正面拉动主馈线开关。");
      this.ui.setSignal(3);
      this.schedule(0.35, () => {
        this.ui.setFade(false);
        this.player.setEnabled(true);
        this.state = "playing";
        this.lockGrace = 0.5;
        this.ui.say("下面没有灯。只有发射机还在呼吸。", { speaker: "你", duration: 4.2 });
      });
    });
  }

  climbToGround() {
    if (this.state !== "playing") return;
    this.state = "transition";
    this.player.setEnabled(false);
    this.ui.setFade(true);
    this.audio.ladder();
    this.schedule(0.5, () => {
      this.player.respawn(this.world.upstairsSpawn.x, this.world.upstairsSpawn.z, "ground", Math.PI / 2, -0.03);
      this.entity.grace = Math.max(this.entity.grace, 1.1);
      this.audio.setScene("interior");
      this.ui.setArea(AREA_LABELS.generator);
      this.area = "generator";
      this.ui.setObjective("离开中继站", "穿过大厅，冲出舱门。不要停。");
      this.ui.setSignal(5);
      this.schedule(0.35, () => {
        this.ui.setFade(false);
        this.player.setEnabled(true);
        this.state = "playing";
        this.lockGrace = 0.5;
        this.player.addShake(0.4);
        this.ui.say("它还在下面。", { speaker: "你", duration: 3 });
      });
    });
  }

  cutMasterFeed() {
    this.progress.feedCut = true;
    this.world.cutMasterFeed();
    this.world.setEmergency(true);
    this.world.setBasementRedEmergency(true);
    this.audio.masterFeedCut();
    this.audio.setPower(false);
    this.audio.setEmergency(true);
    this.audio.setChase(true);
    this.player.addShake(1.3);
    this.player.setFlashlightInstability(0.55);
    this.ui.flash(0.5, 0.2);
    this.ui.glitch(0.7);
    this.post?.setGlitch(0.7);
    this.ui.setInteraction(null);
    this.ui.setObjective("逃回地面", "沿原路爬回机房，从大厅出口离开。");
    this.ui.setSignal(1);

    this.ui.say("广播停了。……但脚步声没有。", {
      speaker: "你",
      duration: 3.2,
      priority: true,
    });
    this.schedule(2.7, () => {
      this.ui.say("跑。", { speaker: "你", duration: 1.8, priority: true });
    });

    this.schedule(2.2, () => this.startChase());
  }

  startChase() {
    if (this.state !== "playing" || this.chase.active) return;
    this.chase.active = true;
    this.chase.started = true;
    this.ui.setSignal(5);
    this.entity.startChase(V(-7.5, this.world.basementY, 5.9), 1.8);
    this.entity.lookAt(this.player.getEyePosition());
    this.audio.setChase(true);
    this.audio.scare(1.15);
    this.audio.announcerVoice("scream");
    this.player.addShake(0.9);
    this.ui.glitch(0.5);
    this.post?.setGlitch(0.5);
    this.ui.say("它从发射机后面走了出来。", { duration: 2.4, priority: true });
  }

  /* ------------------------------------------------------------------ */
  /* Documents                                                           */
  /* ------------------------------------------------------------------ */

  openDocument(id) {
    const doc = this.world.documents[id];
    if (!doc || this.state !== "playing") return;
    this.state = "document";
    this.player.setEnabled(false);
    this.player.lookLocked = true;
    this.cancelHold();
    this.docsFound.add(id);
    this.ui.showDocument(doc);
    this.audio.switchClick();
    this.eDown = false;
    this.ePressed = false;
  }

  closeDocument(forcePause = false) {
    if (this.state !== "document") return;
    this.ui.hideDocument();
    this.player.lookLocked = false;
    this.player.setEnabled(true);
    this.state = "playing";
    this.eDown = false;
    this.ePressed = false;
    this.lockGrace = 0.6;
    if (forcePause) this.pause();
  }

  /* ------------------------------------------------------------------ */
  /* Death and ending                                                    */
  /* ------------------------------------------------------------------ */

  die() {
    if (this.state !== "playing" || this.dying) return;
    this.dying = true;
    this.state = "dying";
    this.player.setEnabled(false);
    this.player.movementLocked = true;
    this.player.velocity.set(0, 0);
    this.player.releaseLock();
    this.cancelHold();
    this.ui.setInteraction(null);

    // Face the thing that caught you.
    const head = this.entity.position.clone();
    head.y += 2.0;
    const eye = this.player.getEyePosition();
    const dx = head.x - eye.x;
    const dz = head.z - eye.z;
    const horizontal = Math.hypot(dx, dz);
    this.player.yaw = Math.atan2(-dx, -dz);
    this.player.pitch = Math.atan2(head.y - eye.y, Math.max(0.001, horizontal));
    this.player.addShake(1.6);

    this.entity.mode = "cameo";
    this.entity.cameoTimer = 99;
    this.entity.lookAt(eye);

    this.audio.setChase(false);
    this.audio.scare(1.5);
    this.audio.announcerVoice("scream");
    this.audio.setTension(1);
    this.ui.glitch(0.9);
    this.post?.setGlitch(0.75);
    this.ui.clearSubtitles();

    this.schedule(1.3, () => {
      this.ui.setFade(true);
      this.audio.powerDown();
    });
    this.schedule(2.2, () => {
      this.state = "dead";
      this.deaths += 1;
      this.ui.showDeath(this.stats());
      this.audio.setChase(false);
      this.audio.setEntity(0, 0);
      this.audio.setTension(0);
      this.audio.setTuning(false);
      this.ui.showTuning(false);
    });
  }

  retry() {
    if (this.state !== "dead") return;
    this.dying = false;
    this.ui.hideDeath();
    this.ui.enterGame();
    this.ui.setFade(false);
    this.ui.clearSubtitles();
    this.ui.setFlashlight(true);

    this.entity.vanish();
    this.chase = { active: false, upstairs: false, started: false };
    this.flags.chaseLobbyBark = false;
    this.flags.chaseUpstairsBark = false;
    this.progress.feedCut = false;
    this.progress.tuned = true;
    this.progress.power = true;
    this.progress.entranceOpened = true;

    this.world.feedCut = false;
    this.world.masterLeverTarget = 0.8;
    if (this.world.masterLever) this.world.masterLever.rotation.z = 0.8;
    if (this.world.runScrawl) this.world.runScrawl.visible = false;
    this.world.setBasementRedEmergency(false);
    this.world.setEmergency(false);
    this.world.setPower(true);
    this.world.openEntrance(true);
    this.world.setWindowApparition(false);
    this.world.setTuning(false, 100);

    this.audio.setChase(false);
    this.audio.setEntity(0, 0);
    this.audio.setTension(0.16);
    this.audio.setPower(true);
    this.audio.setEmergency(false);
    this.audio.setTuning(false);
    this.audio.setScene("interior");
    this.audio.start();

    this.player.respawn(4.55, 5.05, "ground", -Math.PI / 2, -0.08);
    this.player.setEnabled(true);
    this.player.movementLocked = false;
    this.player.setFlashlightInstability(0);
    this.player.requestLock();

    this.area = "generator";
    this.ui.setArea(AREA_LABELS.generator);
    this.ui.setObjective("返回发射机室", "从机房的地板门下去，切断主馈线。");
    this.ui.setSignal(4);
    this.ui.setTime(this.elapsed);
    this.state = "playing";
    this.lockGrace = 0.9;
    this.schedule(1.4, () => {
      this.ui.say("你回到了机房。它还在下面等你。", { speaker: "你", duration: 4 });
    });
  }

  finishEnding() {
    if (this.state !== "playing" || this.progress.escaped) return;
    this.progress.escaped = true;
    this.state = "ending";
    this.player.setEnabled(false);
    this.player.releaseLock();
    this.cancelHold();
    this.ui.setInteraction(null);
    this.ui.clearSubtitles();
    this.chase.active = false;
    this.entity.vanish();
    this.audio.setChase(false);
    this.audio.setEntity(0, 0);
    this.audio.setTension(0);
    this.audio.setTuning(false);
    this.ui.showTuning(false);
    this.ui.setFade(true);
    this.player.addShake(0.5);
    this.audio.powerDown();

    this.schedule(1.2, () => {
      this.ui.setFade(false);
      this.audio.setScene("exterior");
      this.ui.showEnding({
        kicker: "TRANSMISSION ENDS / 传输结束",
        title: "白噪",
        copy: [
          "你冲进暴风雪，身后的舱门重重落下。",
          "中继站的灯一盏盏熄灭。频率上只剩下雪的声音——干净、连续、没有尽头。",
          "走到山脊下面时，你的耳机里响了一下。",
          "“……这里是指挥站。”",
          "那是你自己的声音。",
        ],
        epilogue:
          "KESTREL RIDGE RELAY STATION — SIGNAL LOST 03:24:19\n" +
          "LAST CARRIER: 74.13 MHz / SOURCE UNKNOWN",
        stats: `${this.stats()}   ·   FREQUENCY 74.13 MHz   ·   CARRIER LOST`,
      });
    });

    this.audio.announcerVoice("whisper");
    this.post?.setGlitch(0.5);
  }

  stats() {
    const minutes = Math.floor(this.elapsed / 60);
    const seconds = Math.floor(this.elapsed % 60);
    const time = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    return `TIME ${time}   DOCUMENTS ${this.docsFound.size}/${TOTAL_DOCUMENTS}   DEATHS ${this.deaths}`;
  }

  /* ------------------------------------------------------------------ */
  /* Audio / UI callbacks                                                */
  /* ------------------------------------------------------------------ */

  onFootstep(running, level) {
    let surface = "wood";
    if (level === "basement") surface = "basement";
    else if (this.player.position.z > 14.15) surface = "snow";
    this.audio.footstep(running, surface);
  }

  onFlashlight(on) {
    this.ui.setFlashlight(on);
    this.audio.switchClick();
  }

  toggleMute() {
    const button = document.getElementById("mute-button");
    const label = button?.querySelector("b");
    const muted = !this.audio.muted;
    this.audio.setMuted(muted);
    if (button) button.setAttribute("aria-pressed", muted ? "true" : "false");
    if (label) label.textContent = muted ? "关闭" : "开启";
  }

  toggleQuality() {
    const button = document.getElementById("quality-button");
    const label = button?.querySelector("b");
    const high = !(this.post?.qualityHigh ?? true);
    this.post?.setQuality(high);
    if (label) label.textContent = high ? "高" : "低";
  }

  dispose() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    document.removeEventListener("visibilitychange", this.onVisibility);
  }
}
