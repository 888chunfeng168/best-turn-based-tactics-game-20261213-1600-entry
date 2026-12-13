// Tidewatch renderer: paints the whole 1280x900 stage on one canvas — header,
// the tactics board with terrain and unit figures, the side panel (unit card,
// damage forecast, action buttons, battle log), the turn-order strip, and the
// title / pause / victory overlays. It reads a view object assembled by main.js
// and never mutates game state.

import { CLASSES, COLS, MAPS, ROWS, SKILLS, STATUSES, TERRAIN } from './data.js';
import { shieldOf, terrainAt, turnOrder } from './engine.js';

export const STAGE_W = 1280;
export const STAGE_H = 900;
export const BOARD = { x: 24, y: 70, tile: 66 };
BOARD.w = COLS * BOARD.tile;
BOARD.h = ROWS * BOARD.tile;
export const PANEL = { x: BOARD.x + BOARD.w + 18, y: 70, w: STAGE_W - (BOARD.x + BOARD.w + 18) - 24, h: BOARD.h };
export const STRIP = { x: 24, y: BOARD.y + BOARD.h + 14, w: STAGE_W - 48, h: STAGE_H - (BOARD.y + BOARD.h + 14) - 16 };

const INK = '#e9e2cf';
const DIM = '#9db3c4';
const GOLD = '#f2b04e';
const PANEL_BG = 'rgba(13, 32, 48, 0.92)';
const PANEL_EDGE = 'rgba(242, 176, 78, 0.35)';

export function tileCenter(x, y) {
  return { px: BOARD.x + x * BOARD.tile + BOARD.tile / 2, py: BOARD.y + y * BOARD.tile + BOARD.tile / 2 };
}

export function tileAtPixel(px, py) {
  const x = Math.floor((px - BOARD.x) / BOARD.tile);
  const y = Math.floor((py - BOARD.y) / BOARD.tile);
  return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null;
}

