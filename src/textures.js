import * as THREE from "three";
import { mulberry32, rand } from "./utils.js";

function canvas2d(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext("2d") };
}

function asTexture(canvas, { srgb = true, wrap = false } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  if (wrap) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.needsUpdate = true;
  texture.anisotropy = 8;
  return texture;
}

function speckle(ctx, width, height, amount = 1600, alpha = 0.08) {
  const rng = mulberry32(width * 7 + height * 13);
  for (let i = 0; i < amount; i++) {
    const x = rng() * width;
    const y = rng() * height;
    const r = rng() * 1.7 + 0.2;
    const a = rng() * alpha;
    ctx.fillStyle = rng() > 0.5 ? `rgba(20,17,12,${a})` : `rgba(245,236,210,${a * 0.7})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function scratch(ctx, width, height, count = 5, alpha = 0.12) {
  const rng = mulberry32(91 + count);
  ctx.save();
  for (let i = 0; i < count; i++) {
    ctx.strokeStyle = `rgba(226,215,186,${alpha * rng()})`;
    ctx.lineWidth = rng() * 1.2 + 0.2;
    ctx.beginPath();
    const x = rng() * width;
    const y = rng() * height;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * width * 0.25, y + (rng() - 0.5) * 16);
    ctx.stroke();
  }
  ctx.restore();
}

function spacedText(ctx, text, x, y, spacing = 0, align = "center") {
  if (!spacing) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const chars = [...text];
  const widths = chars.map((char) => ctx.measureText(char).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  let cursor = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  ctx.textAlign = "left";
  chars.forEach((char, i) => {
    ctx.fillText(char, cursor, y);
    cursor += widths[i] + spacing;
  });
}

export function makeSignTexture(title, subtitle = "", options = {}) {
  const {
    width = 1024,
    height = 448,
    bg = "#1a211c",
    fg = "#d8d0b9",
    accent = "#b99a64",
    border = true,
    aged = true,
    subtitleColor = "#8f8978",
    align = "center",
    titleSize = 102,
    subtitleSize = 30,
    transparent = false,
    indent = 48,
  } = options;

  const { canvas, ctx } = canvas2d(width, height);
  if (!transparent) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, bg);
    gradient.addColorStop(0.55, bg);
    gradient.addColorStop(1, "#0f1411");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }

  if (border && !transparent) {
    ctx.strokeStyle = "rgba(195,183,154,0.24)";
    ctx.lineWidth = 2;
    ctx.strokeRect(21, 21, width - 42, height - 42);
    ctx.strokeStyle = "rgba(195,183,154,0.08)";
    ctx.lineWidth = 1;
    ctx.strokeRect(31, 31, width - 62, height - 62);
  }

  ctx.textBaseline = "middle";
  const titleY = subtitle ? height * 0.43 : height * 0.52;
  ctx.fillStyle = fg;
  ctx.font = `600 ${titleSize}px "Arial Narrow", "Bahnschrift Condensed", Arial, sans-serif`;
  spacedText(ctx, title, width / 2, titleY, titleSize * 0.08, align);

  if (subtitle) {
    ctx.fillStyle = subtitleColor;
    ctx.font = `400 ${subtitleSize}px "IBM Plex Mono", Consolas, monospace`;
    spacedText(ctx, subtitle, width / 2, titleY + titleSize * 0.68, subtitleSize * 0.18, align);
  }

  if (accent && !transparent) {
    ctx.fillStyle = accent;
    const lineWidth = Math.min(width * 0.16, 160);
    ctx.fillRect(width / 2 - lineWidth / 2, titleY - titleSize * 0.68, lineWidth, 3);
  }

  if (aged) {
    speckle(ctx, width, height, 2200, 0.09);
    scratch(ctx, width, height, 7, 0.12);
    const vignette = ctx.createRadialGradient(width / 2, height / 2, height * 0.2, width / 2, height / 2, width * 0.62);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,0.28)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  return asTexture(canvas);
}

export function makePlaqueTexture(title, subtitle = "") {
  return makeSignTexture(title, subtitle, {
    width: 768,
    height: 256,
    bg: "#292c27",
    fg: "#c7bfa9",
    accent: "#8b7b58",
    titleSize: 68,
    subtitleSize: 22,
    border: true,
  });
}

export function makeLabelTexture(text, options = {}) {
  const {
    width = 512,
    height = 160,
    bg = "#d0c6aa",
    fg = "#24251f",
    size = 52,
    border = true,
  } = options;
  const { canvas, ctx } = canvas2d(width, height);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  if (border) {
    ctx.strokeStyle = "rgba(36,37,31,0.45)";
    ctx.lineWidth = 3;
    ctx.strokeRect(9, 9, width - 18, height - 18);
  }
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${size}px "Arial Narrow", "Bahnschrift Condensed", Arial, sans-serif`;
  spacedText(ctx, text, width / 2, height / 2 - 3, size * 0.08);
  speckle(ctx, width, height, 450, 0.08);
  return asTexture(canvas);
}

export function makeClockTexture() {
  const size = 512;
  const { canvas, ctx } = canvas2d(size, size);
  const c = size / 2;
  const gradient = ctx.createRadialGradient(c - 50, c - 70, 30, c, c, c);
  gradient.addColorStop(0, "#d8d0b4");
  gradient.addColorStop(0.7, "#c1b697");
  gradient.addColorStop(1, "#9c9278");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(c, c, 247, 0, Math.PI * 2);
  ctx.fill();

  const rim = ctx.createLinearGradient(0, 0, size, size);
  rim.addColorStop(0, "#33332c");
  rim.addColorStop(0.45, "#777363");
  rim.addColorStop(1, "#20201c");
  ctx.lineWidth = 14;
  ctx.strokeStyle = rim;
  ctx.beginPath();
  ctx.arc(c, c, 239, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(33,31,25,0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, 216, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const major = i % 5 === 0;
    const inner = major ? 190 : 202;
    const outer = 213;
    ctx.strokeStyle = major ? "#2b2922" : "rgba(43,41,34,0.52)";
    ctx.lineWidth = major ? 4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(angle) * inner, c + Math.sin(angle) * inner);
    ctx.lineTo(c + Math.cos(angle) * outer, c + Math.sin(angle) * outer);
    ctx.stroke();
  }

  ctx.fillStyle = "#27251e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "500 42px 'Arial Narrow', Arial, sans-serif";
  const numerals = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  numerals.forEach((num, i) => {
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(num, c + Math.cos(angle) * 157, c + Math.sin(angle) * 157 + 4);
  });

  // 3:17 — the time the transmission stopped.
  function hand(angle, length, width, color) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(angle);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 22);
    ctx.lineTo(0, -length);
    ctx.stroke();
    ctx.restore();
  }
  hand(((3 + 17 / 60) / 12) * Math.PI * 2, 108, 10, "#2a2821");
  hand((17 / 60) * Math.PI * 2, 170, 7, "#2a2821");
  hand((44 / 60) * Math.PI * 2, 184, 2, "#8f3229");

  ctx.fillStyle = "#211f1a";
  ctx.beginPath();
  ctx.arc(c, c, 10, 0, Math.PI * 2);
  ctx.fill();

  const glass = ctx.createLinearGradient(0, 0, size, size);
  glass.addColorStop(0, "rgba(255,255,255,0.16)");
  glass.addColorStop(0.35, "rgba(255,255,255,0.01)");
  glass.addColorStop(0.7, "rgba(255,255,255,0.06)");
  glass.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.arc(c, c, 240, 0, Math.PI * 2);
  ctx.fill();

  speckle(ctx, size, size, 700, 0.035);
  return asTexture(canvas);
}

