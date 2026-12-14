const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.loading = $("loading-screen");
    this.loadingProgress = $("loading-progress");
    this.loadingLabel = $("loading-label");
    this.title = $("title-screen");
    this.hud = $("hud");
    this.hudTime = $("hud-time");
    this.objectiveTitle = $("objective-title");
    this.objectiveDetail = $("objective-detail");
    this.interaction = $("interaction-prompt");
    this.interactionLabel = $("interaction-label");
    this.holdFill = $("hold-fill");
    this.subtitleWrap = $("subtitle-wrap");
    this.subtitle = $("subtitle");
    this.speaker = $("speaker");
    this.flashlightState = $("flashlight-state");
    this.areaName = $("area-name");
    this.signalBars = Array.from(document.querySelectorAll("#signal-bars i"));
    this.tuningPanel = $("tuning-panel");
    this.tuningFreq = $("tuning-freq");
    this.tuningProgress = $("tuning-progress");
    this.tuningCanvas = $("tuning-scope");
    this.tuningCtx = this.tuningCanvas ? this.tuningCanvas.getContext("2d") : null;
    this.pause = $("pause-screen");
    this.document = $("document-screen");
    this.documentKicker = $("document-kicker");
    this.documentIndex = $("document-index");
    this.documentTitle = $("document-title");
    this.documentBody = $("document-body");
    this.death = $("death-screen");
    this.deathStats = $("death-stats");
    this.ending = $("ending-screen");
    this.endingKicker = $("ending-kicker");
    this.endingTitle = $("ending-title");
    this.endingCopy = $("ending-copy");
    this.endingStats = $("ending-stats");
    this.fade = $("fade-overlay");
    this.flashOverlay = $("flash-overlay");
    this.glitchOverlay = $("glitch-overlay");
    this.whiteout = $("whiteout");

    this.subtitleQueue = [];
    this.subtitleTimer = 0;
    this.glitchTime = 0;
    this.glitchMax = 0;
    this.flashTime = 0;
    this.flashMax = 0;
    this.flashAlpha = 0;
    this.tuningPhase = 0;
    this.tuningDrawnAt = -1;
    this.lastTuning = -1;
    this.objectiveKey = "";
  }

  /* ------------------------------------------------------------------ */
  /* Loading / screens                                                   */
  /* ------------------------------------------------------------------ */

  setLoading(progress, label = null) {
    const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
    if (this.loadingProgress) this.loadingProgress.style.width = `${pct}%`;
    if (label && this.loadingLabel) this.loadingLabel.textContent = label;
  }

  finishLoading() {
    this.loading?.classList.add("done");
  }

  showTitle() {
    this.title?.classList.add("visible");
    this.hud?.classList.remove("active");
    this.document?.classList.remove("visible");
    this.pause?.classList.remove("visible");
    this.death?.classList.remove("visible");
    this.ending?.classList.remove("visible");
    document.body.classList.remove("playing");
  }

  enterGame() {
    this.title?.classList.remove("visible");
    this.hud?.classList.add("active");
    document.body.classList.add("playing");
    this.setFade(false);
  }

  setPause(visible) {
    this.pause?.classList.toggle("visible", visible);
    if (visible) {
      this.interaction?.classList.add("hidden");
      this.hud?.classList.remove("has-focus");
    }
    document.body.classList.toggle("playing", !visible);
  }

  showDocument(doc) {
    if (!doc) return;
    if (this.documentKicker) this.documentKicker.textContent = doc.kicker ?? "INTERNAL MEMO / 内部备忘";
    if (this.documentIndex) this.documentIndex.textContent = doc.index ?? "— 00 —";
    if (this.documentTitle) this.documentTitle.textContent = doc.title ?? "";
    if (this.documentBody) {
      this.documentBody.innerHTML = (doc.body ?? []).map((p) => `<p>${p}</p>`).join("");
      this.documentBody.parentElement?.scrollTo?.(0, 0);
    }
    this.document?.classList.add("visible");
    this.interaction?.classList.add("hidden");
    this.hud?.classList.remove("has-focus");
  }

  hideDocument() {
    this.document?.classList.remove("visible");
  }

  showDeath(stats = "") {
    if (this.deathStats) this.deathStats.textContent = stats;
    this.death?.classList.add("visible");
    this.hud?.classList.remove("active");
    document.body.classList.remove("playing");
  }

  showEnding({ kicker, title, copy, epilogue, stats }) {
    if (this.endingKicker) this.endingKicker.textContent = kicker ?? "TRANSMISSION ENDS";
    if (this.endingTitle) this.endingTitle.textContent = title ?? "白噪";
    if (this.endingCopy) {
      this.endingCopy.innerHTML = `${(copy ?? []).map((p) => `<p>${p}</p>`).join("")}${
        epilogue ? `<p class="epilogue">${epilogue}</p>` : ""
      }`;
    }
    if (this.endingStats) this.endingStats.textContent = stats ?? "";
    this.ending?.classList.add("visible");
    this.hud?.classList.remove("active");
    document.body.classList.remove("playing");
  }

  hideDeath() {
    this.death?.classList.remove("visible");
  }

  hideEnding() {
    this.ending?.classList.remove("visible");
  }

  resetScreens() {
    this.showTitle();
    this.hideDeath();
    this.hideEnding();
    this.hideDocument();
    this.setPause(false);
    this.subtitleQueue.length = 0;
    this.subtitleTimer = 0;
    this.subtitleWrap?.classList.remove("visible", "radio");
    this.setInteraction(null);
    this.showTuning(false);
    this.setFade(false);
    this.whiteout?.classList.remove("active");
  }

  /* ------------------------------------------------------------------ */
  /* Objectives / status                                                 */
  /* ------------------------------------------------------------------ */

  setObjective(title, detail) {
    const key = `${title}|${detail}`;
    if (key === this.objectiveKey) return;
    this.objectiveKey = key;
    if (this.objectiveTitle) {
      this.objectiveTitle.style.opacity = "0";
      this.objectiveTitle.textContent = title;
      requestAnimationFrame(() => {
        this.objectiveTitle.style.transition = "opacity 0.5s";
        this.objectiveTitle.style.opacity = "1";
      });
    }
    if (this.objectiveDetail) this.objectiveDetail.textContent = detail;
  }

  setArea(name) {
    if (this.areaName) this.areaName.textContent = name;
  }

  setFlashlight(on) {
    if (this.flashlightState) this.flashlightState.textContent = on ? "LAMP · ON" : "LAMP · OFF";
  }

  setSignal(level) {
    const n = Math.round(Math.max(0, Math.min(5, level)));
    this.signalBars.forEach((bar, index) => {
      const active = index < n;
      bar.style.opacity = active ? "1" : "0.24";
      bar.style.background = active ? "var(--amber-bright)" : "rgba(231,224,206,0.28)";
      bar.style.boxShadow = active && index === 4 ? "0 0 6px rgba(226,196,139,0.6)" : "none";
    });
  }

  setTime(seconds) {
    if (!this.hudTime) return;
    const total = Math.max(0, Math.floor(seconds));
    const m = Math.floor(total / 60);
    const s = total % 60;
    this.hudTime.textContent = `03:${String(17 + m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  /* ------------------------------------------------------------------ */
  /* Interaction                                                         */
  /* ------------------------------------------------------------------ */

  setInteraction(point, progress = null) {
    if (!point) {
      this.interaction?.classList.add("hidden");
      this.interaction?.classList.remove("holding");
      this.hud?.classList.remove("has-focus");
      return;
    }
    if (this.interactionLabel) this.interactionLabel.textContent = point.label ?? "";
    this.interaction?.classList.remove("hidden");
    this.hud?.classList.add("has-focus");
    if (progress !== null) {
      this.interaction?.classList.add("holding");
      if (this.holdFill) this.holdFill.style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
    } else {
      this.interaction?.classList.remove("holding");
      if (this.holdFill) this.holdFill.style.width = "0%";
    }
  }

  setHolding(progress) {
    this.interaction?.classList.add("holding");
    if (this.holdFill) this.holdFill.style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
  }

  stopHolding() {
    this.interaction?.classList.remove("holding");
    if (this.holdFill) this.holdFill.style.width = "0%";
  }

  /* ------------------------------------------------------------------ */
  /* Subtitles                                                           */
  /* ------------------------------------------------------------------ */

  say(text, { speaker = "", duration = 4.2, radio = false, priority = false } = {}) {
    if (!text) return;
    if (priority) {
      this.subtitleQueue.length = 0;
      this.showLine({ text, speaker, duration, radio });
      return;
    }
    if (this.subtitleTimer > 0) {
      this.subtitleQueue.push({ text, speaker, duration, radio });
      if (this.subtitleQueue.length > 4) this.subtitleQueue.shift();
      return;
    }
    this.showLine({ text, speaker, duration, radio });
  }

  showLine({ text, speaker, duration, radio }) {
    if (this.subtitle) this.subtitle.textContent = text;
    if (this.speaker) this.speaker.textContent = speaker ?? "";
    this.subtitleWrap?.classList.add("visible");
    this.subtitleWrap?.classList.toggle("radio", Boolean(radio));
    this.subtitleTimer = duration;
  }

  clearSubtitles() {
    this.subtitleQueue.length = 0;
    this.subtitleTimer = 0;
    this.subtitleWrap?.classList.remove("visible", "radio");
  }

  /* ------------------------------------------------------------------ */
  /* Tuning                                                              */
  /* ------------------------------------------------------------------ */

  showTuning(visible) {
    this.tuningPanel?.classList.toggle("hidden", !visible);
    if (!visible) {
      this.tuningDrawnAt = -1;
      this.lastTuning = -1;
    }
  }

  updateTuning(frequency, progress) {
    if (this.tuningFreq) this.tuningFreq.textContent = frequency.toFixed(2);
    if (this.tuningProgress) this.tuningProgress.textContent = `${String(Math.round(progress)).padStart(2, "0")}%`;
    this.drawTuning(frequency, progress);
  }

  drawTuning(frequency, progress) {
    const ctx = this.tuningCtx;
    if (!ctx) return;
    const w = this.tuningCanvas.width;
    const h = this.tuningCanvas.height;
    this.tuningPhase += 0.07;
    ctx.clearRect(0, 0, w, h);

    // Grid.
    ctx.strokeStyle = "rgba(226,196,139,0.08)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += w / 14) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += h / 4) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Carrier line.
    ctx.strokeStyle = "rgba(199,162,104,0.35)";
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Waveform: noise settles as the tuning locks.
    const lock = Math.max(0, Math.min(1, progress / 100));
    const amp = (0.35 + (1 - lock) * 0.65) * (h * 0.33);
    ctx.strokeStyle = lock > 0.97 ? "rgba(226,196,139,0.95)" : "rgba(150,190,160,0.8)";
    ctx.shadowColor = "rgba(120,190,150,0.5)";
    ctx.shadowBlur = 7;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const t = x / w;
      const signal =
        Math.sin(t * Math.PI * 6 + this.tuningPhase * 2.4) * 0.6 +
        Math.sin(t * Math.PI * 17 - this.tuningPhase * 4.1) * 0.25 * (1 - lock) +
        (Math.random() - 0.5) * 0.55 * (1 - lock);
      const envelope = Math.sin(t * Math.PI) ** 0.35;
      const y = h / 2 + signal * amp * envelope;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Scanning notch.
    const notchX = ((this.tuningPhase * 22) % (w + 120)) - 60;
    ctx.fillStyle = "rgba(226,196,139,0.12)";
    ctx.fillRect(notchX, 0, 2, h);
  }

  /* ------------------------------------------------------------------ */
  /* FX                                                                  */
  /* ------------------------------------------------------------------ */

  setFade(active) {
    this.fade?.classList.toggle("active", active);
  }

  flash(alpha = 0.8, duration = 0.25) {
    this.flashAlpha = alpha;
    this.flashMax = duration;
    this.flashTime = duration;
    if (this.flashOverlay) this.flashOverlay.style.opacity = String(alpha);
  }

  glitch(duration = 0.45) {
    this.glitchMax = duration;
    this.glitchTime = duration;
    if (this.glitchOverlay) {
      this.glitchOverlay.style.opacity = "0.85";
      const strips = this.glitchOverlay.querySelectorAll("i");
      strips.forEach((strip) => {
        strip.style.top = `${10 + Math.random() * 80}%`;
        strip.style.height = `${1 + Math.random() * 5}px`;
      });
    }
  }

  whiteoutOn() {
    this.whiteout?.classList.add("active");
  }

  whiteoutOff() {
    this.whiteout?.classList.remove("active");
  }

  update(dt) {
    if (this.subtitleTimer > 0) {
      this.subtitleTimer -= dt;
      if (this.subtitleTimer <= 0) {
        const next = this.subtitleQueue.shift();
        if (next) {
          this.showLine(next);
        } else {
          this.subtitleWrap?.classList.remove("visible");
        }
      }
    }

    if (this.flashTime > 0) {
      this.flashTime -= dt;
      const t = Math.max(0, this.flashTime / Math.max(0.001, this.flashMax));
      if (this.flashOverlay) this.flashOverlay.style.opacity = String(this.flashAlpha * t * t);
    } else if (this.flashOverlay && this.flashOverlay.style.opacity !== "0") {
      this.flashOverlay.style.opacity = "0";
    }

    if (this.glitchTime > 0) {
      this.glitchTime -= dt;
      if (this.glitchOverlay) {
        this.glitchOverlay.style.opacity = String(0.25 + Math.random() * 0.65);
        const strips = this.glitchOverlay.querySelectorAll("i");
        strips.forEach((strip) => {
          if (Math.random() < 0.35) {
            strip.style.top = `${10 + Math.random() * 80}%`;
            strip.style.height = `${1 + Math.random() * 5}px`;
          }
        });
      }
      if (this.glitchTime <= 0 && this.glitchOverlay) this.glitchOverlay.style.opacity = "0";
    }
  }
}