/** Stable per-tile pseudo-random in [0,1) so terrain detail never flickers. */
function hash2(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >> 13), 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PANEL_BG;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function text(ctx, str, x, y, { size = 15, colour = INK, bold = false, align = 'left', font = 'Georgia, "Times New Roman", serif' } = {}) {
  ctx.fillStyle = colour;
  ctx.font = `${bold ? '700 ' : ''}${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}

/** Word-wrap into lines of at most maxWidth pixels at the current font. */
function wrap(ctx, str, maxWidth) {
  const words = String(str).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}

function wrappedText(ctx, str, x, y, maxWidth, lineHeight, options = {}) {
  ctx.font = `${options.bold ? '700 ' : ''}${options.size || 14}px Georgia, "Times New Roman", serif`;
  const lines = wrap(ctx, str, maxWidth);
  lines.forEach((line, i) => text(ctx, line, x, y + i * lineHeight, options));
  return y + lines.length * lineHeight;
}

// ---------------------------------------------------------------- terrain

const TILE_FILL = {
  '.': ['#c8b083', '#bfa678'],
  k: ['#7d9b6a', '#73925f'],
  r: ['#8d94a0', '#7e8592'],
  m: ['#8a7355', '#7d684c'],
  '~': ['#1d5f7a', '#18546e'],
  '=': ['#a67c52', '#9a7149'],
  L: ['#6b5a3e', '#5f4f36'],
};

function drawTile(ctx, state, x, y, time) {
  const kind = state.map.grid[y][x];
  const px = BOARD.x + x * BOARD.tile;
  const py = BOARD.y + y * BOARD.tile;
  const t = BOARD.tile;
  const fills = TILE_FILL[kind];
  ctx.fillStyle = fills[(x + y) % 2];
  ctx.fillRect(px, py, t, t);

  if (kind === '~') {
    ctx.strokeStyle = 'rgba(190, 230, 245, 0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i += 1) {
      const wy = py + 14 + i * 20 + Math.sin(time * 1.6 + x * 1.3 + i * 2.1) * 3;
      ctx.beginPath();
      ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + t / 2, wy - 6, px + t - 8, wy);
      ctx.stroke();
    }
  } else if (kind === 'k') {
    // Kelp fronds: layered teardrops in two greens.
    for (let i = 0; i < 7; i += 1) {
      const fx = px + 8 + hash2(x, y, i) * (t - 16);
      const fh = 20 + hash2(x, y, i + 20) * 26;
      const sway = Math.sin(time * 1.2 + fx * 0.05) * 3;
      ctx.fillStyle = i % 2 ? '#3f6b3a' : '#4d7d45';
      ctx.beginPath();
      ctx.moveTo(fx - 5, py + t - 6);
      ctx.quadraticCurveTo(fx + sway, py + t - fh, fx + 5 + sway, py + t - fh - 8);
      ctx.quadraticCurveTo(fx + 6, py + t - 14, fx + 5, py + t - 6);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === 'r') {
    ctx.fillStyle = '#6d7480';
    ctx.beginPath();
    ctx.moveTo(px + 6, py + t - 8);
    ctx.lineTo(px + 18, py + 18);
    ctx.lineTo(px + 34, py + 8);
    ctx.lineTo(px + 52, py + 20);
    ctx.lineTo(px + t - 6, py + t - 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a7aeb9';
    ctx.beginPath();
    ctx.moveTo(px + 34, py + 8);
    ctx.lineTo(px + 52, py + 20);
    ctx.lineTo(px + 40, py + 30);
    ctx.lineTo(px + 26, py + 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 214, 120, 0.9)';
    ctx.beginPath();
    ctx.arc(px + 34, py + 16, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'm') {
    ctx.fillStyle = 'rgba(70, 54, 36, 0.45)';
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.ellipse(px + 12 + hash2(x, y, i + 40) * (t - 24), py + 14 + hash2(x, y, i + 50) * (t - 28),
        9 + hash2(x, y, i + 60) * 8, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === '=') {
    ctx.fillStyle = '#1d5f7a';
    ctx.fillRect(px, py, t, 7);
    ctx.fillRect(px, py + t - 7, t, 7);
    ctx.strokeStyle = 'rgba(80, 52, 28, 0.8)';
    ctx.lineWidth = 2;
    for (let i = 1; i < 4; i += 1) {
      ctx.beginPath();
      ctx.moveTo(px + (t / 4) * i, py + 7);
      ctx.lineTo(px + (t / 4) * i, py + t - 7);
      ctx.stroke();
    }
    ctx.fillStyle = '#5e4023';
    ctx.fillRect(px + 3, py + 10, 5, t - 20);
    ctx.fillRect(px + t - 8, py + 10, 5, t - 20);
  } else if (kind === '.') {
    ctx.fillStyle = 'rgba(120, 96, 58, 0.35)';
    for (let i = 0; i < 5; i += 1) {
      ctx.beginPath();
      ctx.arc(px + 8 + hash2(x, y, i + 70) * (t - 16), py + 8 + hash2(x, y, i + 80) * (t - 16), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.strokeStyle = 'rgba(10, 26, 38, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, t - 1, t - 1);
}

function drawLantern(ctx, x, y, time) {
  const { px, py } = tileCenter(x, y);
  const glow = ctx.createRadialGradient(px, py - 14, 4, px, py - 14, 74);
  glow.addColorStop(0, 'rgba(255, 205, 92, 0.55)');
  glow.addColorStop(1, 'rgba(255, 205, 92, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px - 76, py - 90, 152, 152);
  ctx.fillStyle = '#4c4234';
  ctx.beginPath();
  ctx.moveTo(px - 16, py + 26);
  ctx.lineTo(px - 9, py - 26);
  ctx.lineTo(px + 9, py - 26);
  ctx.lineTo(px + 16, py + 26);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#6b5a3e';
  ctx.fillRect(px - 12, py - 4, 24, 5);
  ctx.fillRect(px - 11, py + 12, 22, 5);
  const flicker = 0.85 + Math.sin(time * 7) * 0.08 + Math.sin(time * 13.7) * 0.07;
  ctx.fillStyle = `rgba(255, 219, 110, ${flicker})`;
  roundRect(ctx, px - 9, py - 42, 18, 18, 4);
  ctx.fill();
  ctx.strokeStyle = '#33291a';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#33291a';
  ctx.beginPath();
  ctx.moveTo(px - 13, py - 42);
  ctx.lineTo(px, py - 54);
  ctx.lineTo(px + 13, py - 42);
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------- units

/**
 * One unit figure, drawn from shapes so every class reads by silhouette:
 * shield-and-blade warden, long harpoon, glowing lantern staff, hooded
 * stormcaller, crouched runner, clawed reefclaw, slinger, shellback, veiled
 * hag, and the great bell. `s` is the figure height in pixels.
 */
export function drawFigure(ctx, classId, px, py, s, facing = 1, time = 0) {
  const cls = CLASSES[classId];
  const bob = Math.sin(time * 2.4 + px * 0.11) * s * 0.015;
  const top = py - s + bob;
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(facing, 1);
  ctx.translate(-px, -py);
  const u = s / 56; // unit scale: figures are authored on a 56px grid

  // Cloak / body: a tapered robe shape in the class cloak colour.
  ctx.fillStyle = cls.cloak;
  ctx.beginPath();
  ctx.moveTo(px - 13 * u, py);
  ctx.quadraticCurveTo(px - 12 * u, top + 18 * u, px - 6 * u, top + 13 * u);
  ctx.lineTo(px + 6 * u, top + 13 * u);
  ctx.quadraticCurveTo(px + 12 * u, top + 18 * u, px + 13 * u, py);
  ctx.closePath();
  ctx.fill();
  // Sash in the class colour.
  ctx.fillStyle = cls.colour;
  ctx.beginPath();
  ctx.moveTo(px - 9 * u, top + 30 * u);
  ctx.lineTo(px + 9 * u, top + 24 * u);
  ctx.lineTo(px + 10 * u, top + 30 * u);
  ctx.lineTo(px - 8 * u, top + 36 * u);
  ctx.closePath();
  ctx.fill();
  // Head.
  ctx.fillStyle = '#e8c39a';
  ctx.beginPath();
  ctx.arc(px, top + 9 * u, 7.5 * u, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#2c2c34';
  ctx.lineWidth = 2.4 * u;
  ctx.lineCap = 'round';

  if (classId === 'warden') {
    // Brass helm crest, big shield, tidehook blade.
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(px, top + 8 * u, 8 * u, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(px - 1.6 * u, top - 6 * u, 3.2 * u, 8 * u);
    ctx.fillStyle = '#7a5a34';
    roundRect(ctx, px + 6 * u, top + 16 * u, 15 * u, 26 * u, 5 * u);
    ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2 * u;
    ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(px + 13.5 * u, top + 29 * u, 3.4 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#dfe6ee';
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.moveTo(px - 10 * u, top + 26 * u);
    ctx.lineTo(px - 20 * u, top + 10 * u);
    ctx.stroke();
  } else if (classId === 'harpooner') {
    ctx.fillStyle = cls.colour;
    ctx.beginPath();
    ctx.arc(px, top + 7 * u, 8.4 * u, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.strokeStyle = '#8a6a44';
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.moveTo(px - 14 * u, top + 40 * u);
    ctx.lineTo(px + 20 * u, top + 2 * u);
    ctx.stroke();
    ctx.fillStyle = '#dfe6ee';
    ctx.beginPath();
    ctx.moveTo(px + 20 * u, top + 2 * u);
    ctx.lineTo(px + 13 * u, top + 4 * u);
    ctx.lineTo(px + 18 * u, top + 10 * u);
    ctx.closePath();
    ctx.fill();
  } else if (classId === 'keeper') {
    ctx.fillStyle = '#5e4a1e';
    ctx.beginPath();
    ctx.moveTo(px - 9 * u, top + 12 * u);
    ctx.quadraticCurveTo(px, top - 8 * u, px + 9 * u, top + 12 * u);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#6b5230';
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.moveTo(px + 13 * u, py);
    ctx.lineTo(px + 13 * u, top + 2 * u);
    ctx.stroke();
    const glow = ctx.createRadialGradient(px + 13 * u, top + 8 * u, 1, px + 13 * u, top + 8 * u, 17 * u);
    glow.addColorStop(0, 'rgba(255, 222, 120, 0.95)');
    glow.addColorStop(1, 'rgba(255, 222, 120, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(px + 13 * u, top + 8 * u, 17 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffdf78';
    roundRect(ctx, px + 9 * u, top + 3 * u, 8 * u, 10 * u, 2 * u);
    ctx.fill();
    ctx.strokeStyle = '#4a3a16';
    ctx.lineWidth = 1.6 * u;
    ctx.stroke();
  } else if (classId === 'stormcaller') {
    ctx.fillStyle = cls.cloak;
    ctx.beginPath();
    ctx.moveTo(px - 10 * u, top + 14 * u);
    ctx.quadraticCurveTo(px - 2 * u, top - 16 * u, px + 12 * u, top - 4 * u);
    ctx.quadraticCurveTo(px + 8 * u, top + 6 * u, px + 10 * u, top + 14 * u);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#cdbcf5';
    ctx.beginPath();
    ctx.arc(px + 15 * u, top + 18 * u, 5.5 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e6ddff';
    ctx.lineWidth = 1.8 * u;
    ctx.beginPath();
    ctx.moveTo(px + 15 * u, top + 8 * u);
    ctx.lineTo(px + 11 * u, top + 16 * u);
    ctx.lineTo(px + 17 * u, top + 17 * u);
    ctx.lineTo(px + 13 * u, top + 27 * u);
    ctx.stroke();
  } else if (classId === 'runner') {
    ctx.fillStyle = cls.colour;
    ctx.beginPath();
    ctx.moveTo(px - 8 * u, top + 6 * u);
    ctx.lineTo(px + 10 * u, top + 2 * u);
    ctx.lineTo(px + 6 * u, top + 10 * u);
    ctx.lineTo(px - 8 * u, top + 12 * u);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#bfe8c8';
    ctx.lineWidth = 2.6 * u;
    ctx.beginPath();
    ctx.moveTo(px + 9 * u, top + 30 * u);
    ctx.lineTo(px + 21 * u, top + 22 * u);
    ctx.stroke();
    ctx.strokeStyle = cls.cloak;
    ctx.lineWidth = 4 * u;
    ctx.beginPath();
    ctx.moveTo(px - 6 * u, py - 2 * u);
    ctx.lineTo(px - 15 * u, py);
    ctx.moveTo(px + 6 * u, py - 2 * u);
    ctx.lineTo(px + 14 * u, py);
    ctx.stroke();
  } else if (classId === 'reefclaw') {
    ctx.fillStyle = '#b04a3e';
    ctx.beginPath();
    ctx.arc(px, top + 8 * u, 9 * u, Math.PI, 0);
    ctx.fill();
    for (const sideSign of [-1, 1]) {
      ctx.fillStyle = '#c95547';
      ctx.beginPath();
      ctx.ellipse(px + sideSign * 17 * u, top + 24 * u, 8 * u, 6 * u, sideSign * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = cls.cloak;
      ctx.beginPath();
      ctx.moveTo(px + sideSign * 17 * u, top + 24 * u);
      ctx.lineTo(px + sideSign * 26 * u, top + 16 * u);
      ctx.lineTo(px + sideSign * 24 * u, top + 27 * u);
      ctx.closePath();
      ctx.fill();
    }
  } else if (classId === 'slinger') {
    ctx.fillStyle = cls.colour;
    ctx.fillRect(px - 9 * u, top + 1 * u, 18 * u, 5 * u);
    ctx.strokeStyle = '#d8c8a8';
    ctx.lineWidth = 2.2 * u;
    ctx.beginPath();
    ctx.moveTo(px + 10 * u, top + 24 * u);
    ctx.quadraticCurveTo(px + 24 * u, top + 6 * u, px + 16 * u, top - 4 * u);
    ctx.stroke();
    ctx.fillStyle = '#e8e3d5';
    ctx.beginPath();
    ctx.arc(px + 16 * u, top - 4 * u, 3.6 * u, 0, Math.PI * 2);
    ctx.fill();
  } else if (classId === 'shellback') {
    ctx.fillStyle = '#5c6b52';
    ctx.beginPath();
    ctx.ellipse(px - 4 * u, top + 28 * u, 19 * u, 24 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3f4c38';
    ctx.lineWidth = 2 * u;
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.ellipse(px - 4 * u, top + 28 * u, (14 - i * 4) * u, (19 - i * 5) * u, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#e8c39a';
    ctx.beginPath();
    ctx.arc(px + 12 * u, top + 12 * u, 7 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4a3a26';
    ctx.lineWidth = 4.4 * u;
    ctx.beginPath();
    ctx.moveTo(px + 14 * u, top + 30 * u);
    ctx.lineTo(px + 24 * u, top + 12 * u);
    ctx.stroke();
    ctx.fillStyle = '#6b5230';
    roundRect(ctx, px + 19 * u, top + 2 * u, 11 * u, 13 * u, 3 * u);
    ctx.fill();
  } else if (classId === 'misthag') {
    ctx.fillStyle = 'rgba(190, 208, 224, 0.75)';
    ctx.beginPath();
    ctx.moveTo(px - 11 * u, top + 16 * u);
    ctx.quadraticCurveTo(px, top - 14 * u, px + 11 * u, top + 16 * u);
    ctx.quadraticCurveTo(px, top + 24 * u, px - 11 * u, top + 16 * u);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#cfe0ee';
    ctx.lineWidth = 2 * u;
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.moveTo(px + 8 * u, top + 26 * u + i * 5 * u);
      ctx.lineTo(px + 21 * u, top + 20 * u + i * 5 * u);
      ctx.stroke();
    }
  } else if (classId === 'bell') {
    ctx.fillStyle = '#8a744a';
    ctx.beginPath();
    ctx.moveTo(px - 20 * u, py - 4 * u);
    ctx.quadraticCurveTo(px - 18 * u, top + 6 * u, px - 8 * u, top);
    ctx.lineTo(px + 8 * u, top);
    ctx.quadraticCurveTo(px + 18 * u, top + 6 * u, px + 20 * u, py - 4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#5e4c2c';
    ctx.lineWidth = 2.4 * u;
    ctx.beginPath();
    ctx.moveTo(px - 19 * u, py - 12 * u);
    ctx.quadraticCurveTo(px, py - 6 * u, px + 19 * u, py - 12 * u);
    ctx.stroke();
    ctx.fillStyle = '#c9a86a';
    ctx.beginPath();
    ctx.arc(px, top - 3 * u, 5 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2f1a';
    ctx.beginPath();
    ctx.arc(px - 6 * u, top + 20 * u, 2.6 * u, 0, Math.PI * 2);
    ctx.arc(px + 6 * u, top + 20 * u, 2.6 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a2f1a';
    ctx.lineWidth = 2.2 * u;
    ctx.beginPath();
    ctx.arc(px, top + 30 * u, 7 * u, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
  ctx.restore();
}

function drawUnit(ctx, unit, view) {
  const anim = view.unitAnim.get(unit.id);
  const { px, py } = anim ? anim : tileCenter(unit.x, unit.y);
  const t = BOARD.tile;
  const isPlayer = unit.side === 'player';
  const boss = CLASSES[unit.classId].boss;
  const size = boss ? 84 : 56;

  // Ground shadow and side ring.
  ctx.fillStyle = 'rgba(6, 18, 28, 0.35)';
  ctx.beginPath();
  ctx.ellipse(px, py + t * 0.36, t * 0.34, t * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isPlayer ? 'rgba(87, 199, 212, 0.95)' : 'rgba(224, 101, 90, 0.95)';
  ctx.lineWidth = view.selected === unit ? 3.4 : 2.2;
  ctx.beginPath();
  ctx.ellipse(px, py + t * 0.36, t * 0.36, t * 0.15, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (view.selected === unit) {
    const pulse = 0.5 + Math.sin(view.time * 5) * 0.5;
    ctx.strokeStyle = `rgba(255, 220, 120, ${0.45 + pulse * 0.5})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(px, py + t * 0.36, t * (0.42 + pulse * 0.05), t * 0.19, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.save();
  if (unit.acted && view.state.phase === unit.side) ctx.globalAlpha = 0.55;
  if (anim && anim.flash > 0) {
    ctx.shadowColor = 'rgba(255, 90, 70, 0.95)';
    ctx.shadowBlur = 18 * anim.flash;
  }
  drawFigure(ctx, unit.classId, px, py + t * 0.38, size, isPlayer ? 1 : -1, view.time);
  ctx.restore();

  // HP bar with shield segment.
  const barW = boss ? 62 : 46;
  const barX = px - barW / 2;
  const barY = py - t * 0.52;
  ctx.fillStyle = 'rgba(8, 20, 30, 0.85)';
  roundRect(ctx, barX - 1.5, barY - 1.5, barW + 3, 9, 4);
  ctx.fill();
  const frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#6fce62' : frac > 0.25 ? '#f2b04e' : '#e0655a';
  if (frac > 0) {
    roundRect(ctx, barX, barY, barW * frac, 6, 3);
    ctx.fill();
  }
  const shield = shieldOf(unit);
  if (shield > 0) {
    ctx.fillStyle = '#57c7d4';
    roundRect(ctx, barX, barY, Math.min(barW, (shield / unit.maxHp) * barW), 6, 3);
    ctx.fill();
  }
  text(ctx, `${unit.hp}`, px, barY - 3, { size: 11, bold: true, align: 'center', colour: '#ffffff' });

  // Status pips under the bar.
  const kinds = Object.keys(unit.statuses);
  kinds.forEach((kind, i) => {
    const sx = px - (kinds.length - 1) * 7 + i * 14;
    ctx.fillStyle = STATUSES[kind].colour;
    ctx.beginPath();
    ctx.arc(sx, barY + 15, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,20,30,0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    text(ctx, kind[0].toUpperCase(), sx, barY + 18.5, { size: 8, bold: true, align: 'center', colour: '#10202e' });
  });
  if (unit.acted && view.state.phase === unit.side) {
    text(ctx, 'DONE', px, py + t * 0.52, { size: 10, bold: true, align: 'center', colour: DIM });
  }
}

// ---------------------------------------------------------------- board

function highlightTile(ctx, x, y, fill, stroke) {
  const px = BOARD.x + x * BOARD.tile;
  const py = BOARD.y + y * BOARD.tile;
  ctx.fillStyle = fill;
  ctx.fillRect(px + 1.5, py + 1.5, BOARD.tile - 3, BOARD.tile - 3);
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 2.5, py + 2.5, BOARD.tile - 5, BOARD.tile - 5);
  }
}