export function makeCeilingTexture() {
  const size = 1024;
  const { canvas, ctx } = canvas2d(size, size);
  ctx.fillStyle = "#aaa38e";
  ctx.fillRect(0, 0, size, size);

  const tile = 512;
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#b4ad97" : "#aba58f";
      ctx.fillRect(x * tile, y * tile, tile, tile);
      // acoustic fissures
      const rng = mulberry32(x * 31 + y * 17 + 5);
      for (let i = 0; i < 3000; i++) {
        const px = x * tile + rng() * tile;
        const py = y * tile + rng() * tile;
        const a = rng() * 0.1;
        ctx.fillStyle = `rgba(47,43,34,${a})`;
        ctx.fillRect(px, py, rng() * 2.2, rng() * 2.2);
      }
      ctx.strokeStyle = "rgba(55,51,41,0.55)";
      ctx.lineWidth = 3;
      ctx.strokeRect(x * tile, y * tile, tile, tile);
      ctx.strokeStyle = "rgba(226,219,196,0.2)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x * tile + 4, y * tile + 4, tile - 8, tile - 8);
    }
  }

  const stain = ctx.createRadialGradient(720, 350, 10, 720, 350, 210);
  stain.addColorStop(0, "rgba(69,58,37,0.48)");
  stain.addColorStop(0.42, "rgba(81,67,43,0.24)");
  stain.addColorStop(1, "rgba(81,67,43,0)");
  ctx.fillStyle = stain;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 7; i++) {
    const x = 560 + Math.random() * 260;
    const y = 260 + Math.random() * 180;
    ctx.strokeStyle = `rgba(55,45,30,${0.05 + Math.random() * 0.1})`;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + 20, y + 50, x - 15, y + 120, x + 5, y + 180);
    ctx.stroke();
  }
  speckle(ctx, size, size, 500, 0.04);
  return asTexture(canvas, { wrap: true });
}