function drawBoard(ctx, view) {
  const { state } = view;
  // Frame.
  ctx.fillStyle = '#0d2436';
  roundRect(ctx, BOARD.x - 8, BOARD.y - 8, BOARD.w + 16, BOARD.h + 16, 14);
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.rect(BOARD.x, BOARD.y, BOARD.w, BOARD.h);
  ctx.clip();
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) drawTile(ctx, state, x, y, view.time);
  }

  // Movement range, then attack/skill targets above it.
  if (view.reachable) {
    for (const k of view.reachable.keys()) {
      const [x, y] = k.split(',').map(Number);
      if (view.selected && x === view.selected.x && y === view.selected.y) continue;
      highlightTile(ctx, x, y, 'rgba(72, 150, 255, 0.34)', 'rgba(140, 195, 255, 0.55)');
    }
  }
  if (view.targetTiles) {
    for (const { x, y, kind } of view.targetTiles) {
      const colours = {
        attack: ['rgba(232, 76, 60, 0.38)', 'rgba(255, 130, 110, 0.95)'],
        skill: ['rgba(183, 156, 237, 0.42)', 'rgba(210, 190, 255, 0.95)'],
        heal: ['rgba(90, 210, 120, 0.40)', 'rgba(150, 240, 170, 0.95)'],
      }[kind];
      highlightTile(ctx, x, y, colours[0], colours[1]);
    }
  }
  if (view.areaTiles) {
    for (const { x, y } of view.areaTiles) {
      highlightTile(ctx, x, y, 'rgba(255, 190, 70, 0.35)', 'rgba(255, 215, 130, 0.9)');
    }
  }
  // Path preview dots.
  if (view.path && view.path.length > 1) {
    ctx.fillStyle = 'rgba(255, 240, 200, 0.95)';
    for (const step of view.path.slice(1)) {
      const { px, py } = tileCenter(step.x, step.y);
      ctx.beginPath();
      ctx.arc(px, py, step === view.path[view.path.length - 1] ? 7 : 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(90, 60, 20, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  // Hover / keyboard cursor.
  const cursor = view.cursor;
  if (cursor) {
    const px = BOARD.x + cursor.x * BOARD.tile;
    const py = BOARD.y + cursor.y * BOARD.tile;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 2.6;
    const c = 13;
    for (const [cx, cy, dx, dy] of [[px, py, 1, 1], [px + BOARD.tile, py, -1, 1], [px, py + BOARD.tile, 1, -1], [px + BOARD.tile, py + BOARD.tile, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * c, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * c);
      ctx.stroke();
    }
  }

  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      if (state.map.grid[y][x] === 'L') drawLantern(ctx, x, y, view.time);
    }
  }
  // Units back-to-front so lower rows overlap correctly.
  const units = state.units.filter((u) => u.alive).slice().sort((a, b) => a.y - b.y);
  for (const unit of units) drawUnit(ctx, unit, view);

  // Projectiles and lightning flashes.
  for (const p of view.projectiles) {
    ctx.strokeStyle = p.colour;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const bolt of view.bolts) {
    ctx.strokeStyle = `rgba(230, 221, 255, ${Math.max(0, bolt.life)})`;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    let bx = bolt.x;
    let by = bolt.y - 130;
    ctx.moveTo(bx, by);
    while (by < bolt.y) {
      by += 22;
      bx += (hash2(Math.floor(bolt.x), Math.floor(by), 7) - 0.5) * 26;
      ctx.lineTo(bx, Math.min(by, bolt.y));
    }
    ctx.stroke();
  }
  // Fallen units fade where they dropped.
  for (const ghost of view.ghosts) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, ghost.life) * 0.75;
    drawFigure(ctx, ghost.classId, ghost.px, ghost.py + (1 - ghost.life) * 14, 56, ghost.side === 'player' ? 1 : -1, view.time);
    ctx.restore();
  }
  // Floating combat text.
  for (const f of view.floaters) {
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life));
    text(ctx, f.text, f.x, f.y, { size: f.size, bold: true, align: 'center', colour: f.colour });
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  if (view.banner) {
    const a = Math.max(0, Math.min(1, view.banner.life));
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(8, 22, 34, 0.78)';
    roundRect(ctx, BOARD.x + BOARD.w / 2 - 230, BOARD.y + 26, 460, 58, 12);
    ctx.fill();
    ctx.strokeStyle = PANEL_EDGE;
    ctx.stroke();
    text(ctx, view.banner.title, BOARD.x + BOARD.w / 2, BOARD.y + 54, { size: 27, bold: true, align: 'center', colour: GOLD });
    if (view.banner.sub) text(ctx, view.banner.sub, BOARD.x + BOARD.w / 2, BOARD.y + 76, { size: 14, align: 'center', colour: INK });
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------- panel

function drawButton(ctx, button, hoverId) {
  const { x, y, w, h } = button;
  const enabled = button.enabled !== false;
  ctx.fillStyle = !enabled ? 'rgba(40, 58, 74, 0.7)'
    : button.primary ? '#b97c26'
      : hoverId === button.id ? '#2a4d68' : '#1d3a50';
  roundRect(ctx, x, y, w, h, 9);
  ctx.fill();
  ctx.strokeStyle = enabled ? 'rgba(242, 176, 78, 0.65)' : 'rgba(120, 140, 155, 0.4)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(ctx, button.label, x + w / 2, y + (button.sub ? 30 : h / 2 + 5.5), {
    size: button.size || 15, bold: true, align: 'center',
    colour: enabled ? '#fff6e0' : '#7e93a5',
  });
  if (button.sub) {
    ctx.font = '12.5px Georgia, "Times New Roman", serif';
    wrap(ctx, button.sub, w - 28).slice(0, 3).forEach((line, i) => {
      text(ctx, line, x + w / 2, y + 52 + i * 16, { size: 12.5, align: 'center', colour: '#d8e4ee' });
    });
  }
}

function drawUnitCard(ctx, view, x, y, w) {
  const unit = view.cardUnit;
  if (!unit) {
    text(ctx, 'Select a warden (click or Tab).', x, y + 16, { size: 15, colour: DIM });
    text(ctx, 'Blue tiles: move.  Red: attack.', x, y + 38, { size: 14, colour: DIM });
    return y + 48;
  }
  const cls = CLASSES[unit.classId];
  // Portrait chip.
  ctx.fillStyle = 'rgba(255, 246, 224, 0.08)';
  roundRect(ctx, x, y, 58, 58, 10);
  ctx.fill();
  ctx.strokeStyle = unit.side === 'player' ? 'rgba(87,199,212,0.8)' : 'rgba(224,101,90,0.8)';
  ctx.stroke();
  drawFigure(ctx, unit.classId, x + 29, y + 52, 50, unit.side === 'player' ? 1 : -1, view.time);
  text(ctx, unit.name, x + 68, y + 20, { size: 18, bold: true, colour: cls.colour });
  text(ctx, `${cls.role}  ·  ${unit.side === 'player' ? 'Warden' : 'Raider'}`, x + 68, y + 40, { size: 13, colour: DIM });
  // HP bar.
  const barW = w - 68;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(ctx, x + 68, y + 46, barW, 9, 4);
  ctx.fill();
  ctx.fillStyle = unit.hp / unit.maxHp > 0.5 ? '#6fce62' : unit.hp / unit.maxHp > 0.25 ? GOLD : '#e0655a';
  roundRect(ctx, x + 68, y + 46, barW * Math.max(0, unit.hp / unit.maxHp), 9, 4);
  ctx.fill();
  text(ctx, `${unit.hp}/${unit.maxHp} HP`, x + w, y + 40, { size: 13, bold: true, align: 'right' });

  let cy = y + 76;
  const stats = [
    ['ATK', unit.atk], ['DEF', unit.def], ['SPD', unit.spd],
    ['MOVE', unit.move], ['RANGE', unit.range[0] === unit.range[1] ? `${unit.range[0]}` : `${unit.range[0]}-${unit.range[1]}`],
    ['KILLS', unit.kills],
  ];
  const cellW = w / 3;
  stats.forEach(([label, value], i) => {
    const sx = x + (i % 3) * cellW;
    const sy = cy + Math.floor(i / 3) * 30;
    text(ctx, label, sx, sy, { size: 11, bold: true, colour: DIM });
    text(ctx, `${value}`, sx + 52, sy, { size: 16, bold: true });
  });
  cy += 66;
  text(ctx, `Weapon: ${cls.weapon}`, x, cy, { size: 13.5, colour: INK });
  cy += 19;
  if (unit.skill) {
    const skill = SKILLS[unit.skill];
    const ready = unit.cooldown === 0;
    text(ctx, `Skill: ${skill.name}${ready ? ' — READY' : ` — ${unit.cooldown} round${unit.cooldown > 1 ? 's' : ''}`}`,
      x, cy, { size: 13.5, bold: true, colour: ready ? '#cdbcf5' : DIM });
    cy += 17;
    cy = wrappedText(ctx, skill.blurb, x, cy, w, 16, { size: 12.5, colour: DIM }) + 4;
  }
  const kinds = Object.keys(unit.statuses);
  if (kinds.length) {
    for (const kind of kinds) {
      const st = unit.statuses[kind];
      const detail = kind === 'shield' ? `absorbs ${st.amount}` : `${st.turns} round${st.turns > 1 ? 's' : ''} left`;
      text(ctx, `● ${STATUSES[kind].name} (${detail})`, x, cy, { size: 12.5, colour: STATUSES[kind].colour });
      cy += 16;
    }
    cy += 2;
  }
  const terrain = terrainAt(view.state, unit.x, unit.y);
  text(ctx, `Standing on: ${terrain.name}`, x, cy, { size: 12.5, colour: DIM });
  cy += 16;
  return cy;
}