export function makeFrostTexture() {
  const size = 512;
  const { canvas, ctx } = canvas2d(size, size);
  ctx.clearRect(0, 0, size, size);
  ctx.globalCompositeOperation = "lighter";
  const rng = mulberry32(884);

  for (let i = 0; i < 90; i++) {
    const edge = i % 4;
    let x, y;
    if (edge === 0) { x = rng() * size; y = rng() * 50; }
    else if (edge === 1) { x = rng() * size; y = size - rng() * 38; }
    else if (edge === 2) { x = rng() * 44; y = rng() * size; }
    else { x = size - rng() * 42; y = rng() * size; }
    const radius = 12 + rng() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(228,238,238,${0.2 + rng() * 0.18})`);
    g.addColorStop(1, "rgba(220,235,238,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 100; i++) {
    let x = rng() * size;
    let y = rng() * size;
    if (rng() > 0.5) y = rng() > 0.5 ? rng() * 80 : size - rng() * 78;
    else x = rng() > 0.5 ? rng() * 76 : size - rng() * 74;
    ctx.strokeStyle = `rgba(235,245,244,${0.06 + rng() * 0.18})`;
    ctx.lineWidth = 0.5 + rng();
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rng() - 0.5) * 26;
      y += (rng() - 0.5) * 26;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const edgeFade = ctx.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.68);
  edgeFade.addColorStop(0, "rgba(0,0,0,0)");
  edgeFade.addColorStop(1, "rgba(0,0,0,0.8)");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = edgeFade;
  ctx.fillRect(0, 0, size, size);

  return asTexture(canvas);
}

export function makePuddleMask() {
  const size = 512;
  const { canvas, ctx } = canvas2d(size, size);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(303);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 11; i++) {
    const x = 95 + rng() * 322;
    const y = 95 + rng() * 322;
    const rx = 24 + rng() * 90;
    const ry = 16 + rng() * 72;
    const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    g.addColorStop(0, "rgba(255,255,255,0.96)");
    g.addColorStop(0.65, "rgba(230,230,230,0.84)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (let i = 0; i < 24; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1 + rng() * 8;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export function makePuddleNormal() {
  const size = 256;
  const { canvas, ctx } = canvas2d(size, size);
  const image = ctx.createImageData(size, size);
  const rng = mulberry32(19);
  const waves = [];
  for (let i = 0; i < 9; i++) {
    waves.push({
      x: rng() * size,
      y: rng() * size,
      r: 20 + rng() * 90,
      a: 0.05 + rng() * 0.1,
    });
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const vx = x - w.x;
        const vy = y - w.y;
        const d = Math.sqrt(vx * vx + vy * vy) + 0.01;
        const falloff = Math.max(0, 1 - d / w.r);
        const wave = Math.sin(d * 0.16 - 2.0) * falloff * w.a;
        dx += (vx / d) * wave;
        dy += (vy / d) * wave;
      }
      const idx = (y * size + x) * 4;
      image.data[idx] = Math.floor(128 + dx * 128);
      image.data[idx + 1] = Math.floor(128 + dy * 128);
      image.data[idx + 2] = 255;
      image.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makeDirtDecal(seed = 1, color = "34,27,16") {
  const size = 512;
  const { canvas, ctx } = canvas2d(size, size);
  const rng = mulberry32(seed * 991 + 7);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 22; i++) {
    const x = 100 + rng() * 312;
    const y = 100 + rng() * 312;
    const r = 15 + rng() * 100;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},${0.1 + rng() * 0.16})`);
    g.addColorStop(0.55, `rgba(${color},${0.05 + rng() * 0.08})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 9; i++) {
    const x = rng() * size;
    const y = rng() * 90;
    ctx.strokeStyle = `rgba(${color},${0.05 + rng() * 0.1})`;
    ctx.lineWidth = 1 + rng() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + 15, y + 60, x - 8, y + 140, x + 20, y + 200 + rng() * 200);
    ctx.stroke();
  }
  return asTexture(canvas);
}

export function makeHazardTexture() {
  const { canvas, ctx } = canvas2d(512, 128);
  ctx.fillStyle = "#23241d";
  ctx.fillRect(0, 0, 512, 128);
  ctx.save();
  ctx.translate(256, 64);
  ctx.rotate(-0.62);
  ctx.fillStyle = "#b5964c";
  for (let x = -560; x < 560; x += 110) {
    ctx.fillRect(x, -200, 58, 400);
  }
  ctx.restore();
  const grime = ctx.createLinearGradient(0, 0, 0, 128);
  grime.addColorStop(0, "rgba(0,0,0,0.45)");
  grime.addColorStop(0.5, "rgba(0,0,0,0)");
  grime.addColorStop(1, "rgba(0,0,0,0.5)");
  ctx.fillStyle = grime;
  ctx.fillRect(0, 0, 512, 128);
  speckle(ctx, 512, 128, 500, 0.09);
  return asTexture(canvas, { wrap: true });
}

export function makeRadioDialTexture() {
  const { canvas, ctx } = canvas2d(1024, 320);
  ctx.fillStyle = "#161d17";
  ctx.fillRect(0, 0, 1024, 320);
  ctx.strokeStyle = "rgba(215,204,170,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, 1004, 300);

  const fg = "#b6b092";
  const accent = "#d0b477";
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  ctx.font = "400 20px 'IBM Plex Mono', Consolas, monospace";
  ctx.textAlign = "left";
  ctx.fillText("KC-74 EMERGENCY RECEIVER", 38, 44);
  ctx.textAlign = "right";
  ctx.fillText("AM / FM", 984, 44);

  ctx.strokeStyle = "rgba(189,177,141,0.7)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(45, 152);
  ctx.lineTo(980, 152);
  ctx.stroke();

  for (let i = 0; i <= 100; i++) {
    const x = 45 + (i / 100) * 935;
    const major = i % 10 === 0;
    const mid = i % 5 === 0;
    ctx.strokeStyle = major ? accent : "rgba(190,180,150,0.55)";
    ctx.lineWidth = major ? 2.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 152);
    ctx.lineTo(x, 152 + (major ? 32 : mid ? 22 : 12));
    ctx.stroke();
    if (major) {
      ctx.fillStyle = "rgba(212,192,147,0.75)";
      ctx.font = "400 20px 'IBM Plex Mono', Consolas, monospace";
      ctx.textAlign = "center";
      ctx.fillText(String(Math.round(60 + i * 0.3)), x, 214);
    }
  }

  ctx.fillStyle = "rgba(207,184,128,0.6)";
  ctx.font = "400 15px 'IBM Plex Mono', Consolas, monospace";
  ctx.textAlign = "left";
  ctx.fillText("VHF", 45, 258);
  ctx.textAlign = "right";
  ctx.fillText("BAND 03", 980, 258);
  ctx.textAlign = "center";
  ctx.fillText("MHz", 512, 273);

  // Emergency band marker at 74.13 MHz.
  const markerX = 45 + ((74.13 - 60) / 30) * 935;
  ctx.fillStyle = "rgba(212,192,147,0.85)";
  ctx.font = "400 16px 'IBM Plex Mono', Consolas, monospace";
  ctx.textAlign = "center";
  ctx.fillText("74.13", markerX, 110);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(markerX, 152);
  ctx.lineTo(markerX - 12, 122);
  ctx.lineTo(markerX + 12, 122);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(markerX - 1, 152, 2, 42);

  speckle(ctx, 1024, 320, 500, 0.05);
  const glass = ctx.createLinearGradient(0, 0, 0, 320);
  glass.addColorStop(0, "rgba(190,220,200,0.04)");
  glass.addColorStop(0.5, "rgba(255,255,255,0.02)");
  glass.addColorStop(1, "rgba(30,50,40,0.1)");
  ctx.fillStyle = glass;
  ctx.fillRect(0, 0, 1024, 320);
  return asTexture(canvas);
}

export function makeGaugeTexture() {
  const size = 256;
  const { canvas, ctx } = canvas2d(size, size);
  ctx.fillStyle = "#0d0c09";
  ctx.fillRect(0, 0, size, size);

  const face = ctx.createRadialGradient(118, 108, 8, 128, 128, 122);
  face.addColorStop(0, "#c2b795");
  face.addColorStop(0.7, "#9c9174");
  face.addColorStop(1, "#5f5745");
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(35,32,24,0.85)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 104, 0, Math.PI * 2);
  ctx.stroke();

  // Arc scale from 135° to 405° (needle sweep across the top).
  for (let i = 0; i <= 40; i++) {
    const a = Math.PI * 0.75 + (i / 40) * Math.PI * 1.5;
    const major = i % 10 === 0;
    const mid = i % 5 === 0;
    const r0 = major ? 84 : mid ? 90 : 95;
    ctx.strokeStyle = i >= 32 ? "rgba(138,46,34,0.95)" : "rgba(38,34,26,0.85)";
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    ctx.lineTo(128 + Math.cos(a) * 104, 128 + Math.sin(a) * 104);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = "rgba(40,36,27,0.9)";
      ctx.font = "600 15px 'IBM Plex Mono', Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i / 10), 128 + Math.cos(a) * 70, 128 + Math.sin(a) * 70);
    }
  }

  ctx.fillStyle = "rgba(44,40,30,0.85)";
  ctx.font = "600 14px 'IBM Plex Mono', Consolas, monospace";
  ctx.textAlign = "center";
  ctx.fillText("VU", 128, 172);

  speckle(ctx, size, size, 260, 0.1);
  const glass = ctx.createLinearGradient(0, 0, 0, size);
  glass.addColorStop(0, "rgba(255,255,255,0.14)");
  glass.addColorStop(0.45, "rgba(255,255,255,0.02)");
  glass.addColorStop(1, "rgba(0,0,0,0.18)");
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.fill();

  return asTexture(canvas);
}

export function makeScopeTexture() {
  const { canvas, ctx } = canvas2d(512, 128);
  ctx.clearRect(0, 0, 512, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { texture: tex, canvas, ctx };
}

export function drawScope(canvas, ctx, texture, freq, progress, time, active) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(8,14,11,0.85)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "rgba(170,190,160,0.08)";
  ctx.lineWidth = 1;
  for (let x = 0; x < canvas.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y < canvas.height; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(161,190,164,0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  const mid = canvas.height / 2;
  for (let x = 0; x < canvas.width; x++) {
    const p = x / canvas.width;
    const clean = 1 - Math.min(1, Math.abs(p - 0.78) * 8);
    const noise = (Math.sin(x * 0.77 + time * 40) + Math.sin(x * 2.3 - time * 17)) * (1 - clean * 0.72) * 11;
    const carrier = Math.sin(x * 0.04 + time * 4.2) * clean * 12 * Math.sin((progress / 100) * Math.PI);
    const y = mid + noise + carrier + Math.sin(x * 0.12 + time) * 2;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  if (active) {
    ctx.fillStyle = "rgba(226,196,139,0.8)";
    ctx.font = "300 12px 'IBM Plex Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillText(`${freq.toFixed(2)} MHz`, 15, 21);
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(161,190,164,0.45)";
    ctx.fillText(progress > 96 ? "CARRIER FOUND" : "SCANNING", canvas.width - 15, 21);
  }
  texture.needsUpdate = true;
}

export function makeParticleTexture() {
  const { canvas, ctx } = canvas2d(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(255,255,255,0.9)");
  g.addColorStop(0.55, "rgba(255,255,255,0.22)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeTallyTexture() {
  const { canvas, ctx } = canvas2d(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const rng = mulberry32(403);
  ctx.strokeStyle = "rgba(133,40,31,0.72)";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  for (let g = 0; g < 7; g++) {
    const startX = 70 + (g % 4) * 100;
    const startY = 90 + Math.floor(g / 4) * 180;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(startX + i * 12, startY);
      ctx.lineTo(startX + i * 12 + (rng() - 0.5) * 8, startY + 74 + (rng() - 0.5) * 10);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(startX - 9, startY + 55);
    ctx.lineTo(startX + 48, startY + 21);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(115,35,29,0.65)";
  ctx.font = "italic 26px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("it counts the hours", 256, 397);
  return asTexture(canvas);
}

export function makeCrewPhotoTexture() {
  const { canvas, ctx } = canvas2d(640, 430);
  ctx.fillStyle = "#b6ad93";
  ctx.fillRect(0, 0, 640, 430);
  const photo = ctx.createLinearGradient(0, 0, 640, 430);
  photo.addColorStop(0, "#7f7a68");
  photo.addColorStop(0.55, "#514f45");
  photo.addColorStop(1, "#2a2a25");
  ctx.fillStyle = photo;
  ctx.fillRect(30, 30, 580, 346);
  // pale wall/floor planes
  ctx.fillStyle = "rgba(193,185,161,0.12)";
  ctx.fillRect(30, 30, 580, 210);
  ctx.fillStyle = "rgba(13,14,12,0.42)";
  ctx.fillRect(30, 300, 580, 76);
  const rng = mulberry32(8841);
  // Five crew silhouettes
  const people = [
    { x: 120, h: 175, w: 66 },
    { x: 225, h: 190, w: 70 },
    { x: 330, h: 204, w: 84 },
    { x: 450, h: 184, w: 68 },
    { x: 545, h: 166, w: 60 },
  ];
  for (const [i, p] of people.entries()) {
    const baseY = 300;
    const headR = p.w * 0.24;
    ctx.fillStyle = i === 2 ? "rgba(17,18,15,0.9)" : "rgba(22,23,20,0.78)";
    ctx.beginPath();
    ctx.ellipse(p.x, baseY - p.h * 0.16, p.w * 0.52, p.h * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, baseY - p.h, headR, 0, Math.PI * 2);
    ctx.fill();
    if (i === 2) {
      // scratched-out face
      ctx.strokeStyle = "rgba(210,202,179,0.66)";
      ctx.lineWidth = 3;
      for (let s = 0; s < 14; s++) {
        const a = rng() * Math.PI * 2;
        const r = 8 + rng() * headR;
        ctx.beginPath();
        ctx.moveTo(p.x - 14, baseY - p.h - 14);
        ctx.lineTo(p.x + Math.cos(a) * r, baseY - p.h + Math.sin(a) * r);
        ctx.stroke();
      }
    }
  }
  // grain and scratches
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = `rgba(${rng() > 0.5 ? "235,230,213" : "8,8,7"},${rng() * 0.09})`;
    ctx.fillRect(30 + rng() * 580, 30 + rng() * 346, 1.4, 1.4);
  }
  ctx.fillStyle = "rgba(217,205,174,0.55)";
  ctx.font = "18px 'IBM Plex Mono', monospace";
  ctx.textAlign = "center";
  ctx.fillText("KESTREL RIDGE — NIGHT SHIFT — 11.02.89", 320, 408);
  return asTexture(canvas);
}

export function makeTopoMapTexture() {
  const { canvas, ctx } = canvas2d(1024, 700);
  ctx.fillStyle = "#a69d80";
  ctx.fillRect(0, 0, 1024, 700);
  ctx.globalAlpha = 0.65;
  const rng = mulberry32(73);
  // contour lines
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = i % 5 === 0 ? "rgba(60,56,42,0.7)" : "rgba(83,77,57,0.38)";
    ctx.lineWidth = i % 5 === 0 ? 2 : 1;
    ctx.beginPath();
    const cx = 150 + rng() * 720;
    const cy = 120 + rng() * 470;
    const rx = 80 + rng() * 250;
    const ry = 40 + rng() * 130;
    ctx.ellipse(cx, cy, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctx.stroke();
  }
  // red markings
  ctx.strokeStyle = "rgba(134,43,32,0.82)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(360, 300);
  ctx.lineTo(640, 325);
  ctx.lineTo(720, 430);
  ctx.stroke();
  ctx.fillStyle = "rgba(134,43,32,0.9)";
  for (const [x, y] of [[360, 300], [640, 325], [720, 430]]) {
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = "700 24px 'Arial Narrow', Arial, sans-serif";
  ctx.fillText("KR-74", 95, 96);
  ctx.font = "20px 'IBM Plex Mono', monospace";
  ctx.fillText("PRIMARY MAST", 540, 230);
  ctx.fillText("RELAY BUNKER", 390, 490);
  ctx.fillText("SNOW LINE / 1400M", 95, 630);
  // grid
  ctx.strokeStyle = "rgba(70,64,47,0.1)";
  ctx.lineWidth = 1;
  for (let x = 0; x < 1024; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 700); ctx.stroke();
  }
  for (let y = 0; y < 700; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1024, y); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  speckle(ctx, 1024, 700, 1400, 0.06);
  return asTexture(canvas);
}

export function makeScrawlTexture(text, options = {}) {
  const {
    width = 800,
    height = 260,
    color = "rgba(149,49,38,0.8)",
    size = 72,
    font = "italic 700 72px Georgia, serif",
    rotate = -0.02,
  } = options;
  const { canvas, ctx } = canvas2d(width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(rotate);
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = text.split("\n");
  lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.25));
  ctx.restore();
  return asTexture(canvas);
}

export function makeNoiseTexture(size = 256, alpha = 0.25) {
  const { canvas, ctx } = canvas2d(size, size);
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = Math.random() * 255;
    image.data[i * 4] = v;
    image.data[i * 4 + 1] = v;
    image.data[i * 4 + 2] = v;
    image.data[i * 4 + 3] = alpha * 255;
  }
  ctx.putImageData(image, 0, 0);
  return asTexture(canvas);
}

export function makeWarningPoster() {
  const { canvas, ctx } = canvas2d(640, 900);
  ctx.fillStyle = "#c1b58f";
  ctx.fillRect(0, 0, 640, 900);
  ctx.fillStyle = "#393b30";
  ctx.fillRect(42, 42, 556, 816);
  ctx.fillStyle = "#d1c49f";
  ctx.font = "700 58px 'Arial Narrow', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("SILENCE", 320, 156);
  ctx.fillText("IS MANDATORY", 320, 222);
  ctx.strokeStyle = "rgba(195,174,125,0.5)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(140, 260);
  ctx.lineTo(500, 260);
  ctx.stroke();
  // simple headphone pictogram
  ctx.strokeStyle = "#c2a66b";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(320, 450, 132, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#c2a66b";
  ctx.fillRect(166, 440, 44, 126);
  ctx.fillRect(430, 440, 44, 126);
  ctx.fillStyle = "#d1c49f";
  ctx.font = "400 28px 'IBM Plex Mono', monospace";
  ctx.fillText("THE NIGHT OPERATOR", 320, 686);
  ctx.fillText("MUST NOT BE DISTURBED", 320, 728);
  ctx.font = "400 17px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "rgba(209,196,159,0.5)";
  ctx.fillText("KR-74 / INTERNAL NOTICE 7", 320, 810);
  speckle(ctx, 640, 900, 1400, 0.09);
  return asTexture(canvas);
}