function drawForecast(ctx, view, x, y, w) {
  const info = view.forecastInfo;
  if (!info) return y;
  const { attacker, defender, fc, skillName, healAmount } = info;
  ctx.fillStyle = 'rgba(120, 40, 30, 0.35)';
  const boxH = healAmount ? 92 : (fc.notes.length ? 138 : 120);
  roundRect(ctx, x - 6, y - 18, w + 12, boxH, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 150, 120, 0.55)';
  ctx.stroke();
  text(ctx, skillName ? `⚔ ${skillName}` : '⚔ DAMAGE FORECAST', x, y, { size: 13, bold: true, colour: '#ffb59d' });
  let cy = y + 22;
  if (healAmount) {
    text(ctx, `${attacker.name} → ${defender.name}`, x, cy, { size: 15, bold: true });
    cy += 21;
    text(ctx, `Restores ${healAmount} HP and grants Haste.`, x, cy, { size: 14, colour: '#a8e6b0' });
    return cy + 26;
  }
  text(ctx, `${attacker.name} → ${defender.name}`, x, cy, { size: 15, bold: true });
  cy += 22;
  const lethal = fc.lethal ? '  — LETHAL!' : '';
  text(ctx, `${fc.hit}% hit · ${fc.damage} dmg · ${fc.crit}% crit${lethal}`, x, cy,
    { size: 16, bold: true, colour: fc.lethal ? '#ff9d8a' : INK });
  cy += 20;
  if (fc.notes.length) {
    text(ctx, fc.notes.join(' · '), x, cy, { size: 12.5, colour: DIM });
    cy += 18;
  }
  if (fc.counter) {
    text(ctx, fc.lethal
      ? 'No counter — the target falls first.'
      : `Counter: ${fc.counter.hit}% hit · ${fc.counter.damage} dmg back at you.`,
    x, cy, { size: 13.5, colour: '#ffb59d' });
    cy += 18;
  } else {
    text(ctx, 'No counter-attack.', x, cy, { size: 13.5, colour: '#a8e6b0' });
    cy += 18;
  }
  text(ctx, 'Click the target again (or Confirm) to strike.', x, cy, { size: 12, colour: DIM });
  return cy + 22;
}

function drawPanel(ctx, view) {
  panel(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h);
  const x = PANEL.x + 16;
  const w = PANEL.w - 32;
  let y = PANEL.y + 26;
  text(ctx, view.state.map.name, x, y, { size: 17, bold: true, colour: GOLD });
  y += 20;
  y = wrappedText(ctx, view.state.map.objective, x, y, w, 17, { size: 13.5, colour: INK }) + 8;
  ctx.strokeStyle = PANEL_EDGE;
  ctx.beginPath();
  ctx.moveTo(x, y - 4);
  ctx.lineTo(x + w, y - 4);
  ctx.stroke();
  y = drawUnitCard(ctx, view, x, y + 4, w);
  y = drawForecast(ctx, view, x, y + 16, w);

  // Action buttons (rects computed by main, drawn here).
  for (const button of view.buttons) {
    if (button.zone === 'panel') drawButton(ctx, button, view.hoverButton);
  }

  if (view.hoverTerrain && TERRAIN[view.hoverTerrain]) {
    const terrain = TERRAIN[view.hoverTerrain];
    const short = {
      'Shoal sand': 'open ground', 'Kelp thicket': 'cover -22% hit, +1 def, cost 2',
      'Lantern rock': 'high ground +12% hit, +1 range, cost 2',
      'Tide mud': 'cost 2, -1 def', 'Deep channel': 'only the Runner wades it',
      'Causeway planks': 'bridge — no cover', 'The Lantern': 'adjacent wardens mend 3 HP',
    }[terrain.name] || '';
    text(ctx, `⌖ ${terrain.name} — ${short}`, x, PANEL.y + PANEL.h - 112,
      { size: 11.5, colour: DIM });
  }
  // Battle log fills the space between the card/forecast and the button rows.
  const logTop = Math.min(y + 14, PANEL.y + PANEL.h - 196);
  text(ctx, 'BATTLE LOG', x, logTop, { size: 12, bold: true, colour: DIM });
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 2, logTop + 6, w + 4, PANEL.y + PANEL.h - 108 - logTop);
  ctx.clip();
  ctx.font = '13px Georgia, "Times New Roman", serif';
  const lines = [];
  for (const entry of view.state.log) {
    const colour = entry.kind === 'good' ? '#a8e6b0' : entry.kind === 'bad' ? '#ffab9d'
      : entry.kind === 'story' ? '#ffd977' : '#c7d5e0';
    for (const line of wrap(ctx, entry.text, w)) lines.push({ line, colour });
  }
  const maxLines = Math.max(2, Math.floor((PANEL.y + PANEL.h - 112 - logTop) / 17));
  const shown = lines.slice(-maxLines);
  shown.forEach((entry, i) => {
    text(ctx, entry.line, x, logTop + 24 + i * 17, { size: 13, colour: entry.colour });
  });
  ctx.restore();
}

// ---------------------------------------------------------------- chrome

function drawHeader(ctx, view) {
  const { state } = view;
  text(ctx, '⚓ TIDEWATCH: LANTERN SHOAL', 24, 40, { size: 26, bold: true, colour: GOLD });
  const phaseText = state.phase === 'player' ? 'YOUR PHASE — move & act with each warden'
    : state.phase === 'enemy' ? 'RAIDER PHASE — hold the line…'
      : state.outcome === 'victory' ? 'MAP CLEARED' : 'THE LANTERN FALLS';
  const info = `Round ${state.round}   ·   ${phaseText}   ·   Raiders left: ${state.units.filter((u) => u.alive && u.side === 'enemy').length}`;
  text(ctx, info, STAGE_W - 24, 40, { size: 17, bold: true, align: 'right', colour: state.phase === 'player' ? '#a8e6b0' : '#ffab9d' });
}

function drawTurnStrip(ctx, view) {
  panel(ctx, STRIP.x, STRIP.y, STRIP.w, STRIP.h);
  const { state } = view;
  text(ctx, 'TURN ORDER', STRIP.x + 16, STRIP.y + 24, { size: 12, bold: true, colour: DIM });
  text(ctx, state.phase === 'player' ? '▶ Wardens act now — fastest first'
    : state.phase === 'enemy' ? '▶ Raiders act now' : '▶ The battle is decided',
    STRIP.x + 110, STRIP.y + 24, { size: 13, bold: true, colour: state.phase === 'player' ? '#a8e6b0' : '#ffab9d' });
  const order = turnOrder(state);
  const chipW = Math.max(58, Math.min(86, (STRIP.w - 362) / Math.max(1, order.length) - 7));
  const startX = STRIP.x + 16;
  order.forEach((unit, i) => {
    const cx = startX + i * (chipW + 7);
    const cy = STRIP.y + 34;
    if (cx + chipW > STRIP.x + STRIP.w - 330) return;
    const active = state.phase === unit.side && !unit.acted;
    ctx.fillStyle = view.selected === unit ? 'rgba(242,176,78,0.30)'
      : active ? 'rgba(255,246,224,0.13)' : 'rgba(255,246,224,0.04)';
    roundRect(ctx, cx, cy, chipW, 62, 9);
    ctx.fill();
    ctx.strokeStyle = unit.side === 'player' ? 'rgba(87,199,212,0.75)' : 'rgba(224,101,90,0.75)';
    ctx.lineWidth = view.selected === unit ? 2.4 : 1.3;
    ctx.stroke();
    ctx.save();
    if (unit.acted && state.phase === unit.side) ctx.globalAlpha = 0.45;
    drawFigure(ctx, unit.classId, cx + 22, cy + 52, 42, unit.side === 'player' ? 1 : -1, view.time);
    ctx.restore();
    text(ctx, CLASSES[unit.classId].name.split(' ').slice(-1)[0], cx + 34, cy + 22, { size: chipW < 78 ? 10.5 : 12, bold: true });
    text(ctx, `SPD ${unit.spd}`, cx + 34, cy + 38, { size: 11, colour: DIM });
    text(ctx, `${unit.hp} HP`, cx + 34, cy + 53, { size: 11.5, bold: true, colour: unit.hp / unit.maxHp > 0.35 ? '#a8e6b0' : '#ffab9d' });
    if (unit.acted && state.phase === unit.side) {
      text(ctx, '✓', cx + chipW - 13, cy + 18, { size: 14, bold: true, colour: DIM });
    }
    if (i < order.length - 1 && cx + chipW + 7 < STRIP.x + STRIP.w - 330) {
      text(ctx, '›', cx + chipW + 1, cy + 38, { size: 16, bold: true, colour: DIM });
    }
  });
  // Controls cheat-sheet at the strip's right end.
  const hx = STRIP.x + STRIP.w - 318;
  const help = [
    'Click: select / move / target    Tab: next warden',
    'Arrows/WASD + Enter: keyboard play   Esc: undo move',
    'E: end turn   Space: wait   P: pause   M: mute',
    'Kelp = cover · Rock = high ground · Mud = slow',
  ];
  help.forEach((line, i) => text(ctx, line, hx, STRIP.y + 30 + i * 19, { size: 12.5, colour: DIM }));
  for (const button of view.buttons) {
    if (button.zone === 'strip') drawButton(ctx, button, view.hoverButton);
  }
}

// ---------------------------------------------------------------- overlays

function overlayShade(ctx, alpha = 0.72) {
  ctx.fillStyle = `rgba(5, 15, 24, ${alpha})`;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
}

function drawTitle(ctx, view) {
  overlayShade(ctx, 0.62);
  const cx = STAGE_W / 2;
  text(ctx, '⚓ TIDEWATCH', cx, 168, { size: 76, bold: true, align: 'center', colour: GOLD });
  text(ctx, 'L A N T E R N   S H O A L', cx, 212, { size: 30, bold: true, align: 'center', colour: INK });
  text(ctx, 'A turn-based tactics game of five wardens, one lantern, and the raiders who want its oil.',
    cx, 252, { size: 17, align: 'center', colour: DIM });
  // The five wardens on parade.
  const parade = ['warden', 'harpooner', 'keeper', 'stormcaller', 'runner'];
  parade.forEach((classId, i) => {
    const px = cx - 260 + i * 130;
    drawFigure(ctx, classId, px, 392, 92, 1, view.time + i);
    text(ctx, CLASSES[classId].name, px, 420, { size: 14.5, bold: true, align: 'center', colour: CLASSES[classId].colour });
    text(ctx, CLASSES[classId].role, px, 440, { size: 12.5, align: 'center', colour: DIM });
  });
  const lines = [
    'Each round: move every warden (blue tiles), then attack, use a skill, guard, or wait.',
    'Check the damage forecast before you strike — kelp gives cover, rock gives high ground,',
    'mud slows, deep channels stop everyone but the Skiff Runner. Then the raiders answer.',
    'Clear three maps — Lantern Shoal, the Broken Causeway, and Bell Reef — to win the night.',
  ];
  lines.forEach((line, i) => text(ctx, line, cx, 486 + i * 24, { size: 16, align: 'center', colour: INK }));
  text(ctx, 'CHOOSE YOUR WATCH', cx, 612, { size: 14, bold: true, align: 'center', colour: DIM });
  for (const button of view.buttons) {
    if (button.zone === 'title') drawButton(ctx, button, view.hoverButton);
  }
  text(ctx, 'Mouse or keyboard (1 / 2 / 3). Sound on recommended — M mutes.',
    cx, 812, { size: 13.5, align: 'center', colour: DIM });
}

function drawEndOverlay(ctx, view) {
  const { state } = view;
  overlayShade(ctx, 0.8);
  const cx = STAGE_W / 2;
  const victory = view.screen === 'victory' || view.screen === 'mapclear';
  const title = view.screen === 'victory' ? '🏮 THE LANTERN STAYS LIT'
    : view.screen === 'mapclear' ? 'MAP CLEARED!'
      : '🌊 THE LANTERN FALLS';
  text(ctx, title, cx, 250, { size: 54, bold: true, align: 'center', colour: victory ? GOLD : '#ff9d8a' });
  const sub = view.screen === 'victory'
    ? 'The Drowned Bell is silent, the raiders scattered, and every ship in the channel sails safe tonight.'
    : view.screen === 'mapclear'
      ? `${state.map.name} is safe. Your wardens mend 40% of their wounds and press on.`
      : 'The last warden falls and the shoal goes dark. The tide will bring another chance.';
  wrappedText(ctx, sub, cx, 296, 860, 26, { size: 18, colour: INK, align: 'center' });
  // Campaign scorecard.
  const stats = view.campaignStats;
  const rows = [
    ['Maps cleared', `${view.mapsCleared} / ${MAPS.length}`],
    ['Rounds fought', `${stats.roundsPlayed}`],
    ['Damage dealt', `${stats.damageDealt}`],
    ['Damage taken', `${stats.damageTaken}`],
    ['Healing done', `${stats.healing}`],
    ['Wardens standing', `${state.units.filter((u) => u.alive && u.side === 'player').length} / 5`],
  ];
  const boxW = 460;
  panel(ctx, cx - boxW / 2, 356, boxW, rows.length * 34 + 28);
  rows.forEach(([label, value], i) => {
    const ry = 392 + i * 34;
    text(ctx, label, cx - boxW / 2 + 28, ry, { size: 16, colour: DIM });
    text(ctx, value, cx + boxW / 2 - 28, ry, { size: 17, bold: true, align: 'right' });
  });
  // Surviving wardens.
  const survivors = state.units.filter((u) => u.side === 'player');
  survivors.forEach((unit, i) => {
    const px = cx - 260 + i * 130;
    ctx.save();
    if (!unit.alive) ctx.globalAlpha = 0.3;
    drawFigure(ctx, unit.classId, px, 686, 76, 1, view.time + i);
    ctx.restore();
    text(ctx, unit.alive ? `${unit.hp} HP · ${unit.kills} kills` : 'fallen', px, 710,
      { size: 13, bold: true, align: 'center', colour: unit.alive ? '#a8e6b0' : '#ffab9d' });
  });
  for (const button of view.buttons) {
    if (button.zone === 'end') drawButton(ctx, button, view.hoverButton);
  }
}

function drawPause(ctx, view) {
  overlayShade(ctx, 0.7);
  const cx = STAGE_W / 2;
  text(ctx, '⏸ PAUSED', cx, 240, { size: 48, bold: true, align: 'center', colour: GOLD });
  const lines = [
    'HOW TO PLAY',
    'Your phase: each warden may move once (blue tiles) and take one action.',
    'Attack (red targets) — always read the forecast: hit %, damage, crit, and the counter.',
    'Skills charge over rounds: Aegis shields, Mend heals, Chain Tempest arcs, Venom poisons.',
    'Guard for +3 defence, or Wait. Esc undoes a move before you act. E ends your phase.',
    '',
    'TERRAIN',
    'Kelp thicket: -22% enemy hit, +1 defence, costs 2.   Lantern rock: +12% hit, +1 range, costs 2.',
    'Tide mud: costs 2, -1 defence.   Deep channel: only the Skiff Runner wades it.',
    'Wardens beside the Lantern mend 3 HP each round. Spread out when the Bell tolls!',
  ];
  lines.forEach((line, i) => {
    const heading = line === 'HOW TO PLAY' || line === 'TERRAIN';
    text(ctx, line, cx, 300 + i * 27, {
      size: heading ? 17 : 15.5, bold: heading, align: 'center', colour: heading ? GOLD : INK,
    });
  });
  for (const button of view.buttons) {
    if (button.zone === 'pause') drawButton(ctx, button, view.hoverButton);
  }
}

/** Paint one frame from the view object main.js assembled. */
export function drawScene(ctx, view) {
  // Night-harbour backdrop.
  const bg = ctx.createLinearGradient(0, 0, 0, STAGE_H);
  bg.addColorStop(0, '#10283c');
  bg.addColorStop(0.55, '#0c1e30');
  bg.addColorStop(1, '#081826');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  // Distant stars / harbour sparks.
  ctx.fillStyle = 'rgba(220, 235, 250, 0.5)';
  for (let i = 0; i < 70; i += 1) {
    const sx = hash2(i, 3, 11) * STAGE_W;
    const sy = hash2(i, 5, 13) * 120;
    ctx.globalAlpha = 0.25 + hash2(i, 7, 17) * 0.6;
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;

  ctx.save();
  if (view.shake > 0) {
    ctx.translate((Math.random() - 0.5) * view.shake, (Math.random() - 0.5) * view.shake);
  }
  drawHeader(ctx, view);
  drawBoard(ctx, view);
  drawPanel(ctx, view);
  drawTurnStrip(ctx, view);
  ctx.restore();

  if (view.screen === 'title') drawTitle(ctx, view);
  else if (view.screen === 'paused') drawPause(ctx, view);
  else if (view.screen === 'mapclear' || view.screen === 'victory' || view.screen === 'defeat') drawEndOverlay(ctx, view);
}
