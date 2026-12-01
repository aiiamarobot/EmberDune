import { runtime } from '../state/store';
import type { CastTier, ClassId, EnemyRole, HeroPoseKind } from '../types/game';
import { drawFactionEnemySprite, getEnemyLungeDist } from './enemyArt';

export const PX = 2;
const SPX = 1.5;
const OL = '#0b0b12';

function mk(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  x.imageSmoothingEnabled = false;
  return [c, x];
}

function R(x: CanvasRenderingContext2D, c: string, a: number, b: number, w = 1, h = 1): void {
  x.fillStyle = c;
  x.fillRect(a | 0, b | 0, w | 0, h | 0);
}

function L(
  x: CanvasRenderingContext2D,
  c: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t = 1,
): void {
  x0 |= 0;
  y0 |= 0;
  x1 |= 0;
  y1 |= 0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  for (;;) {
    R(x, c, x0, y0, t, t);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * e;
    if (e2 >= dy) {
      e += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      e += dx;
      y0 += sy;
    }
  }
}

function disc(x: CanvasRenderingContext2D, c: string, cx: number, cy: number, r: number): void {
  for (let j = -r; j <= r; j++) {
    for (let i = -r; i <= r; i++) {
      if (i * i + j * j <= r * r + r * 0.5) R(x, c, cx + i, cy + j, 1, 1);
    }
  }
}

function sh(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const k = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${k(16)},${k(8)},${k(0)})`;
}

interface ToneRamp {
  d2: string;
  d1: string;
  m: string;
  l1: string;
  l2: string;
}

function pal(hex: string): ToneRamp {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const cl = (v: number) => Math.max(0, Math.min(255, v | 0));
  const c = (rr: number, gg: number, bb: number) => `rgb(${cl(rr)},${cl(gg)},${cl(bb)})`;
  return {
    d2: c(r * 0.48, g * 0.45, b * 0.56 + 10),
    d1: c(r * 0.72, g * 0.7, b * 0.8 + 6),
    m: hex,
    l1: c(r * 1.18 + 14, g * 1.16 + 10, b * 1.08 + 4),
    l2: c(r * 1.38 + 28, g * 1.34 + 22, b * 1.2 + 12),
  };
}

function DR(x: CanvasRenderingContext2D, c1: string, c2: string, ax: number, ay: number, w: number, h: number): void {
  R(x, c1, ax, ay, w, h);
  x.fillStyle = c2;
  for (let j = 0; j < h; j++) {
    for (let i = j & 1; i < w; i += 2) {
      x.fillRect(ax + i, ay + j, 1, 1);
    }
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function outline(c: HTMLCanvasElement, x: CanvasRenderingContext2D, col: string): void {
  const w = c.width;
  const h = c.height;
  const d = x.getImageData(0, 0, w, h);
  const a = d.data;
  const o = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) o[i] = a[i * 4 + 3] > 0 ? 1 : 0;
  const sel = col === 'sel';
  const n = sel ? 0 : parseInt(col.slice(1), 16);
  const tr = n >> 16;
  const tg = (n >> 8) & 255;
  const tb = n & 255;
  for (let y = 0; y < h; y++) {
    for (let X = 0; X < w; X++) {
      const i = y * w + X;
      if (o[i]) continue;
      let nr = -1;
      if (X > 0 && o[i - 1]) nr = i - 1;
      else if (X < w - 1 && o[i + 1]) nr = i + 1;
      else if (y > 0 && o[i - w]) nr = i - w;
      else if (y < h - 1 && o[i + w]) nr = i + w;
      if (nr < 0) continue;
      if (sel) {
        const k = nr * 4;
        a[i * 4] = Math.max(12, (a[k] * 0.34) | 0);
        a[i * 4 + 1] = Math.max(10, (a[k + 1] * 0.3) | 0);
        a[i * 4 + 2] = Math.max(22, (a[k + 2] * 0.42 + 8) | 0);
        a[i * 4 + 3] = 255;
      } else {
        a[i * 4] = tr;
        a[i * 4 + 1] = tg;
        a[i * 4 + 2] = tb;
        a[i * 4 + 3] = 255;
      }
    }
  }
  x.putImageData(d, 0, 0);
}

const cache = new Map<string, HTMLCanvasElement>();
function sprite(
  key: string,
  W: number,
  H: number,
  fn: (x: CanvasRenderingContext2D) => void,
  ol = 'sel',
): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) {
    const [cv, x] = mk(W, H);
    fn(x);
    outline(cv, x, ol);
    cache.set(key, cv);
    c = cv;
  }
  return c;
}

function white(src: HTMLCanvasElement, key: string): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) {
    const [cv, x] = mk(src.width, src.height);
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'source-in';
    R(x, '#fff', 0, 0, src.width, src.height);
    cache.set(key, cv);
    c = cv;
  }
  return c;
}

interface HumanOpts {
  skin?: string;
  top: string;
  pants?: string;
  boots?: string;
  trim?: string;
  cape?: string | null;
  eye?: string;
  hd?: (x: CanvasRenderingContext2D) => void;
}

export function resolveHeroPose(
  classId: ClassId,
  skillId?: string,
  vfxType?: string,
): HeroPoseKind {
  const sid = skillId || '';
  const v = vfxType || '';

  if (classId === 'warrior') {
    if (sid === 'w_a2' || sid === 'w_c2') return 'shield_bash';
    if (sid === 'w_a4') return 'whirlwind';
    if (sid === 'w_b2' || sid === 'w_b4' || sid === 'w_c3' || sid === 'w_k3' || v === 'cross_red') {
      return 'cross';
    }
    if (
      sid === 'w_a3' ||
      sid === 'w_b3' ||
      sid === 'w_c4' ||
      sid === 'w_k2' ||
      sid === 'w_k4' ||
      v === 'grave_lava' ||
      v === 'slam_earth'
    ) {
      return 'overhead_slam';
    }
    return 'cleave';
  }

  if (classId === 'wizard') {
    if (sid === 'wz_c3' || v === 'heal_aura') return 'sanctuary';
    if (sid === 'wz_a2' || sid === 'wz_c4' || v === 'slam_earth') return 'ground_eruption';
    if (
      sid === 'wz_a3' ||
      sid === 'wz_a4' ||
      sid === 'wz_b1' ||
      sid === 'wz_b2' ||
      sid === 'wz_b3' ||
      sid === 'wz_b4' ||
      sid === 'wz_k1' ||
      sid === 'wz_k2' ||
      sid === 'wz_k4' ||
      v === 'lightning' ||
      v === 'meteor' ||
      v === 'cataclysm'
    ) {
      return 'sky_call';
    }
    return 'cast_bolt';
  }

  if (classId === 'ninja') {
    if (sid === 'n_c1') return 'throw';
    if (sid === 'n_a3' || sid === 'n_c2' || sid === 'n_c3' || v === 'shadow_stomp') {
      return 'vanish_drop';
    }
    if (
      sid === 'n_a4' ||
      sid === 'n_b2' ||
      sid === 'n_b4' ||
      sid === 'n_c4' ||
      sid === 'n_k1' ||
      sid === 'n_k2' ||
      sid === 'n_k4' ||
      v === 'behead_crimson' ||
      v === 'serpent_sura'
    ) {
      return 'iaijutsu_draw';
    }
    return 'twin_slash';
  }

  if (classId === 'striker') {
    if (sid === 's_c3' || sid === 's_k1' || sid === 's_k4' || v === 'slam_earth' || v === 'echo_clones') {
      return 'earth_breaker';
    }
    if (sid === 's_a2' || sid === 's_b1' || sid === 's_b2' || sid === 's_c1' || sid === 's_c2') {
      return 'uppercut_kick';
    }
    if (
      sid === 's_a3' ||
      sid === 's_a4' ||
      sid === 's_b4' ||
      sid === 's_c4' ||
      sid === 's_k2' ||
      sid === 's_k3' ||
      v === 'wolf_dash' ||
      v === 'spiral_gold'
    ) {
      return 'beast_lunge';
    }
    return 'straight_punch';
  }

  // Archer
  if (sid === 'a_k4' || v === 'greatbow_blast') return 'solar_full_draw';
  if (sid === 'a_a3' || sid === 'a_b4' || sid === 'a_c2' || sid === 'a_k3' || v === 'arrow_rain') {
    return 'sky_volley';
  }
  if (sid === 'a_a2' || sid === 'a_b2' || sid === 'a_b3' || sid === 'a_c3' || sid === 'a_k2' || v === 'arrow_fan') {
    return 'evasive_fan';
  }
  return 'quick_shot';
}

export function resolveHeroAtkDur(
  pose: HeroPoseKind,
  twistKind?: 'awakening' | 'succession',
  tier?: CastTier,
  isBasic = false,
): number {
  if (isBasic) return 0.24;

  let base = 0.37;
  if (tier === 'awakening' || twistKind === 'awakening') {
    base = 0.56;
  } else if (tier === 'finisher' || twistKind === 'succession') {
    base = 0.49;
  } else if (tier === 'combo') {
    base = 0.43;
  }

  if (
    pose === 'overhead_slam' ||
    pose === 'iaijutsu_draw' ||
    pose === 'earth_breaker' ||
    pose === 'solar_full_draw' ||
    pose === 'sky_call'
  ) {
    base += 0.04;
  } else if (pose === 'whirlwind' || pose === 'vanish_drop' || pose === 'sanctuary') {
    base += 0.02;
  }
  return base;
}

type StrideKey =
  | 'idle0'
  | 'idle1'
  | 'run0'
  | 'run1'
  | 'run2'
  | 'run3'
  | 'combat_wide'
  | 'kneel'
  | 'leap';

type ArmMode =
  | 'idle'
  | 'windup_back'
  | 'windup_high'
  | 'thrust_fwd'
  | 'swing_low'
  | 'cross_slash'
  | 'sky_raise'
  | 'crouch_channel'
  | 'uppercut_sky'
  | 'full_draw';

interface HeroSpriteState {
  stride: StrideKey;
  arm: ArmMode;
  pose: HeroPoseKind;
  beat: number; // 0 = neutral, 1 = windup, 2 = active smear, 3 = peak hold, 4 = recovery
  k: number; // 0 = base, 1 = awakened, 2 = succession
}

interface HumanOpts {
  skin?: string;
  top: string;
  pants?: string;
  boots?: string;
  trim?: string;
  cape?: string | null;
  eye?: string;
  hd?: (x: CanvasRenderingContext2D) => void;
}

interface HumanPoseResult {
  hx: number;
  hy: number;
  ox: number;
  oy: number;
  leanX: number;
  dropY: number;
}

function getStrideGeometry(stride: StrideKey, arm: ArmMode) {
  let leanX = 0;
  let dropY = 0;
  let backLegX = 0;
  let frontLegX = 0;
  let backLegLift = 0;
  let frontLegLift = 0;
  let capeSweep = 0;
  let offSwing = 0;

  switch (stride) {
    case 'idle1':
      dropY = 1;
      capeSweep = 1;
      break;
    case 'run0':
      leanX = 2;
      backLegX = -4;
      frontLegX = 4;
      backLegLift = 1;
      capeSweep = 4;
      offSwing = 4;
      break;
    case 'run1':
      leanX = 2;
      dropY = -1;
      backLegX = -1;
      frontLegX = 1;
      frontLegLift = 2;
      capeSweep = 5;
      offSwing = 1;
      break;
    case 'run2':
      leanX = 2;
      backLegX = 3;
      frontLegX = -3;
      frontLegLift = 1;
      capeSweep = 4;
      offSwing = -3;
      break;
    case 'run3':
      leanX = 2;
      dropY = -1;
      backLegX = 1;
      frontLegX = -1;
      backLegLift = 2;
      capeSweep = 5;
      offSwing = -1;
      break;
    case 'combat_wide':
      leanX = 2;
      dropY = 1;
      backLegX = -3;
      frontLegX = 3;
      capeSweep = 3;
      break;
    case 'kneel':
      leanX = 1;
      dropY = 3;
      backLegX = -3;
      frontLegX = 4;
      backLegLift = 1;
      capeSweep = 3;
      break;
    case 'leap':
      leanX = 1;
      dropY = -3;
      backLegX = -2;
      frontLegX = 2;
      backLegLift = 3;
      frontLegLift = 4;
      capeSweep = 5;
      break;
    default:
      break;
  }

  if (arm === 'windup_back') leanX -= 2;
  else if (arm === 'thrust_fwd' || arm === 'cross_slash') leanX += 2;
  else if (arm === 'crouch_channel') dropY += 2;

  return { leanX, dropY, backLegX, frontLegX, backLegLift, frontLegLift, capeSweep, offSwing };
}

function human(
  x: CanvasRenderingContext2D,
  o: HumanOpts,
  stride: StrideKey,
  arm: ArmMode,
): HumanPoseResult {
  const {
    skin = '#f5cfa8',
    top,
    pants = '#1f2937',
    boots = '#18181b',
    trim = '#fbbf24',
    cape = null,
    eye = '#2563eb',
  } = o;

  const tp = pal(top);
  const pn = pal(pants);
  const bt = pal(boots);
  const skD = '#d49d76';
  const skD2 = '#b37955';
  const skH = '#ffe8d1';

  const g = getStrideGeometry(stride, arm);
  const lx = g.leanX;
  const dy = g.dropY;

  if (cape) {
    const cp = pal(cape);
    const sw = g.capeSweep + (arm === 'thrust_fwd' || arm === 'cross_slash' ? 2 : 0);
    for (let i = 0; i < 28; i++) {
      const cx = 18 + Math.round(lx * 0.4) - (i >> 2) - Math.round((sw * i) / 22);
      const cw = 11 + (i >> 1);
      const cy = 20 + dy + i;
      if (cy >= 64) continue;
      R(x, i % 5 === 0 ? cp.d2 : cp.d1, cx, cy, cw, 1);
      if (i < 24) R(x, i % 3 === 0 ? cp.l1 : cp.m, cx + 1, cy, Math.max(3, cw - 5), 1);
      if (i % 2 === 0 && i < 20) R(x, cp.l2, cx + 1, cy, 2, 1);
    }
  }

  // Back leg
  const blx = 21 + g.backLegX;
  const bly = 36 + dy - g.backLegLift;
  R(x, pn.d2, blx, bly, 4, 12);
  R(x, pn.d1, blx + 1, bly + 1, 2, 9);
  R(x, bt.d2, blx - 1, bly + 12, 5, 13 - Math.min(3, g.backLegLift));
  R(x, bt.d1, blx, bly + 13, 3, 10 - Math.min(3, g.backLegLift));
  R(x, bt.m, blx - 1, bly + 12, 5, 2);
  R(x, bt.d2, blx - 2, bly + 24 - Math.min(3, g.backLegLift), 7, 3);
  R(x, '#09090b', blx - 2, bly + 26 - Math.min(3, g.backLegLift), 7, 1);

  // Front leg
  const flx = 27 + g.frontLegX;
  const fly = 36 + dy - g.frontLegLift;
  R(x, pn.d1, flx, fly, 5, 12);
  R(x, pn.m, flx + 1, fly + 1, 3, 10);
  R(x, pn.l1, flx + 2, fly + 2, 1, 6);
  R(x, bt.d1, flx, fly + 12, 5, 14 - Math.min(3, g.frontLegLift));
  R(x, bt.m, flx + 1, fly + 13, 3, 11 - Math.min(3, g.frontLegLift));
  R(x, bt.l1, flx + 2, fly + 14, 1, 8 - Math.min(3, g.frontLegLift));
  R(x, bt.l2, flx, fly + 12, 5, 2);
  R(x, trim, flx, fly + 17, 5, 1);
  R(x, bt.m, flx, fly + 25 - Math.min(3, g.frontLegLift), 8, 3);
  R(x, bt.l1, flx + 2, fly + 25 - Math.min(3, g.frontLegLift), 4, 1);
  R(x, '#09090b', flx, fly + 27 - Math.min(3, g.frontLegLift), 8, 1);

  // Torso
  R(x, tp.d2, 20 + lx, 20 + dy, 14, 5);
  R(x, tp.d1, 21 + lx, 25 + dy, 12, 7);
  DR(x, tp.m, tp.d1, 22 + lx, 21 + dy, 10, 9);
  R(x, tp.l1, 23 + lx, 21 + dy, 6, 6);
  R(x, tp.l2, 24 + lx, 22 + dy, 3, 3);
  R(x, tp.d1, 20 + lx, 32 + dy, 13, 5);
  R(x, tp.m, 22 + lx, 32 + dy, 9, 4);
  R(x, '#3f2a1d', 21 + lx, 30 + dy, 11, 2);
  R(x, trim, 26 + lx, 30 + dy, 3, 2);
  R(x, '#fef3c7', 27 + lx, 30 + dy, 1, 1);

  // Off-hand (left/back) arm
  let ox = 18 + lx;
  let oy = 34 + dy;
  if (arm === 'cross_slash' || arm === 'uppercut_sky') {
    R(x, tp.d2, 18 + lx, 21 + dy, 4, 4);
    R(x, tp.d1, 14 + lx, 17 + dy, 4, 4);
    R(x, skD, 12 + lx, 15 + dy, 3, 3);
    ox = 13 + lx;
    oy = 16 + dy;
  } else if (arm === 'full_draw') {
    R(x, tp.d2, 21 + lx, 19 + dy, 4, 4);
    R(x, tp.d1, 24 + lx, 18 + dy, 4, 3);
    R(x, skD, 27 + lx, 18 + dy, 3, 3);
    ox = 28 + lx;
    oy = 19 + dy;
  } else if (arm === 'crouch_channel') {
    R(x, tp.d2, 19 + lx, 22 + dy, 3, 6);
    R(x, tp.d1, 21 + lx, 27 + dy, 3, 5);
    R(x, skD, 23 + lx, 31 + dy, 3, 3);
    ox = 24 + lx;
    oy = 32 + dy;
  } else if (arm === 'sky_raise') {
    R(x, tp.d2, 19 + lx, 18 + dy, 3, 5);
    R(x, tp.d1, 17 + lx, 13 + dy, 3, 5);
    R(x, skD, 16 + lx, 11 + dy, 3, 3);
    ox = 17 + lx;
    oy = 12 + dy;
  } else {
    const sw = g.offSwing;
    R(x, tp.d2, 18 + lx, 21 + dy, 3, 7);
    R(x, tp.d1, 17 + lx + sw, 27 + dy, 3, 6);
    R(x, skD, 17 + lx + sw, 33 + dy, 3, 3);
    ox = 18 + lx + sw;
    oy = 34 + dy;
  }

  // Neck & Head
  R(x, skD2, 25 + lx, 17 + dy, 5, 3);
  R(x, skD, 26 + lx, 18 + dy, 3, 2);
  R(x, skH, 27 + lx, 19 + dy, 2, 1);

  R(x, skin, 23 + lx, 5 + dy, 10, 7);
  R(x, skin, 24 + lx, 12 + dy, 8, 3);
  R(x, skin, 25 + lx, 15 + dy, 6, 2);
  R(x, skin, 26 + lx, 17 + dy, 4, 1);
  R(x, skH, 24 + lx, 7 + dy, 5, 4);
  R(x, skD, 31 + lx, 8 + dy, 2, 6);
  R(x, skD, 25 + lx, 15 + dy, 5, 2);
  R(x, skD2, 26 + lx, 16 + dy, 4, 1);
  R(x, skin, 21 + lx, 10 + dy, 2, 3);
  R(x, skD, 22 + lx, 11 + dy, 1, 1);

  // Eyes & facial highlights
  R(x, '#1e1b4b', 26 + lx, 10 + dy, 2, 1);
  R(x, '#f8fafc', 26 + lx, 11 + dy, 1, 2);
  R(x, eye, 27 + lx, 11 + dy, 1, 2);
  R(x, '#fff', 27 + lx, 11 + dy, 1, 1);
  R(x, '#1e1b4b', 30 + lx, 10 + dy, 3, 1);
  R(x, '#f8fafc', 30 + lx, 11 + dy, 1, 2);
  R(x, eye, 31 + lx, 11 + dy, 2, 2);
  R(x, '#fff', 31 + lx, 11 + dy, 1, 1);
  R(x, skD, 29 + lx, 13 + dy, 1, 1);
  R(x, '#fca5a5', 25 + lx, 13 + dy, 1, 1);
  R(x, '#fca5a5', 31 + lx, 13 + dy, 1, 1);
  R(x, '#be7a66', 28 + lx, 15 + dy, 2, 1);

  if (o.hd) {
    x.save();
    x.translate(lx, dy);
    o.hd(x);
    x.restore();
  }

  // Front/weapon arm
  let hx = 35 + lx;
  let hy = 34 + dy;
  switch (arm) {
    case 'windup_back':
      R(x, tp.m, 27 + lx, 20 + dy, 4, 4);
      R(x, tp.l1, 22 + lx, 17 + dy, 5, 4);
      R(x, skin, 19 + lx, 16 + dy, 3, 3);
      hx = 20 + lx;
      hy = 17 + dy;
      break;
    case 'windup_high':
      R(x, tp.m, 30 + lx, 16 + dy, 3, 6);
      R(x, tp.l1, 28 + lx, 10 + dy, 3, 6);
      R(x, skin, 26 + lx, 7 + dy, 3, 3);
      hx = 27 + lx;
      hy = 8 + dy;
      break;
    case 'sky_raise':
      R(x, tp.m, 32 + lx, 18 + dy, 3, 6);
      R(x, tp.l1, 35 + lx, 13 + dy, 3, 5);
      R(x, skin, 37 + lx, 10 + dy, 3, 3);
      hx = 38 + lx;
      hy = 11 + dy;
      break;
    case 'uppercut_sky':
      R(x, tp.m, 33 + lx, 19 + dy, 3, 5);
      R(x, tp.l1, 35 + lx, 13 + dy, 4, 6);
      R(x, skin, 37 + lx, 9 + dy, 3, 3);
      hx = 38 + lx;
      hy = 10 + dy;
      break;
    case 'thrust_fwd':
    case 'full_draw':
      R(x, tp.m, 32 + lx, 21 + dy, 5, 3);
      R(x, tp.l1, 37 + lx, 21 + dy, 6, 3);
      R(x, skin, 43 + lx, 21 + dy, 3, 3);
      hx = 44 + lx;
      hy = 22 + dy;
      break;
    case 'cross_slash':
      R(x, tp.m, 33 + lx, 19 + dy, 5, 3);
      R(x, tp.l1, 38 + lx, 16 + dy, 4, 4);
      R(x, skin, 41 + lx, 15 + dy, 3, 3);
      hx = 42 + lx;
      hy = 16 + dy;
      break;
    case 'swing_low':
      R(x, tp.m, 33 + lx, 22 + dy, 4, 5);
      R(x, tp.l1, 36 + lx, 26 + dy, 5, 4);
      R(x, skin, 40 + lx, 29 + dy, 3, 3);
      hx = 41 + lx;
      hy = 30 + dy;
      break;
    case 'crouch_channel':
      R(x, tp.m, 32 + lx, 22 + dy, 3, 6);
      R(x, tp.l1, 34 + lx, 27 + dy, 3, 5);
      R(x, skin, 35 + lx, 31 + dy, 3, 3);
      hx = 36 + lx;
      hy = 32 + dy;
      break;
    default: {
      const sw = -Math.round(g.offSwing * 0.7);
      R(x, tp.m, 32 + lx, 21 + dy, 3, 7);
      R(x, tp.l1, 33 + lx + sw, 27 + dy, 3, 6);
      R(x, skin, 34 + lx + sw, 33 + dy, 3, 3);
      hx = 35 + lx + sw;
      hy = 34 + dy;
      break;
    }
  }

  return { hx, hy, ox, oy, leanX: lx, dropY: dy };
}

function smearArc(
  x: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  outer: string,
  inner: string,
  steps = 12,
): void {
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const a = a0 + (a1 - a0) * u;
    const px = Math.round(cx + Math.cos(a) * r);
    const py = Math.round(cy + Math.sin(a) * r * 0.85);
    const w = u > 0.25 && u < 0.8 ? 3 : 2;
    R(x, outer, px - 1, py - 1, w, w);
    if (u > 0.35 && u < 0.85) R(x, inner, px, py, 1, 1);
  }
}

const CLS: Record<ClassId, (x: CanvasRenderingContext2D, A: HeroSpriteState) => void> = {
  warrior: (x, A) => {
    const awk = A.k === 1;
    const suc = A.k === 2;
    const pos = human(
      x,
      {
        top: awk ? '#b91c1c' : '#991b2e',
        pants: '#27272a',
        boots: '#475569',
        trim: awk || suc ? '#fde047' : '#fbbf24',
        cape: awk ? '#be123c' : '#7f1d1d',
        eye: awk ? '#fbbf24' : '#dc2626',
        hd: (gx) => {
          R(gx, '#451a03', 21, 3, 13, 5);
          R(gx, '#78350f', 23, 4, 8, 2);
          R(gx, '#b45309', 25, 4, 4, 1);
          R(gx, '#451a03', 20, 6, 3, 8);
          R(gx, '#451a03', 32, 6, 2, 5);
          R(gx, '#451a03', 24, 7, 2, 2);
          R(gx, '#451a03', 29, 7, 2, 2);
          R(gx, awk ? '#fbbf24' : '#94a3b8', 22, 6, 11, 2);
          R(gx, '#fff', 24, 6, 4, 1);
          R(gx, '#f43f5e', 28, 6, 2, 2);
        },
      },
      A.stride,
      A.arm,
    );

    const { hx, hy, ox, oy, leanX: lx, dropY: dy } = pos;
    if (awk) {
      L(x, '#f43f5e', 16 + lx, 20 + dy, 7 + lx, 10 + dy, 2);
      L(x, '#fde047', 16 + lx, 21 + dy, 9 + lx, 13 + dy, 1);
      L(x, '#f43f5e', 15 + lx, 25 + dy, 8 + lx, 22 + dy, 2);
    } else if (suc) {
      R(x, '#fde047', 17 + lx, 20 + dy, 2, 12);
    }

    // Shield (pulled forward during shield_bash)
    const shX = A.pose === 'shield_bash' && A.beat >= 2 ? 33 + lx : 22 + lx;
    const shY = A.pose === 'shield_bash' && A.beat >= 2 ? 19 + dy : 21 + dy;
    DR(x, awk ? '#475569' : '#64748b', '#94a3b8', shX, shY, 10, 8);
    R(x, '#e2e8f0', shX + 2, shY + 1, 5, 4);
    R(x, awk || suc ? '#fde047' : '#fbbf24', shX + 4, shY + 2, 2, 5);
    if (A.pose === 'shield_bash' && A.beat === 2) {
      R(x, '#fbbf24', shX + 11, shY - 2, 3, 12);
      R(x, '#fffbeb', shX + 12, shY, 1, 8);
    }

    // Pauldrons
    R(x, '#475569', 17 + lx, 19 + dy, 6, 6);
    R(x, awk ? '#f43f5e' : '#94a3b8', 18 + lx, 19 + dy, 5, 4);
    R(x, '#f1f5f9', 19 + lx, 20 + dy, 3, 1);
    R(x, '#475569', 30 + lx, 19 + dy, 7, 6);
    R(x, awk ? '#f43f5e' : '#94a3b8', 31 + lx, 19 + dy, 5, 4);
    R(x, '#f1f5f9', 32 + lx, 20 + dy, 3, 1);

    // Weapon tip vector by pose & beat (distinct beat 2 strike vs beat 3 follow-through)
    const len = awk ? 32 : 26;
    let dx = 7;
    let tipY = -len;
    if (A.pose === 'overhead_slam') {
      if (A.beat === 1) {
        dx = -5;
        tipY = -len;
      } else if (A.beat === 2) {
        dx = len - 1;
        tipY = 13;
      } else if (A.beat === 3) {
        dx = len - 4;
        tipY = 24;
      } else {
        dx = len - 8;
        tipY = 10;
      }
    } else if (A.pose === 'whirlwind') {
      if (A.beat === 2) {
        dx = -len + 2;
        tipY = 1;
      } else if (A.beat === 3) {
        dx = len;
        tipY = -4;
      } else {
        dx = len - 6;
        tipY = -12;
      }
    } else if (A.pose === 'cross') {
      if (A.beat === 1) {
        dx = -8;
        tipY = -len + 4;
      } else if (A.beat === 2) {
        dx = len;
        tipY = -9;
        L(x, '#fb7185', ox, oy, ox + 20, oy + 12, 2);
      } else if (A.beat === 3) {
        dx = len - 3;
        tipY = 14;
        L(x, '#fda4af', ox, oy, ox + 17, oy - 12, 2);
      } else {
        dx = 12;
        tipY = -12;
      }
    } else if (A.pose === 'shield_bash') {
      if (A.beat === 1) {
        dx = -10;
        tipY = -len + 8;
      } else if (A.beat === 2) {
        dx = len - 10;
        tipY = -10;
      } else if (A.beat === 3) {
        dx = len - 2;
        tipY = 6;
      }
    } else if (A.beat === 1) {
      dx = -9;
      tipY = -len + 6;
    } else if (A.beat === 2) {
      dx = len;
      tipY = 7;
    } else if (A.beat === 3) {
      dx = len - 3;
      tipY = 18;
    } else {
      dx = 14;
      tipY = -12;
    }

    const tx = hx + dx;
    const ty = hy + tipY;
    L(x, '#09090b', hx, hy, tx, ty, awk ? 5 : 4);
    L(x, awk ? '#f43f5e' : '#94a3b8', hx, hy, tx, ty, awk ? 4 : 3);
    L(x, awk ? '#fde047' : '#f8fafc', hx + 1, hy, tx + 1, ty, 1);
    R(x, '#fbbf24', hx - 3, hy - 2, awk ? 9 : 7, 2);
    R(x, '#78350f', hx - 1, hy, 2, 3);
    R(x, '#fbbf24', hx - 1, hy + 3, 2, 2);

    // Baked pixel weapon smears on active beat + follow-through glint
    if (A.beat === 2) {
      const sc = awk ? '#fbbf24' : '#fb7185';
      if (A.pose === 'overhead_slam') {
        smearArc(x, hx + 4, hy + 2, awk ? 27 : 22, -1.4, 0.55, sc, '#fff', 14);
      } else if (A.pose === 'whirlwind') {
        smearArc(x, 27 + lx, 26 + dy, 25, -0.4, Math.PI + 0.5, sc, '#fff', 16);
      } else if (A.pose === 'cross') {
        L(x, sc, hx - 2, hy - 14, hx + 20, hy + 8, 3);
        L(x, '#fff', hx, hy - 14, hx + 20, hy + 6, 1);
        L(x, sc, hx - 2, hy + 10, hx + 20, hy - 12, 3);
      } else if (A.pose === 'cleave') {
        smearArc(x, hx - 4, hy - 2, awk ? 25 : 21, -0.95, 0.75, sc, '#fff', 12);
      }
    } else if (A.beat === 3) {
      const sc = awk ? '#fde047' : '#fda4af';
      R(x, sc, tx - 1, ty - 1, 3, 3);
      R(x, '#ffffff', tx, ty, 1, 1);
    }
  },

  wizard: (x, A) => {
    const awk = A.k === 1;
    const suc = A.k === 2;
    const pos = human(
      x,
      {
        top: awk ? '#4338ca' : '#1d4ed8',
        pants: '#1e3a8a',
        boots: '#172554',
        trim: awk || suc ? '#fde047' : '#fbbf24',
        cape: awk ? '#312e81' : '#1e40af',
        eye: awk ? '#fde047' : '#38bdf8',
        hd: (gx) => {
          R(gx, '#cbd5e1', 21, 8, 3, 11);
          R(gx, '#f1f5f9', 22, 9, 1, 8);
          R(gx, '#cbd5e1', 32, 8, 2, 9);
          R(gx, awk ? '#312e81' : '#1e3a8a', 17, 7, 21, 3);
          R(gx, awk ? '#38bdf8' : '#3b82f6', 19, 7, 15, 1);
          R(gx, '#1d4ed8', 21, 3, 12, 5);
          R(gx, '#2563eb', 23, 0, 8, 4);
          R(gx, '#60a5fa', 25, 1, 4, 2);
          R(gx, '#fbbf24', 21, 6, 12, 2);
          R(gx, '#fef08a', 26, 6, 3, 1);
        },
      },
      A.stride,
      A.arm,
    );

    const { hx, hy, ox, oy, leanX: lx, dropY: dy } = pos;
    if (awk) {
      const floatUp = A.pose === 'sky_call' || A.pose === 'sanctuary' ? -5 : 0;
      for (let i = 0; i < 6; i++) {
        const a = i * 1.047 + (A.beat === 2 ? 0.5 : 0);
        R(x, i % 2 ? '#38bdf8' : '#fb923c', 16 + lx + Math.cos(a) * 4, 13 + dy + floatUp + Math.sin(a) * 6, 2, 2);
      }
    }

    DR(x, '#1e3a8a', awk ? '#4338ca' : '#1d4ed8', 20 + lx, 34 + dy, 14, 16);
    R(x, '#3b82f6', 23 + lx, 35 + dy, 5, 13);
    R(x, '#60a5fa', 24 + lx, 36 + dy, 2, 10);
    R(x, awk || suc ? '#fde047' : '#fbbf24', 26 + lx, 22 + dy, 2, 27);
    R(x, '#fbbf24', 20 + lx, 49 + dy, 14, 2);

    if (awk) {
      const sx = A.beat === 2 ? hx + 12 : A.beat === 3 ? hx + 7 : hx + 3;
      const sy = A.pose === 'sky_call' ? hy - 16 : A.beat === 2 ? hy - 4 : A.beat === 3 ? hy - 12 : hy - 12;
      disc(x, '#0ea5e9', sx, sy, A.beat === 2 ? 5 : 4);
      disc(x, '#bae6fd', sx - 1, sy - 1, 2);
      R(x, '#fff', sx - 1, sy - 2, 2, 2);

      const fx = A.pose === 'sky_call' || A.pose === 'sanctuary' ? ox - 2 : A.beat === 3 ? ox + 4 : 14 + lx;
      const fy = A.pose === 'sky_call' || A.pose === 'sanctuary' ? oy - 8 : A.beat === 3 ? oy - 4 : 29 + dy;
      disc(x, '#f97316', fx, fy, A.beat === 2 ? 5 : 4);
      disc(x, '#fde047', fx - 1, fy - 1, 2);
      R(x, '#fff', fx - 1, fy - 1, 2, 2);
      if (A.beat === 2) {
        L(x, '#38bdf8', sx, sy, sx + 12, sy - 4, 2);
        L(x, '#fb923c', fx, fy, sx + 6, sy, 2);
      } else if (A.beat === 3) {
        L(x, '#7dd3fc', sx - 4, sy - 4, sx + 4, sy + 4, 1);
        L(x, '#fde047', fx - 3, fy - 3, fx + 3, fy + 3, 1);
      }
    } else {
      let tx = hx + 4;
      let ty = hy - 25;
      if (A.pose === 'cast_bolt') {
        if (A.beat === 2) {
          tx = hx + 16;
          ty = hy - 6;
        } else if (A.beat === 3) {
          tx = hx + 6;
          ty = hy - 24;
        }
      } else if (A.pose === 'sky_call' || A.pose === 'sanctuary') {
        tx = A.beat === 3 ? hx + 10 : hx + 2;
        ty = A.beat === 3 ? hy - 18 : hy - 29;
      } else if (A.pose === 'ground_eruption') {
        if (A.beat === 2) {
          tx = hx + 10;
          ty = hy + 12;
        } else if (A.beat === 3) {
          tx = hx + 6;
          ty = hy + 6;
        }
      }
      L(x, '#78350f', hx - 1, hy + 13, tx, ty, 2);
      L(x, '#b45309', hx - 1, hy + 9, tx, ty + 2, 1);
      disc(x, suc ? '#fde047' : '#0ea5e9', tx, ty - 2, A.beat === 2 ? 5 : 4);
      disc(x, '#bae6fd', tx - 1, ty - 3, 2);
      R(x, '#fff', tx - 1, ty - 4, 2, 2);
      if (A.beat === 2) {
        disc(x, '#7dd3fc', tx + 7, ty - 3, 3);
        R(x, '#fff', tx + 7, ty - 3, 2, 2);
        L(x, '#38bdf8', tx + 2, ty - 2, tx + 14, ty - 2, 2);
      } else if (A.beat === 3) {
        R(x, '#bae6fd', tx - 4, ty - 2, 2, 2);
        R(x, '#bae6fd', tx + 3, ty - 2, 2, 2);
      }
    }
  },

  ninja: (x, A) => {
    const awk = A.k === 1;
    const suc = A.k === 2;
    const pos = human(
      x,
      {
        top: awk ? '#581c87' : '#3b0764',
        pants: '#18181b',
        boots: '#09090b',
        trim: awk || suc ? '#e879f9' : '#a855f7',
        cape: awk ? '#9333ea' : '#be123c',
        eye: awk ? '#f43f5e' : '#c084fc',
        hd: (gx) => {
          R(gx, '#e2e8f0', 21, 3, 13, 5);
          R(gx, '#f8fafc', 23, 2, 4, 3);
          R(gx, '#cbd5e1', 20, 6, 3, 7);
          R(gx, '#18181b', 24, 13, 9, 4);
          R(gx, '#3f3f46', 25, 13, 6, 1);
          R(gx, awk ? '#a855f7' : '#e11d48', 22, 7, 11, 2);
          R(gx, '#fff', 24, 7, 3, 1);
          L(gx, awk ? '#c084fc' : '#e11d48', 21, 8, 12, 18, 2);
          L(gx, '#be123c', 20, 10, 10, 23, 1);
        },
      },
      A.stride,
      A.arm,
    );

    const { hx, hy, leanX: lx, dropY: dy } = pos;
    if (awk) {
      const fan = A.pose === 'iaijutsu_draw' && A.beat >= 2 ? 5 : 0;
      for (let i = 0; i < 3; i++) {
        L(x, '#334155', 22 + lx, 26 + dy, 9 + lx + i * 2 - fan, 9 + dy + i * 4 - fan, 2);
        R(x, '#c084fc', 8 + lx + i * 2 - fan, 8 + dy + i * 4 - fan, 2, 2);
      }
    }

    L(x, awk || suc ? '#e879f9' : '#a855f7', 21 + lx, 21 + dy, 31 + lx, 30 + dy, 1);
    L(x, '#a855f7', 31 + lx, 21 + dy, 21 + lx, 30 + dy, 1);
    R(x, '#7e22ce', 21 + lx, 29 + dy, 11, 3);

    const b = awk ? '#e9d5ff' : suc ? '#fde68a' : '#e2e8f0';
    let b1x = hx + 8;
    let b1y = hy - (awk ? 20 : 16);
    if (A.pose === 'iaijutsu_draw') {
      if (A.beat === 1) {
        b1x = hx - 12;
        b1y = hy + 2;
      } else if (A.beat === 2) {
        b1x = hx + (awk ? 24 : 20);
        b1y = hy - 2;
      } else if (A.beat === 3) {
        // Reverse-grip sheath flick behind back
        b1x = hx - 14;
        b1y = hy + 9;
      }
    } else if (A.pose === 'throw' && A.beat >= 2) {
      if (A.beat === 2) {
        L(x, '#c084fc', hx + 2, hy, hx + 19, hy - 2, 2);
        R(x, '#fff', hx + 16, hy - 3, 3, 3);
      }
      b1x = hx + 8;
      b1y = A.beat === 3 ? hy + 10 : hy - 10;
    } else if (A.beat === 2) {
      b1x = hx + 17;
      b1y = hy - 3;
    } else if (A.beat === 3) {
      b1x = hx + 12;
      b1y = hy + 10;
    }

    L(x, '#09090b', hx, hy, b1x, b1y, 3);
    L(x, b, hx, hy, b1x, b1y, 2);
    L(x, '#fff', hx + 1, hy, b1x, b1y, 1);

    // Off-hand shortsword
    const obx = A.beat === 2 ? 33 + lx : A.beat === 3 ? 28 + lx : 11 + lx;
    const oby = A.beat === 2 ? 17 + dy : A.beat === 3 ? 37 + dy : 25 + dy;
    L(x, b, 17 + lx, 35 + dy, obx, oby, 2);

    if (A.beat === 2 && A.pose !== 'throw') {
      const sc = A.pose === 'iaijutsu_draw' ? '#f43f5e' : '#c084fc';
      if (A.pose === 'iaijutsu_draw') {
        L(x, sc, hx - 4, hy, hx + 25, hy - 2, 3);
        L(x, '#fff', hx, hy, hx + 24, hy - 2, 1);
      } else {
        smearArc(x, hx + 2, hy - 4, 18, -1.0, 0.9, sc, '#fff', 11);
      }
    }
  },

  striker: (x, A) => {
    const awk = A.k === 1;
    const suc = A.k === 2;
    const pos = human(
      x,
      {
        top: awk ? '#b45309' : '#d97706',
        pants: '#292524',
        boots: '#451a03',
        trim: awk || suc ? '#fef08a' : '#fde68a',
        cape: awk ? '#f59e0b' : null,
        eye: awk ? '#fde047' : '#f59e0b',
        hd: (gx) => {
          R(gx, '#ea580c', 21, 4, 13, 4);
          R(gx, '#c2410c', 21, 1, 3, 4);
          R(gx, '#f97316', 26, 0, 4, 4);
          R(gx, '#c2410c', 31, 2, 3, 3);
          R(gx, awk ? '#fde047' : '#f8fafc', 22, 7, 11, 2);
          R(gx, '#cbd5e1', 21, 8, 2, 3);
        },
      },
      A.stride,
      A.arm,
    );

    const { hx, hy, ox, oy, leanX: lx, dropY: dy } = pos;
    if (awk) {
      R(x, '#fbbf24', 18 + lx, 15 + dy, 3, 5);
      R(x, '#fef08a', 19 + lx, 13 + dy, 2, 4);
      R(x, '#fbbf24', 33 + lx, 15 + dy, 3, 5);
      R(x, '#fef08a', 33 + lx, 13 + dy, 2, 4);
    }

    R(x, '#f5cfa8', 24 + lx, 21 + dy, 6, 9);
    R(x, '#d49d76', 26 + lx, 22 + dy, 1, 7);
    R(x, '#d49d76', 25 + lx, 25 + dy, 4, 1);
    R(x, '#1c1917', 21 + lx, 30 + dy, 11, 2);
    R(x, '#fde68a', 26 + lx, 30 + dy, 2, 2);

    const g = awk ? '#fef08a' : suc ? '#fde047' : '#fbbf24';
    const sz = awk ? 8 : 7;
    R(x, '#b45309', hx - 3, hy - 3, sz, sz);
    R(x, g, hx - 2, hy - 2, sz - 2, sz - 2);
    R(x, '#fff', hx, hy - 1, 2, 1);

    const ohx =
      A.beat === 3 && (A.pose === 'straight_punch' || A.pose === 'beast_lunge')
        ? hx - 4
        : ox - 2;
    const ohy =
      A.beat === 3 && (A.pose === 'straight_punch' || A.pose === 'beast_lunge')
        ? hy + 4
        : oy - 2;
    R(x, '#b45309', ohx, ohy, sz - 1, sz - 1);
    R(x, g, ohx + 1, ohy + 1, sz - 3, sz - 3);

    if (A.beat === 2) {
      if (A.pose === 'uppercut_kick') {
        smearArc(x, hx - 2, hy + 6, 17, -1.65, 0.15, '#f59e0b', '#fffbeb', 10);
      } else if (A.pose === 'earth_breaker') {
        R(x, '#fbbf24', hx - 3, hy - 14, 5, 14);
        R(x, '#fff', hx - 1, hy - 12, 2, 12);
      } else {
        L(x, '#fbbf24', hx - 14, hy - 2, hx - 3, hy - 2, 2);
        L(x, '#fde68a', hx - 12, hy + 1, hx - 3, hy + 1, 2);
        L(x, '#fff', hx - 10, hy, hx + 6, hy, 1);
      }
    } else if (A.beat === 3) {
      R(x, '#fef08a', hx + 3, hy - 1, 3, 2);
    }
  },

  archer: (x, A) => {
    const awk = A.k === 1;
    const suc = A.k === 2;
    const pos = human(
      x,
      {
        top: awk ? '#047857' : '#059669',
        pants: '#44403c',
        boots: '#292524',
        trim: awk || suc ? '#fde047' : '#d6d3d1',
        cape: awk ? '#10b981' : '#065f46',
        eye: awk ? '#a7f3d0' : '#10b981',
        hd: (gx) => {
          R(gx, '#fde047', 21, 5, 13, 5);
          R(gx, '#eab308', 20, 8, 3, 18);
          R(gx, '#fef08a', 21, 9, 1, 14);
          R(gx, '#fde047', 32, 8, 2, 10);
          R(gx, '#047857', 21, 3, 13, 4);
          R(gx, awk ? '#34d399' : '#10b981', 23, 3, 7, 2);
          R(gx, awk ? '#fef08a' : '#f8fafc', 22, 0, 5, 3);
          R(gx, '#fbbf24', 21, 6, 13, 1);
        },
      },
      A.stride,
      A.arm,
    );

    const { hx, hy, leanX: lx, dropY: dy } = pos;
    R(x, '#78350f', 16 + lx, 18 + dy, 4, 10);
    R(x, '#f8fafc', 16 + lx, 15 + dy, 1, 3);
    R(x, '#f8fafc', 18 + lx, 15 + dy, 1, 3);
    L(x, '#78350f', 22 + lx, 21 + dy, 31 + lx, 31 + dy, 1);

    const bx = hx + (A.beat === 3 ? 0 : 2);
    const by = hy - (A.beat === 3 ? 5 : 2);
    const skyTilt = A.pose === 'sky_volley' || (A.beat === 3 && A.pose === 'solar_full_draw');
    const P = awk
      ? [
          [0, -22],
          [4, -15],
          [6, -6],
          [6, 0],
          [6, 6],
          [4, 15],
          [0, 22],
        ]
      : [
          [0, -18],
          [3, -12],
          [4, -5],
          [4, 0],
          [4, 5],
          [3, 12],
          [0, 18],
        ];

    const rotPt = (px: number, py: number): [number, number] => {
      if (!skyTilt) return [bx + px, by + py];
      const cos = 0.78;
      const sin = -0.62;
      return [Math.round(bx + px * cos - py * sin), Math.round(by + px * sin + py * cos)];
    };

    for (let i = 0; i < 6; i++) {
      const [x0, y0] = rotPt(P[i][0], P[i][1]);
      const [x1, y1] = rotPt(P[i + 1][0], P[i + 1][1]);
      L(x, awk ? '#fbbf24' : '#92400e', x0, y0, x1, y1, 2);
    }
    const [gx0, gy0] = rotPt(awk ? 5 : 3, -5);
    const [gx1, gy1] = rotPt(awk ? 5 : 3, 5);
    L(x, awk ? '#34d399' : '#fbbf24', gx0, gy0, gx1, gy1, 2);

    const drawPull = A.beat === 1 ? -7 : A.beat === 2 ? -5 : A.beat === 3 ? 3 : 1;
    const [st0x, st0y] = rotPt(0, P[0][1]);
    const [st1x, st1y] = rotPt(0, P[6][1]);
    const [midX, midY] = rotPt(drawPull, 0);
    L(x, awk ? '#a7f3d0' : '#e5e7eb', st0x, st0y, midX, midY, 1);
    L(x, awk ? '#a7f3d0' : '#e5e7eb', midX, midY, st1x, st1y, 1);

    if (A.beat === 1 || A.beat === 2) {
      const [tipX, tipY] = rotPt(A.beat === 2 ? 23 : 14, 0);
      L(x, awk || suc ? '#fde047' : '#f1f5f9', midX, midY, tipX, tipY, A.beat === 2 ? 2 : 1);
      R(x, A.pose === 'solar_full_draw' ? '#fbbf24' : '#34d399', tipX - 1, tipY - 1, 4, 3);
    } else if (A.beat === 3) {
      const [fx, fy] = rotPt(9, 0);
      R(x, awk ? '#fde047' : '#34d399', fx - 1, fy - 1, 3, 3);
    }
  },
};

const ARCH: Array<[RegExp, string]> = [
  [/beetle|bee/, 'bug'],
  [/wolf/, 'wolf'],
  [/imp/, 'imp'],
  [/fogan|naga|catfish/, 'fish'],
  [/goblin/, 'gob'],
  [/skeleton|witmirth/, 'bone'],
  [/golem|guardian|destroyer/, 'golem'],
  [/shadow|assassin|knight/, 'shade'],
];
const BASE: Record<string, string> = {
  bug: '#65a30d',
  wolf: '#64748b',
  imp: '#be123c',
  fish: '#0d9488',
  gob: '#65a30d',
  bone: '#e2e8f0',
  golem: '#78716c',
  shade: '#6d28d9',
};
const SOLD = ['#475569', '#881337', '#4338ca', '#9a3412', '#a16207', '#1e3a8a'];

const E: Record<string, (x: CanvasRenderingContext2D, c: string, f: number, a: number, p?: number) => void> = {
  bug: (x, c, f, a) => {
    const p = pal(c);
    DR(x, p.d1, p.m, 12, 34, 28, 15);
    R(x, p.d2, 12, 44, 28, 5);
    R(x, p.m, 14, 31, 24, 12);
    R(x, p.l1, 17, 32, 14, 5);
    R(x, p.l2, 20, 33, 7, 2);
    R(x, p.d2, 22, 32, 1, 15);
    R(x, p.d2, 30, 32, 1, 15);
    R(x, p.d1, 36, 35, 11, 10);
    R(x, p.m, 37, 36, 8, 6);
    R(x, '#f43f5e', 42, 38, 3, 3);
    R(x, '#fff', 43, 38, 1, 1);
    for (let i = 0; i < 3; i++) L(x, '#1c1917', 16 + i * 8, 48, 13 + i * 8 - ((i + f) % 2) * 2, 59, 2);
    L(x, '#1c1917', 39, 34, 46, 28, 1);
    L(x, '#1c1917', 42, 35, 50, 31, 1);
    DR(x, '#bae6fd', '#e0f2fe', 14, 23 - f * 2, 15, 8);
    DR(x, '#e0f2fe', '#fff', 22, 21 + f * 2, 12, 7);
    if (a) {
      R(x, '#fbbf24', 6, 40, 8, 4);
      R(x, '#fef08a', 7, 41, 4, 2);
    }
  },
  wolf: (x, c, f, a) => {
    const p = pal(c);
    const o = f ? 3 : 0;
    DR(x, p.d1, p.m, 10, 34, 28, 13);
    R(x, p.m, 12, 31, 24, 11);
    R(x, p.l1, 15, 32, 15, 4);
    R(x, p.d2, 10, 44, 26, 4);
    R(x, p.m, 33, 22, 13, 13);
    R(x, p.l1, 34, 23, 8, 5);
    R(x, p.d1, 43, 27, 9, 7);
    R(x, '#0f172a', 50, 27, 3, 3);
    R(x, p.d1, 34, 16, 4, 7);
    R(x, p.l1, 35, 17, 2, 4);
    R(x, p.m, 40, 17, 4, 6);
    R(x, '#f43f5e', 41, 26, 3, 2);
    R(x, '#fff', 41, 26, 1, 1);
    R(x, p.d2, 13 + o, 46, 4, 15);
    R(x, p.d1, 19 - o, 48, 4, 14);
    R(x, p.d1, 30 + o, 46, 4, 15);
    R(x, p.m, 35 - o, 48, 4, 14);
    L(x, p.m, 10, 34, 3, a ? 20 : 28, 3);
    if (a) R(x, '#fff', 46, 33, 4, 3);
  },
  imp: (x, c, f, a) => {
    const p = pal(c);
    DR(x, p.d2, p.d1, 11, 22, 9, 14);
    DR(x, p.d2, p.d1, 36, 22, 9, 14);
    R(x, p.m, 20, 17, 16, 14);
    R(x, p.l1, 22, 18, 8, 5);
    R(x, '#fde68a', 20, 11, 3, 7);
    R(x, '#fde68a', 33, 11, 3, 7);
    R(x, '#fff', 21, 12, 1, 4);
    R(x, '#facc15', 26, 23, 3, 2);
    R(x, '#facc15', 31, 23, 3, 2);
    DR(x, p.d1, p.m, 21, 31, 14, 15);
    R(x, '#451a03', 21, 42, 14, 4);
    R(x, p.d2, 22 - f * 2, 46, 4, 15);
    R(x, p.d2, 30 + f * 2, 47, 4, 15);
    L(x, '#78350f', 36, 40, a ? 52 : 40, a ? 40 : 14, 2);
    R(x, '#e2e8f0', a ? 50 : 38, a ? 38 : 11, 4, 5);
  },
  fish: (x, c, f, a) => {
    const p = pal(c);
    R(x, p.d1, 23, 7, 9, 7);
    R(x, p.l1, 25, 8, 5, 3);
    DR(x, p.m, p.l1, 19, 13, 18, 15);
    R(x, p.d1, 34, 19, 8, 7);
    R(x, '#fde047', 29, 18, 4, 4);
    R(x, '#0f172a', 31, 19, 2, 2);
    R(x, '#fff', 31, 19, 1, 1);
    DR(x, p.d1, p.m, 18, 28, 20, 19);
    R(x, '#bef264', 24, 30, 8, 12);
    R(x, p.d2, 14, 30, 5, 11);
    R(x, '#78350f', 21 - f * 2, 47, 5, 14);
    R(x, '#78350f', 30 + f * 2, 48, 5, 14);
    L(x, '#d6d3d1', 36, 39, a ? 52 : 39, a ? 39 : 13, 2);
    R(x, '#f1f5f9', a ? 50 : 37, a ? 36 : 10, 4, 6);
  },
  gob: (x, c, f, a) => {
    const p = pal(c);
    R(x, p.m, 20, 18, 16, 13);
    R(x, p.l1, 22, 19, 8, 4);
    R(x, p.d1, 13, 20, 7, 5);
    R(x, p.d1, 36, 20, 7, 5);
    R(x, '#facc15', 25, 23, 3, 2);
    R(x, '#facc15', 31, 23, 3, 2);
    R(x, p.d2, 24, 27, 8, 2);
    DR(x, '#78350f', '#92400e', 21, 31, 14, 15);
    R(x, '#451a03', 21, 41, 14, 3);
    R(x, p.d1, 21 - f * 2, 46, 5, 15);
    R(x, p.d1, 30 + f * 2, 47, 5, 15);
    L(x, '#78350f', 37, 40, a ? 51 : 41, a ? 42 : 18, 3);
    R(x, '#9ca3af', a ? 49 : 39, a ? 40 : 16, 5, 5);
  },
  bone: (x, c, f, a) => {
    const p = pal(c);
    R(x, p.m, 21, 8, 14, 12);
    R(x, p.l1, 23, 9, 8, 4);
    R(x, p.d1, 22, 18, 12, 3);
    R(x, '#0f172a', 24, 12, 3, 4);
    R(x, '#0f172a', 30, 12, 3, 4);
    R(x, '#34d399', 25, 13, 2, 2);
    R(x, '#34d399', 31, 13, 2, 2);
    R(x, p.d2, 26, 21, 4, 23);
    for (let i = 0; i < 4; i++) {
      R(x, p.m, 20, 23 + i * 4, 16, 2);
      R(x, p.l1, 22, 23 + i * 4, 10, 1);
    }
    R(x, p.d1, 22, 40, 12, 4);
    R(x, p.m, 22 - f * 2, 44, 4, 18);
    R(x, p.m, 30 + f * 2, 45, 4, 18);
    L(x, '#94a3b8', 36, 36, a ? 52 : 41, a ? 30 : 16, 2);
  },
  golem: (x, c, f, a) => {
    const p = pal(c);
    DR(x, p.d1, p.m, 13, 21, 30, 24);
    R(x, p.l1, 15, 22, 18, 5);
    R(x, p.d2, 13, 41, 30, 4);
    R(x, p.m, 19, 8, 18, 13);
    R(x, p.l1, 21, 9, 10, 4);
    R(x, '#f97316', 23, 13, 4, 3);
    R(x, '#f97316', 31, 13, 4, 3);
    R(x, '#ea580c', 25, 29, 7, 7);
    R(x, '#fde047', 27, 31, 3, 3);
    DR(x, p.m, p.d1, 6, 22, 8, 22);
    DR(x, p.m, p.d1, 42, a ? 28 : 22, 9, a ? 14 : 22);
    R(x, p.d2, 15 - f * 2, 45, 10, 16);
    R(x, p.d2, 31 + f * 2, 46, 10, 16);
  },
  shade: (x, c, _f, a) => {
    const p = pal(c);
    for (let i = 0; i < 36; i++) {
      const w = 16 + (i >> 1);
      const sx = 19 - (i >> 2);
      R(x, i % 5 < 2 ? p.d2 : p.d1, sx, 20 + i, w, 1);
      if (i < 26) R(x, p.m, sx + 2, 20 + i, Math.max(4, w - 8), 1);
    }
    R(x, p.m, 20, 8, 16, 14);
    R(x, '#0b0714', 23, 12, 10, 8);
    R(x, '#f43f5e', 25, 15, 3, 2);
    R(x, '#f43f5e', 31, 15, 3, 2);
    L(x, '#cbd5e1', 36, 38, a ? 52 : 43, a ? 33 : 22, 2);
  },
  soldier: (x, c, f, a, p = 0) => {
    const soldierStride: StrideKey = p >= 2 ? 'combat_wide' : f ? 'run0' : 'idle0';
    const soldierArm: ArmMode = p === 1 ? 'windup_back' : p >= 2 ? 'thrust_fwd' : 'idle';
    const pos = human(
      x,
      {
        top: c,
        pants: '#1f2937',
        boots: '#111827',
        trim: '#94a3b8',
        cape: sh(c, 0.65),
        eye: '#94a3b8',
        hd: (gx) => {
          DR(gx, '#64748b', '#94a3b8', 21, 4, 14, 13);
          R(gx, '#e2e8f0', 23, 5, 6, 3);
          R(gx, '#1e293b', 25, 11, 9, 2);
          R(gx, '#94a3b8', 26, 2, 4, 3);
        },
      },
      soldierStride,
      soldierArm,
    );
    R(x, '#64748b', 31 + pos.leanX, 19 + pos.dropY, 7, 6);
    R(x, '#cbd5e1', 32 + pos.leanX, 20 + pos.dropY, 4, 2);
    L(x, '#e2e8f0', pos.hx, pos.hy, a ? pos.hx + 14 : pos.hx + 7, a ? pos.hy - 4 : pos.hy - 20, 2);
    DR(x, sh(c, 0.75), c, 13 + pos.leanX, 26 + pos.dropY, 7, 14);
    R(x, '#fbbf24', 15 + pos.leanX, 30 + pos.dropY, 3, 6);
  },
};

const BOSS_OUTLINE: Record<string, string> = {
  rednose: '#7f1d1d',
  bheg: '#334155',
  hexe: '#581c87',
  ferrid: '#9a3412',
  nouver: '#b45309',
};

const BV: Record<string, [string, number, number, string, string]> = {
  'dim tree spirit': ['rednose', 95, 0.9, '#14532d', 'a'],
  "giath's echo": ['rednose', 210, 1.1, '#1e3a8a', 'h'],
  offin: ['rednose', 270, 1, '#4c1d95', 'hs'],
  muraka: ['bheg', 150, 1.05, '#14532d', 'a'],
  quint: ['bheg', 300, 1, '#7c2d12', 'hs'],
  karanda: ['bheg', 190, 1.1, '#831843', 'hcs'],
  kzarka: ['hexe', 100, 1, '#7f1d1d', 'h'],
  "muskan's echo": ['hexe', 200, 1.1, '#134e4a', 'hs'],
  vell: ['hexe', 60, 0.95, '#831843', 'hcs'],
  "kutum's echo": ['ferrid', 180, 1, '#164e63', 'a'],
  "hexe marie's echo": ['ferrid', 250, 1.1, '#312e81', 'hs'],
  'red nose champion': ['ferrid', 330, 1.05, '#7f1d1d', 'hcs'],
  "ferrid's echo": ['nouver', 120, 1, '#14532d', 'a'],
  "dastard bheg's echo": ['nouver', 200, 1, '#1e3a8a', 'hs'],
  garmoth: ['nouver', 340, 0.8, '#450a0a', 'hcsa'],
};

const HC: Record<string, [number, number]> = {
  rednose: [42, 6],
  bheg: [42, 6],
  hexe: [41, 2],
  ferrid: [41, 5],
  nouver: [50, 13],
};

function bossKeyOf(n: string): string {
  const s = (n || '').toLowerCase();
  if (BV[s]) return s;
  if (/bheg|muskan/.test(s)) return 'bheg';
  if (/hexe|marie/.test(s)) return 'hexe';
  if (/ferrid|illezra/.test(s)) return 'ferrid';
  if (/nouver|kutum/.test(s)) return 'nouver';
  return 'rednose';
}

const BOSS_SPRITES: Record<string, (x: CanvasRenderingContext2D, f: number, a: number) => void> = {
  rednose: (x, f, a) => {
    const p = pal('#991b1b');
    const s = f ? 2 : 0;
    DR(x, p.d2, p.d1, 20, 24, 44, 34);
    R(x, p.m, 24, 26, 34, 20);
    R(x, p.l1, 26, 28, 16, 8);
    R(x, '#451a03', 22, 54, 40, 7);
    R(x, '#fbbf24', 38, 55, 8, 5);
    R(x, '#fef08a', 40, 56, 4, 2);
    R(x, p.d2, 24 - s, 60, 12, 18);
    R(x, p.d2, 46 + s, 61, 12, 18);
    R(x, '#1c1917', 21 - s, 77, 16, 6);
    R(x, '#1c1917', 45 + s, 78, 16, 6);
    R(x, p.m, 30, 8, 24, 18);
    R(x, p.d2, 27, 5, 29, 5);
    R(x, '#f43f5e', 44, 16, 10, 5);
    R(x, '#fda4af', 47, 17, 4, 2);
    R(x, '#fef08a', 35, 13, 3, 3);
    R(x, '#fef08a', 43, 13, 3, 3);
    R(x, '#f8fafc', 34, 22, 3, 4);
    R(x, '#f8fafc', 45, 22, 3, 4);
    R(x, p.d1, 11, 26, 11, 22);
    R(x, p.d1, 61, 26, 11, 22);
    const hx = 68;
    const hy = 48;
    const tx = a ? 80 : 73;
    const ty = a ? 72 : 10;
    L(x, '#78350f', hx, hy, tx, ty, 5);
    L(x, '#9ca3af', tx - 4, ty - 5, tx + 4, ty + 5, 8);
    R(x, '#f43f5e', tx, ty - 3, 3, 3);
  },
  bheg: (x, f, a) => {
    const p = pal('#475569');
    const s = f ? 2 : 0;
    for (let i = 0; i < 46; i++) R(x, i % 4 ? '#3b0764' : '#581c87', 16 - (i >> 3), 26 + i, 16, 1);
    DR(x, p.d2, p.d1, 22, 24, 40, 34);
    R(x, p.m, 26, 27, 30, 20);
    R(x, p.l1, 29, 28, 14, 7);
    R(x, '#1e293b', 27 - s, 58, 11, 20);
    R(x, '#1e293b', 45 + s, 59, 11, 20);
    R(x, '#0f172a', 24 - s, 77, 15, 6);
    R(x, '#0f172a', 44 + s, 78, 15, 6);
    R(x, p.m, 14, 22, 12, 12);
    R(x, p.m, 56, 22, 12, 12);
    R(x, '#cbd5e1', 16, 18, 3, 5);
    R(x, '#cbd5e1', 63, 18, 3, 5);
    R(x, '#1e293b', 31, 8, 22, 18);
    R(x, p.m, 29, 5, 25, 8);
    L(x, '#e2e8f0', 29, 9, 20, 1, 3);
    L(x, '#e2e8f0', 54, 9, 63, 1, 3);
    R(x, '#fbbf24', 36, 15, 3, 3);
    R(x, '#fbbf24', 45, 15, 3, 3);
    const fx = a ? 78 : 71;
    const fy = a ? 64 : 22;
    L(x, '#94a3b8', 66, 48, fx, fy, 3);
    disc(x, '#475569', fx, fy, 7);
    R(x, '#e2e8f0', fx - 8, fy, 3, 3);
    R(x, '#e2e8f0', fx + 6, fy, 3, 3);
    R(x, '#fbbf24', fx, fy - 7, 3, 3);
  },
  hexe: (x, _f, a) => {
    for (let i = 0; i < 52; i++) {
      R(x, i % 6 === 0 ? '#6d28d9' : '#2e1065', 27 - (i >> 2), 27 + i, 29 + (i >> 1), 1);
    }
    DR(x, '#4c1d95', '#6d28d9', 29, 30, 24, 20);
    R(x, '#a855f7', 38, 34, 7, 10);
    R(x, '#0f172a', 32, 12, 19, 16);
    R(x, '#34d399', 36, 19, 3, 3);
    R(x, '#34d399', 45, 19, 3, 3);
    R(x, '#3b0764', 19, 11, 44, 4);
    R(x, '#4c1d95', 28, 4, 27, 8);
    R(x, '#6d28d9', 35, 0, 13, 6);
    R(x, '#c084fc', 28, 10, 27, 2);
    const sx = a ? 76 : 69;
    const sy = a ? 28 : 14;
    L(x, '#78350f', 64, 76, sx, sy, 3);
    disc(x, '#e2e8f0', sx, sy - 3, 6);
    R(x, '#34d399', sx - 3, sy - 3, 2, 2);
    R(x, '#34d399', sx + 2, sy - 3, 2, 2);
    if (a) disc(x, '#5eead4', sx + 5, sy - 9, 4);
  },
  ferrid: (x, f, a) => {
    const s = f ? 2 : 0;
    DR(x, '#292524', '#44403c', 17, 22, 48, 40);
    R(x, '#57534e', 22, 25, 38, 25);
    L(x, '#f97316', 26, 28, 42, 50, 3);
    L(x, '#fde047', 50, 28, 36, 55, 2);
    R(x, '#fb923c', 37, 35, 10, 10);
    R(x, '#fef08a', 40, 38, 4, 4);
    R(x, '#1c1917', 22 - s, 62, 14, 21);
    R(x, '#1c1917', 46 + s, 63, 14, 21);
    R(x, '#f97316', 25 - s, 68, 5, 5);
    R(x, '#f97316', 50 + s, 69, 5, 5);
    R(x, '#292524', 29, 8, 24, 16);
    R(x, '#57534e', 26, 4, 6, 7);
    R(x, '#57534e', 50, 4, 6, 7);
    R(x, '#fde047', 35, 13, 4, 3);
    R(x, '#fde047', 45, 13, 4, 3);
    R(x, '#44403c', 6, 25, 12, 25);
    R(x, '#f97316', 8, 45, 9, 7);
    const ay = a ? 37 : 25;
    R(x, '#44403c', 64, ay, 13, 25);
    R(x, '#fb923c', 65, ay + 17, 12, 8);
    R(x, '#fef08a', 68, ay + 20, 5, 4);
  },
  nouver: (x, f, a) => {
    const s = f ? 2 : 0;
    L(x, '#78350f', 34, 30, 8, 8 - s * 2, 7);
    L(x, '#92400e', 29, 33, 5, 20 - s * 2, 4);
    L(x, '#78350f', 48, 30, 72, 10 - s * 2, 7);
    L(x, '#92400e', 50, 33, 74, 21 - s * 2, 4);
    DR(x, '#92400e', '#b45309', 24, 30, 32, 28);
    R(x, '#fde68a', 29, 36, 22, 20);
    L(x, '#92400e', 24, 53, 5, 72 + s, 5);
    R(x, '#d97706', 5, 69 + s, 5, 5);
    R(x, '#78350f', 28 - s, 58, 9, 19);
    R(x, '#78350f', 44 + s, 59, 9, 19);
    R(x, '#fef08a', 25 - s, 76, 12, 4);
    R(x, '#fef08a', 43 + s, 77, 12, 4);
    R(x, '#b45309', 38, 13, 24, 16);
    R(x, '#d97706', 56, 18, 16, 10);
    L(x, '#fde68a', 41, 13, 29, 2, 3);
    L(x, '#fde68a', 48, 13, 39, 2, 3);
    R(x, '#f97316', 52, 17, 4, 3);
    R(x, '#fff', 53, 17, 2, 1);
    if (a) {
      L(x, '#f97316', 69, 25, 81, 31, 4);
      L(x, '#fde047', 71, 25, 80, 29, 2);
    }
  },
};

for (const k in BV) {
  const [b, d, br, ol, ac] = BV[k];
  const [cx, cy] = HC[b];
  BOSS_OUTLINE[k] = ol;
  BOSS_SPRITES[k] = (x, f, a) => {
    const [tc, tx] = mk(84, 88);
    BOSS_SPRITES[b](tx, f, a);
    const im = tx.getImageData(0, 0, 84, 88);
    const p = im.data;
    const r = (d * Math.PI) / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    const cl = (v: number) => Math.max(0, Math.min(255, v * br));
    const M = [
      0.213 + c * 0.787 - s * 0.213,
      0.715 - c * 0.715 - s * 0.715,
      0.072 - c * 0.072 + s * 0.928,
      0.213 - c * 0.213 + s * 0.143,
      0.715 + c * 0.285 + s * 0.14,
      0.072 - c * 0.072 - s * 0.283,
      0.213 - c * 0.213 - s * 0.787,
      0.715 - c * 0.715 + s * 0.715,
      0.072 + c * 0.928 + s * 0.072,
    ];
    for (let i = 0; i < p.length; i += 4) {
      const r0 = p[i];
      const g0 = p[i + 1];
      const b0 = p[i + 2];
      p[i] = cl(M[0] * r0 + M[1] * g0 + M[2] * b0);
      p[i + 1] = cl(M[3] * r0 + M[4] * g0 + M[5] * b0);
      p[i + 2] = cl(M[6] * r0 + M[7] * g0 + M[8] * b0);
    }
    tx.putImageData(im, 0, 0);
    x.drawImage(tc, 0, 0);
    if (ac.includes('h')) {
      L(x, '#fef3c7', cx - 9, cy + 3, cx - 14, cy - 6, 3);
      L(x, '#fef3c7', cx + 9, cy + 3, cx + 14, cy - 6, 3);
    }
    if (ac.includes('c')) {
      R(x, '#fbbf24', cx - 10, cy - 2, 20, 3);
      R(x, '#fbbf24', cx - 10, cy - 6, 3, 4);
      R(x, '#fde047', cx - 2, cy - 8, 4, 6);
      R(x, '#fbbf24', cx + 7, cy - 6, 3, 4);
    }
    if (ac.includes('s')) {
      L(x, '#e2e8f0', cx - 26, cy + 22, cx - 34, cy + 12, 3);
      L(x, '#e2e8f0', cx + 26, cy + 22, cx + 34, cy + 12, 3);
    }
    if (ac.includes('a')) {
      for (let i = 0; i < 14; i++) {
        R(x, '#fde047', cx + Math.round(Math.cos(i * 0.45) * 19), cy - 8 + Math.round(Math.sin(i * 0.45) * 4), 2, 2);
      }
    }
  };
}

function boss(x: CanvasRenderingContext2D, f: number, a: number, bk = 'rednose'): void {
  (BOSS_SPRITES[bk] || BOSS_SPRITES.rednose)(x, f, a);
}

function archOf(n: string): string {
  const s = n.toLowerCase();
  for (const [re, k] of ARCH) if (re.test(s)) return k;
  return 'soldier';
}

const ctxClassColors: Record<ClassId, string> = {
  warrior: '#fb7185',
  wizard: '#7dd3fc',
  ninja: '#c084fc',
  striker: '#fbbf24',
  archer: '#34d399',
};

const LUNGE: Record<string, number> = {
  bug: 34,
  wolf: 42,
  imp: 22,
  fish: 24,
  gob: 22,
  bone: 22,
  golem: 12,
  shade: 34,
  soldier: 24,
};

function dissolve(src: HTMLCanvasElement, key: string, t: number): HTMLCanvasElement {
  const st = Math.min(9, Math.floor(t * 10));
  const k = `${key}D${st}`;
  let c = cache.get(k);
  if (!c) {
    const [cv, x] = mk(src.width, src.height);
    x.drawImage(src, 0, 0);
    const d = x.getImageData(0, 0, cv.width, cv.height);
    const a = d.data;
    const th = st / 10 + 0.02;
    for (let i = 0; i < a.length; i += 4) {
      const j = i / 4;
      const n = ((hash('' + j) % 100) / 100) * 0.6 + (1 - ((j / cv.width) | 0) / cv.height) * 0.4;
      if (n < th) a[i + 3] = 0;
      else if (n < th + 0.1) {
        a[i] = 253;
        a[i + 1] = 230;
        a[i + 2] = 138;
      }
    }
    x.putImageData(d, 0, 0);
    cache.set(k, cv);
    c = cv;
  }
  return c;
}

export interface StickmanDrawOpts {
  isPlayer?: boolean;
  classId?: ClassId;
  isAwakened?: boolean;
  isSuccession?: boolean;
  scale?: number;
  phase?: number;
  moveSpeed?: number;
  poseKind?: HeroPoseKind;
  attackProgress?: number;
  isWindingUp?: boolean;
  isSkillRelease?: boolean;
  castProgress?: number;
  castTier?: CastTier;
  castColor?: string;
  castReleaseFlash?: number;
  dodgeProgress?: number;
  recoilProgress?: number;
  hitFlash?: number;
  isClone?: boolean;
  isBoss?: boolean;
  name?: string;
  uid?: string;
  dissolve?: number;
  enemyRole?: EnemyRole;
  enemyArch?: string;
  enemyColor?: string;
  enemyAccent?: string;
}

function resolvePoseArmAndStride(
  pose: HeroPoseKind,
  beat: number,
  isMoving: boolean,
  phase: number,
): { arm: ArmMode; stride: StrideKey } {
  if (beat === 0) {
    if (isMoving) {
      const fIdx = Math.floor(Math.abs(phase)) & 3;
      const runs: StrideKey[] = ['run0', 'run1', 'run2', 'run3'];
      return { arm: 'idle', stride: runs[fIdx] };
    }
    const idleIdx = Math.floor(Math.abs(phase)) & 1;
    return { arm: 'idle', stride: idleIdx === 0 ? 'idle0' : 'idle1' };
  }

  let stride: StrideKey = 'combat_wide';
  let arm: ArmMode = 'thrust_fwd';

  switch (pose) {
    case 'cleave':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'swing_low' : beat === 3 ? 'thrust_fwd' : 'idle';
      stride = beat === 2 ? 'combat_wide' : beat === 3 ? 'kneel' : 'idle0';
      break;
    case 'whirlwind':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'swing_low' : beat === 3 ? 'cross_slash' : 'idle';
      stride = beat === 2 ? 'leap' : beat === 3 ? 'combat_wide' : 'idle0';
      break;
    case 'cross':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'cross_slash' : beat === 3 ? 'swing_low' : 'idle';
      stride = beat === 3 ? 'kneel' : 'combat_wide';
      break;
    case 'shield_bash':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'thrust_fwd' : beat === 3 ? 'cross_slash' : 'idle';
      stride = beat >= 2 ? 'combat_wide' : 'kneel';
      break;
    case 'overhead_slam':
    case 'earth_breaker':
      arm = beat === 1 ? 'windup_high' : beat === 2 ? 'swing_low' : beat === 3 ? 'crouch_channel' : 'idle';
      stride = beat === 1 ? 'idle0' : beat === 2 ? 'leap' : 'kneel';
      break;
    case 'cast_bolt':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'thrust_fwd' : beat === 3 ? 'sky_raise' : 'idle';
      stride = beat === 2 ? 'combat_wide' : 'idle0';
      break;
    case 'sky_call':
      arm = beat === 1 ? 'crouch_channel' : beat === 2 ? 'sky_raise' : beat === 3 ? 'thrust_fwd' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'leap' : 'combat_wide';
      break;
    case 'ground_eruption':
      arm = beat === 1 ? 'windup_high' : beat === 2 ? 'swing_low' : beat === 3 ? 'crouch_channel' : 'idle';
      stride = beat >= 2 ? 'kneel' : 'idle0';
      break;
    case 'sanctuary':
      arm = beat === 1 ? 'crouch_channel' : beat === 2 ? 'sky_raise' : beat === 3 ? 'full_draw' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'leap' : 'idle0';
      break;
    case 'twin_slash':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'cross_slash' : beat === 3 ? 'swing_low' : 'idle';
      stride = beat === 3 ? 'kneel' : 'combat_wide';
      break;
    case 'throw':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'thrust_fwd' : beat === 3 ? 'cross_slash' : 'idle';
      stride = beat === 2 ? 'combat_wide' : 'idle0';
      break;
    case 'vanish_drop':
      arm = beat === 1 ? 'crouch_channel' : beat === 2 ? 'windup_high' : beat === 3 ? 'swing_low' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'leap' : 'kneel';
      break;
    case 'iaijutsu_draw':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'thrust_fwd' : beat === 3 ? 'windup_back' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'leap' : 'kneel';
      break;
    case 'straight_punch':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'thrust_fwd' : beat === 3 ? 'cross_slash' : 'idle';
      stride = 'combat_wide';
      break;
    case 'uppercut_kick':
      arm = beat === 1 ? 'crouch_channel' : beat === 2 ? 'uppercut_sky' : beat === 3 ? 'thrust_fwd' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'leap' : 'combat_wide';
      break;
    case 'beast_lunge':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'cross_slash' : beat === 3 ? 'swing_low' : 'idle';
      stride = beat === 2 ? 'leap' : beat === 3 ? 'kneel' : 'combat_wide';
      break;
    case 'quick_shot':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'full_draw' : beat === 3 ? 'thrust_fwd' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'combat_wide' : 'idle0';
      break;
    case 'evasive_fan':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'full_draw' : beat === 3 ? 'windup_back' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'leap' : 'combat_wide';
      break;
    case 'sky_volley':
      arm = beat === 1 ? 'crouch_channel' : beat === 2 ? 'sky_raise' : beat === 3 ? 'full_draw' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'leap' : 'combat_wide';
      break;
    case 'solar_full_draw':
      arm = beat === 1 ? 'windup_back' : beat === 2 ? 'full_draw' : beat === 3 ? 'sky_raise' : 'idle';
      stride = beat === 1 ? 'kneel' : beat === 2 ? 'combat_wide' : 'kneel';
      break;
    default:
      arm = 'idle';
      stride = 'idle0';
      break;
  }

  return { arm, stride };
}

function getWeaponChargePoint(
  id: ClassId,
  pose: HeroPoseKind,
  arm: ArmMode,
  stride: StrideKey,
  kSpec: number,
): { x: number; y: number } {
  const g = getStrideGeometry(stride, arm);
  const lx = g.leanX;
  const dy = g.dropY;
  let hx = 35 + lx;
  let hy = 34 + dy;
  switch (arm) {
    case 'windup_back':
      hx = 20 + lx;
      hy = 17 + dy;
      break;
    case 'windup_high':
      hx = 27 + lx;
      hy = 8 + dy;
      break;
    case 'sky_raise':
      hx = 38 + lx;
      hy = 11 + dy;
      break;
    case 'uppercut_sky':
      hx = 38 + lx;
      hy = 10 + dy;
      break;
    case 'thrust_fwd':
    case 'full_draw':
      hx = 44 + lx;
      hy = 22 + dy;
      break;
    case 'cross_slash':
      hx = 42 + lx;
      hy = 16 + dy;
      break;
    case 'swing_low':
      hx = 41 + lx;
      hy = 30 + dy;
      break;
    case 'crouch_channel':
      hx = 36 + lx;
      hy = 32 + dy;
      break;
    default:
      break;
  }

  const awk = kSpec === 1;
  if (id === 'warrior') {
    const len = awk ? 32 : 26;
    if (pose === 'overhead_slam') return { x: hx - 4, y: hy - len * 0.72 };
    if (pose === 'cross') return { x: hx - 6, y: hy - (len - 4) * 0.7 };
    return { x: hx - 7, y: hy - (len - 6) * 0.7 };
  }
  if (id === 'wizard') {
    if (awk) {
      return { x: hx + 3, y: pose === 'sky_call' ? hy - 14 : hy - 12 };
    }
    return { x: hx + 3, y: hy - 26 };
  }
  if (id === 'ninja') {
    if (pose === 'iaijutsu_draw') return { x: hx - 8, y: hy + 1 };
    return { x: hx + 5, y: hy - (awk ? 14 : 11) };
  }
  if (id === 'striker') {
    return { x: hx, y: hy };
  }
  // Archer
  return { x: hx + 6, y: hy - 2 };
}

export function drawStickmanCharacter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  o: StickmanDrawOpts,
): void {
  const pl = o.isPlayer !== false;
  const ph = o.phase || 0;
  const ap = o.attackProgress || 0;
  const kSpec = o.isAwakened ? 1 : o.isSuccession ? 2 : 0;

  let c: HTMLCanvasElement;
  let ax: number;
  let fy: number;
  let key: string;
  let off = 0;
  let up = 0;
  let sxScale = 1;
  let syScale = 1;
  let tiltRad = 0;
  let bob = 0;

  let weaponGlowPt: { x: number; y: number } | null = null;

  if (pl) {
    const id: ClassId = o.classId && o.classId in CLS ? o.classId : 'warrior';
    const pose: HeroPoseKind = o.poseKind || 'idle';
    const isMoving = (o.moveSpeed || 0) > 8;
    const isWindingUp = !!o.isWindingUp && !o.isClone;
    const cp = Math.max(0, Math.min(1, o.castProgress || 0));

    // Stepped 4-beat attack cadence (held cleanly on beat 1 during wind-up)
    let beat = 0;
    if (isWindingUp) {
      beat = 1;
    } else if (ap > 0.02 && ap < 0.97) {
      if (o.isSkillRelease) {
        if (ap < 0.42) beat = 2;
        else if (ap < 0.80) beat = 3;
        else beat = 4;
      } else {
        if (ap < 0.22) beat = 1;
        else if (ap < 0.54) beat = 2;
        else if (ap < 0.78) beat = 3;
        else beat = 4;
      }
    }

    const { arm, stride } = resolvePoseArmAndStride(pose, beat, isMoving, ph);
    const activePose = beat > 0 ? pose : 'idle';
    key = `hp_${id}_${kSpec}_${stride}_${arm}_${activePose}_${beat}`;

    c = sprite(
      key,
      76,
      78,
      (g) => {
        g.save();
        g.translate(10, 6);
        CLS[id](g, { stride, arm, pose: activePose, beat, k: kSpec });
        g.restore();
      },
      kSpec === 1 ? ctxClassColors[id] : kSpec === 2 ? '#fbbf24' : 'sel',
    );
    ax = 37;
    fy = 71;

    if (isWindingUp) {
      const wp = getWeaponChargePoint(id, activePose, arm, stride, kSpec);
      weaponGlowPt = {
        x: (wp.x + 10 - ax) * SPX,
        y: (wp.y + 6 - fy) * SPX,
      };
    }

    // Exaggerated lunge, leap, and squash/stretch per beat scaled by skill tier
    const tierMult =
      o.castTier === 'awakening'
        ? 1.24
        : o.castTier === 'finisher'
          ? 1.14
          : o.castTier === 'combo'
            ? 1.06
            : 1.0;
    const baseLunge =
      pose === 'iaijutsu_draw' || pose === 'beast_lunge'
        ? 27
        : pose === 'evasive_fan'
          ? -15
          : pose === 'sanctuary' || pose === 'sky_call'
            ? 5
            : pose === 'cleave' || pose === 'cross' || pose === 'shield_bash' || pose === 'straight_punch'
              ? 18
              : 16;
    const lungeDist = o.isSkillRelease ? Math.round(baseLunge * tierMult) : Math.round(baseLunge * 0.72);

    if (beat === 1) {
      if (isWindingUp) {
        const tremor = cp > 0.72 ? Math.sin(cp * 54) * 1.4 : 0;
        off = -5 - cp * 5 + tremor;
        sxScale = 1.05 + cp * 0.07;
        syScale = 0.93 - cp * 0.05;
      } else {
        off = -6;
        sxScale = 1.07;
        syScale = 0.91;
      }
    } else if (beat === 2) {
      const u = o.isSkillRelease ? ap / 0.42 : (ap - 0.22) / 0.32;
      off = -6 + Math.sin(u * 1.57) * (lungeDist + 7);
      if (
        pose === 'uppercut_kick' ||
        pose === 'vanish_drop' ||
        pose === 'overhead_slam' ||
        pose === 'earth_breaker'
      ) {
        up = (pose === 'uppercut_kick' ? -13 : -11) * Math.sin(u * Math.PI);
        sxScale = 0.92;
        syScale = 1.12;
      } else if (pose === 'evasive_fan') {
        up = -8 * Math.sin(u * Math.PI);
        sxScale = 1.06;
        syScale = 0.96;
      } else {
        sxScale = 1.12;
        syScale = 0.92;
      }
      if (pose === 'whirlwind' && u > 0.3 && u < 0.76) {
        sxScale = -1.08;
      }
    } else if (beat === 3) {
      off = lungeDist;
      sxScale = 1.03;
      syScale = 0.97;
    } else if (beat === 4) {
      off = lungeDist * (1 - (ap - 0.8) / 0.17);
    }

    if ((o.dodgeProgress || 0) > 0) {
      const dg = o.dodgeProgress || 0;
      sxScale *= 1.12;
      syScale *= 0.88;
      off -= dg * 10;
    }

    if ((o.recoilProgress || 0) > 0) {
      const rc = o.recoilProgress || 0;
      sxScale *= 1.09;
      syScale *= 0.9;
      tiltRad = -0.11 * rc;
      off -= 6 * rc;
    }

    bob = beat === 0 && !isMoving ? Math.round(Math.sin(ph * 1.2) * 0.7) * SPX : 0;
  } else {
    const en = o.uid ? (runtime.enemies.find((e) => e.id === o.uid) as { _rec?: number } | undefined) : undefined;
    const rec = en && (en._rec || 0) > 0;
    const f4 = Math.floor(Math.abs(ph) / 0.7) & 3;
    const f = [0, 1, 0, -1][f4];
    const ws = 0.45;
    const ss = 0.7;
    let p = 0;
    if (rec) p = 3;
    else if (ap > 0.04 && ap < 0.96) p = ap < ws ? 1 : 2;
    const a = p >= 2 ? 1 : 0;
    let ar = 'mob';

    if (o.isBoss) {
      ar = 'boss';
      const bk = bossKeyOf(o.name || '');
      key = `b${bk}${f & 1}${p}`;
      c = sprite(key, 84, 88, (g) => boss(g, f & 1, a, bk), BOSS_OUTLINE[bk] || '#7f1d1d');
      ax = 41;
      fy = 84;
    } else {
      const n = o.name || 'Mob';
      ar = o.enemyArch || archOf(n);
      const role: EnemyRole = o.enemyRole || 'skirmisher';
      const col = o.enemyColor || (ar === 'soldier' ? SOLD[hash(n) % SOLD.length] : BASE[ar] || '#64748b');
      const acc = o.enemyAccent || '#fbbf24';
      key = `e2_${n}_${ar}_${role}_${col}_${f & 1}_${p}`;
      c = sprite(
        key,
        56,
        68,
        (g) => drawFactionEnemySprite(g, { arch: ar, role, color: col, accent: acc, f: f & 1, p, a }),
        'sel',
      );
      ax = 27;
      fy = 65;
    }

    const L0 = o.isBoss ? 10 : getEnemyLungeDist(ar, o.enemyRole || 'skirmisher') || LUNGE[ar] || 22;
    if (p === 1) {
      off = -(ap / ws) * 6;
      if (o.isBoss) up = -(ap / ws) * 14;
    } else if (p === 2) {
      const q = (ap - ws) / (1 - ws);
      off = -6 + Math.sin(Math.min(1, q) * 1.57) * (L0 + 6);
      if (o.isBoss) up = -14 * (1 - Math.min(1, q));
    } else if (p === 3) {
      off = L0 * (1 - (1 - (en?._rec || 0) / 0.22));
    }
    bob = Math.round(Math.sin(ph * 1.4) * 1.3) * SPX;
  }

  if ((o.hitFlash || 0) > 0) {
    c = white(c, `${key}W`);
    key += 'W';
  }
  if ((o.dissolve || 0) > 0) {
    c = dissolve(c, key, o.dissolve || 0);
    y += (o.dissolve || 0) * 8;
  }

  const dir = pl ? 1 : -1;
  const kb = !pl && (o.hitFlash || 0) > 0 ? Math.min(1, (o.hitFlash || 0) / 0.17) * 6 : 0;
  const lx = Math.round(((off - kb) * dir) / SPX) * SPX;
  const iy = Math.round((((off - kb) * dir) * 0.14) / SPX) * SPX;
  const uy = Math.round(up / SPX) * SPX;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(Math.round(x / SPX) * SPX, Math.round(y / SPX) * SPX);
  ctx.fillStyle = 'rgba(0,0,0,.42)';
  const sw = o.isBoss ? 46 : 26;
  const shw = o.isBoss ? 11 : 7;
  ctx.fillRect((-sw * SPX) / 2, (-shw * SPX) / 2, sw * SPX, shw * SPX);
  ctx.fillRect((-(sw - 8) * SPX) / 2, (-(shw + 3) * SPX) / 2, (sw - 8) * SPX, (shw + 3) * SPX);

  if (pl && !o.isClone && kSpec > 0) {
    const auraCol = kSpec === 1 ? ctxClassColors[o.classId || 'warrior'] || '#fb7185' : '#fbbf24';
    const pulse = 0.72 + Math.sin(ph * 2.2) * 0.25;
    ctx.save();
    ctx.globalAlpha = (kSpec === 1 ? 0.55 : 0.34) * pulse;
    ctx.strokeStyle = auraCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, (kSpec === 1 ? 24 : 19) * pulse, (kSpec === 1 ? 8 : 6) * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (kSpec === 1) {
      ctx.fillStyle = auraCol;
      for (let i = 0; i < 4; i++) {
        const ang = ph * 1.6 + i * 1.57;
        const rx = Math.cos(ang) * 22;
        const ry = Math.sin(ang) * 7 - ((ph * 14 + i * 9) % 24);
        ctx.fillRect(Math.round(rx), Math.round(ry), 3, 3);
      }
    }
    ctx.restore();
  }

  if (pl && !o.isClone && o.isWindingUp) {
    const cp = Math.max(0, Math.min(1, o.castProgress || 0));
    const tier = o.castTier || 'opener';
    const castCol = o.castColor || ctxClassColors[o.classId || 'warrior'] || '#fbbf24';
    const baseRx = tier === 'awakening' ? 32 : tier === 'finisher' ? 28 : tier === 'combo' ? 25 : 22;
    const baseRy = Math.round(baseRx * 0.35);

    ctx.save();
    // Subtle ground fill aura
    ctx.globalAlpha = 0.14 + cp * 0.2;
    ctx.fillStyle = castCol;
    ctx.beginPath();
    ctx.ellipse(0, 1, baseRx * 0.92, baseRy * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();

    // Base track ring
    ctx.globalAlpha = 0.32;
    ctx.strokeStyle = castCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 1, baseRx, baseRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Progress sweep arc
    if (cp > 0.01) {
      const yScale = baseRy / baseRx;
      ctx.save();
      ctx.scale(1, yScale);
      ctx.globalAlpha = 0.85 + cp * 0.15;
      ctx.strokeStyle = castCol;
      ctx.lineWidth = tier === 'awakening' ? 4 : 3;
      ctx.beginPath();
      ctx.arc(0, 1 / yScale, baseRx, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cp);
      ctx.stroke();

      ctx.strokeStyle = '#fffbeb';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 1 / yScale, baseRx, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cp);
      ctx.stroke();
      ctx.restore();
    }

    // Converging charge ring
    const shrink = 1.24 - cp * 0.56;
    ctx.globalAlpha = 0.45 + cp * 0.45;
    ctx.strokeStyle = cp > 0.78 ? '#ffffff' : castCol;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 1, baseRx * shrink, baseRy * shrink, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Tiered rune nodes for finishers & Awakening
    if (tier === 'awakening' || tier === 'finisher' || tier === 'combo') {
      const nodeCount = tier === 'awakening' ? 6 : 4;
      for (let i = 0; i < nodeCount; i++) {
        const ang = cp * Math.PI * 2.5 + (i * Math.PI * 2) / nodeCount;
        const nx = Math.cos(ang) * baseRx;
        const ny = 1 + Math.sin(ang) * baseRy;
        ctx.globalAlpha = 0.7 + cp * 0.3;
        ctx.fillStyle = i % 2 === 0 ? '#fffbeb' : castCol;
        ctx.fillRect(Math.round(nx) - 1, Math.round(ny) - 1, 3, 3);
      }
      if (tier === 'awakening') {
        ctx.globalAlpha = 0.5 + Math.sin(cp * 18) * 0.2;
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(0, 1, baseRx + 5, baseRy + 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  } else if (pl && !o.isClone && (o.castReleaseFlash || 0) > 0) {
    const rf = Math.max(0, Math.min(1, o.castReleaseFlash || 0));
    const tier = o.castTier || 'opener';
    const castCol = o.castColor || ctxClassColors[o.classId || 'warrior'] || '#fbbf24';
    const baseRx = tier === 'awakening' ? 34 : tier === 'finisher' ? 30 : 25;
    const expand = 1 + (1 - rf) * 0.72;
    ctx.save();
    ctx.globalAlpha = rf * 0.75;
    ctx.strokeStyle = rf > 0.5 ? '#ffffff' : castCol;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 1, baseRx * expand, baseRx * 0.35 * expand, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if (o.isClone) ctx.globalAlpha *= 0.62;
  if (pl && !o.isClone && o.isSkillRelease && ap > 0 && ap < 0.72) {
    const auraCol = o.castColor || ctxClassColors[o.classId || 'warrior'] || '#fbbf24';
    const auraAlpha = ap < 0.35 ? 0.55 : 0.32 * (1 - (ap - 0.35) / 0.37);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = auraAlpha;
    ctx.fillStyle = auraCol;
    ctx.beginPath();
    ctx.ellipse(lx, -16 + uy + iy, 18, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.translate(lx, bob + uy + iy);
  if (!pl && (o.hitFlash || 0) > 0) ctx.rotate(-0.09 * Math.min(1, (o.hitFlash || 0) / 0.17));
  else if (tiltRad !== 0) ctx.rotate(tiltRad);
  const mobScale = !pl && !o.isBoss ? Math.max(0.84, Math.min(1.38, o.scale || 1)) : 1;
  if (mobScale !== 1) {
    sxScale *= mobScale;
    syScale *= mobScale;
  }
  if (sxScale !== 1 || syScale !== 1) ctx.scale(sxScale, syScale);
  if (!pl) ctx.scale(-1, 1);
  ctx.drawImage(c, -ax * SPX, -fy * SPX, c.width * SPX, c.height * SPX);
  if (pl && !o.isClone && o.isSkillRelease && ap > 0 && ap < 0.14) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.42 * (1 - ap / 0.14);
    ctx.drawImage(white(c, `${key}W`), -ax * SPX, -fy * SPX, c.width * SPX, c.height * SPX);
    ctx.restore();
  }

  if (pl && !o.isClone && o.isWindingUp && weaponGlowPt) {
    const cp = Math.max(0, Math.min(1, o.castProgress || 0));
    const tier = o.castTier || 'opener';
    const castCol = o.castColor || ctxClassColors[o.classId || 'warrior'] || '#fbbf24';
    const tierBoost = tier === 'awakening' ? 1.38 : tier === 'finisher' ? 1.22 : tier === 'combo' ? 1.08 : 0.95;
    const pulse = 0.84 + Math.sin(cp * 24) * 0.16;
    const gx = Math.round(weaponGlowPt.x);
    const gy = Math.round(weaponGlowPt.y);
    const haloR = (10 + cp * 11) * tierBoost * pulse;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(gx, gy, 1, gx, gy, haloR);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.32, castCol);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.65 + cp * 0.35;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(gx, gy, haloR, 0, Math.PI * 2);
    ctx.fill();

    // Crisp pixel 4-point star flare on weapon tip
    const ray = Math.round((4 + cp * 9) * tierBoost * pulse);
    ctx.globalAlpha = 0.8 + cp * 0.2;
    ctx.fillStyle = castCol;
    ctx.fillRect(gx - ray, gy - 1, ray * 2, 2);
    ctx.fillRect(gx - 1, gy - ray, 2, ray * 2);
    if (cp > 0.45) {
      const dRay = Math.round(ray * 0.55);
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(gx - dRay, gy - 1, dRay * 2, 2);
      ctx.fillRect(gx - 1, gy - dRay, 2, dRay * 2);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(gx - 2, gy - 2, 4, 4);
    ctx.restore();
  }

  ctx.restore();
}

export interface SpotTheme {
  sky: string[];
  cel: [string, number];
  far: string;
  gA: string;
  gB: string;
  prop: string;
  fog: string | number;
  star: number;
}

export const EmberTH: Record<string, SpotTheme> = {
  bal_1: { sky: ['#1f4f8a', '#2f6db0', '#5294cc', '#8cc5e3', '#e5d9a8'], cel: ['#fef08a', 1], far: '#335c7d', gA: '#3d6331', gB: '#739e2b', prop: 'meadow', fog: 0, star: 0 },
  bal_2: { sky: ['#1d3566', '#385587', '#6d718f', '#b37d5c', '#e8ab68'], cel: ['#fde68a', 1], far: '#333d57', gA: '#42522d', gB: '#756846', prop: 'crag', fog: 0, star: 0 },
  bal_3: { sky: ['#10142c', '#1f2448', '#35325c', '#5c3954', '#8a4b4f'], cel: ['#fca5a5', 1], far: '#1b1f38', gA: '#2a303b', gB: '#4e5d6c', prop: 'castle', fog: '#64748b', star: 1 },
  ser_1: { sky: ['#091f1d', '#10322c', '#194a3f', '#246352', '#3b8269'], cel: ['#a7f3d0', 0], far: '#0f2d27', gA: '#17332a', gB: '#265944', prop: 'swamp', fog: '#6ee7b7', star: 0 },
  ser_2: { sky: ['#180814', '#300e22', '#54152c', '#7c1c2c', '#a82c3a'], cel: ['#f43f5e', 1], far: '#240e1c', gA: '#241822', gB: '#4c222e', prop: 'abbey', fog: '#fb7185', star: 1 },
  ser_3: { sky: ['#121b18', '#202d25', '#314233', '#465942', '#637354'], cel: ['#fde68a', 0], far: '#1a241e', gA: '#2e2b24', gB: '#4b493b', prop: 'palisade', fog: '#a7b899', star: 0 },
  cal_1: { sky: ['#0c1430', '#16244f', '#233a70', '#34548a', '#5277a3'], cel: ['#cbd5e1', 2], far: '#142140', gA: '#162d2b', gB: '#264d42', prop: 'pine', fog: '#93c5fd', star: 1 },
  cal_2: { sky: ['#132c54', '#204478', '#316299', '#4f87b8', '#84b8d6'], cel: ['#f1f5f9', 2], far: '#1a375c', gA: '#1f4742', gB: '#367559', prop: 'lake', fog: '#7dd3fc', star: 0 },
  cal_3: { sky: ['#100a24', '#1f143d', '#33205c', '#4c3178', '#6e4e9c'], cel: ['#e2e8f0', 2], far: '#1b1233', gA: '#1e1b30', gB: '#3b3459', prop: 'grave', fog: '#c4b5fd', star: 1 },
  med_1: { sky: ['#2b0c10', '#4d1719', '#7d2621', '#b54724', '#e07834'], cel: ['#fca5a5', 1], far: '#3d1514', gA: '#4d261b', gB: '#783c28', prop: 'mesa', fog: '#d97706', star: 0 },
  med_2: { sky: ['#1d0e1c', '#3b192b', '#632634', '#943d39', '#c96240'], cel: ['#fdba74', 1], far: '#2b1624', gA: '#36272b', gB: '#594240', prop: 'garrison', fog: '#fdba74', star: 0 },
  med_3: { sky: ['#120b10', '#241418', '#3d1c1c', '#5c261d', '#8c3b23'], cel: ['#fb923c', 0], far: '#1c1216', gA: '#241c1e', gB: '#473330', prop: 'mine', fog: '#fb923c', star: 0 },
  val_1: { sky: ['#18133b', '#30215e', '#583375', '#914e73', '#d98266'], cel: ['#fde68a', 1], far: '#3a2547', gA: '#825c34', gB: '#ad7d45', prop: 'camp', fog: '#f4a261', star: 1 },
  val_2: { sky: ['#070b1f', '#101840', '#1d2559', '#352e69', '#593e63'], cel: ['#fef3c7', 2], far: '#1f1a36', gA: '#69492c', gB: '#8a6239', prop: 'dune', fog: 0, star: 1 },
  val_3: { sky: ['#09061a', '#140c36', '#241654', '#382475', '#523c8a'], cel: ['#99f6e4', 2], far: '#1a113b', gA: '#3c2e47', gB: '#5fd6c4', prop: 'aakman', fog: '#5fd6c4', star: 1 },
};
EmberTH.balenos = EmberTH.bal_1;
EmberTH.serendia = EmberTH.ser_1;
EmberTH.calpheon = EmberTH.cal_1;
EmberTH.mediah = EmberTH.med_1;
EmberTH.valencia = EmberTH.val_2;

const TC: Record<string, [string, string]> = {
  common: ['#9ca3af', '#4b5563'],
  green: ['#4ade80', '#15803d'],
  blue: ['#38bdf8', '#0369a1'],
  boss: ['#fb7185', '#9f1239'],
};
const icons = new Map<string, string>();

export function pxIcon(slot: string, tier: string): string {
  const key = slot + tier;
  const cached = icons.get(key);
  if (cached) return cached;
  const [cv, x] = mk(18, 18);
  const [m, d] = TC[tier] || TC.common;
  const G = '#fbbf24';
  const B = '#78350f';
  x.translate(1, 1);
  const I: Record<string, () => void> = {
    mainhand: () => { L(x, d, 4, 12, 12, 4, 3); L(x, m, 4, 12, 12, 4, 1); L(x, G, 2, 9, 7, 14, 1); L(x, B, 1, 15, 4, 12, 2); R(x, G, 0, 15, 2, 2); },
    subhand: () => { R(x, d, 3, 2, 10, 8); R(x, d, 4, 10, 8, 3); R(x, d, 6, 13, 4, 2); R(x, m, 4, 3, 8, 6); R(x, m, 5, 9, 6, 3); R(x, G, 7, 4, 2, 9); R(x, G, 5, 6, 6, 2); },
    awakening: () => { L(x, '#c084fc', 3, 13, 13, 3, 3); L(x, '#f5f3ff', 3, 13, 13, 3, 1); R(x, m, 11, 1, 4, 4); R(x, '#fff', 12, 2, 1, 1); R(x, G, 2, 12, 3, 3); },
    helmet: () => { R(x, d, 3, 3, 10, 9); R(x, m, 4, 2, 8, 6); R(x, '#111827', 4, 8, 8, 3); R(x, G, 7, 0, 2, 4); R(x, m, 3, 10, 3, 4); R(x, m, 10, 10, 3, 4); },
    armor: () => { R(x, d, 2, 2, 12, 12); R(x, m, 3, 3, 10, 9); R(x, '#111827', 6, 2, 4, 3); R(x, d, 0, 2, 4, 5); R(x, d, 12, 2, 4, 5); R(x, m, 0, 2, 4, 2); R(x, m, 12, 2, 4, 2); R(x, G, 3, 11, 10, 2); R(x, G, 7, 5, 2, 5); },
    gloves: () => { R(x, d, 4, 6, 9, 7); R(x, m, 5, 6, 7, 5); for (let i = 0; i < 4; i++) R(x, m, 4 + i * 2, 3, 2, 4); R(x, d, 3, 12, 11, 3); R(x, G, 3, 12, 11, 1); R(x, m, 2, 8, 3, 3); },
    shoes: () => { R(x, d, 4, 2, 5, 9); R(x, m, 5, 2, 3, 8); R(x, d, 4, 10, 10, 4); R(x, m, 5, 10, 8, 2); R(x, '#111827', 4, 13, 10, 2); R(x, G, 4, 3, 5, 1); },
    ring: () => { R(x, G, 5, 6, 6, 2); R(x, G, 4, 8, 2, 4); R(x, G, 10, 8, 2, 4); R(x, G, 5, 12, 6, 2); R(x, m, 6, 3, 4, 4); R(x, '#fff', 7, 4, 1, 1); R(x, d, 6, 6, 4, 1); },
    necklace: () => { L(x, G, 2, 2, 7, 12, 1); L(x, G, 14, 2, 9, 12, 1); R(x, m, 6, 11, 5, 5); R(x, '#fff', 7, 12, 1, 1); R(x, d, 6, 15, 5, 1); },
  };
  (I[slot] || I.ring)();
  outline(cv, x, OL);
  const u = cv.toDataURL();
  icons.set(key, u);
  return u;
}

export function pxSkillIcon(v: string, col: string): string {
  const key = `s${v}${col}`;
  const cached = icons.get(key);
  if (cached) return cached;
  const [cv, x] = mk(18, 18);
  const d = sh(col, 0.55);
  const l = sh(col, 1.45);
  x.translate(1, 1);
  R(x, '#0f1320', 0, 0, 16, 16);
  R(x, d, 0, 0, 16, 1);
  R(x, d, 0, 15, 16, 1);
  R(x, d, 0, 0, 1, 16);
  R(x, d, 15, 0, 1, 16);
  if (/slash|cross|behead|spin/.test(v)) {
    L(x, col, 3, 13, 13, 3, 3);
    L(x, l, 3, 13, 13, 3, 1);
    L(x, col, 4, 3, 12, 12, 2);
  } else if (/slam|grave|stomp|shadow/.test(v)) {
    R(x, col, 3, 10, 10, 4);
    R(x, l, 5, 6, 6, 4);
    R(x, col, 7, 2, 2, 4);
    L(x, col, 2, 9, 6, 5);
    L(x, col, 13, 9, 9, 5);
  } else if (/fire|meteor|cata|spiral/.test(v)) {
    L(x, d, 13, 3, 10, 6, 2);
    disc(x, col, 7, 9, 5);
    disc(x, l, 6, 8, 2);
  } else if (/light|serpent/.test(v)) {
    L(x, l, 9, 1, 4, 7, 2);
    L(x, l, 4, 7, 11, 9, 2);
    L(x, l, 11, 9, 6, 15, 2);
  } else if (/heal/.test(v)) {
    R(x, col, 6, 2, 4, 12);
    R(x, col, 2, 6, 12, 4);
    R(x, l, 7, 3, 2, 10);
  } else if (/punch|wolf|echo/.test(v)) {
    R(x, col, 4, 5, 9, 7);
    R(x, l, 5, 5, 7, 2);
    R(x, d, 3, 11, 10, 3);
    for (let i = 0; i < 3; i++) R(x, col, 4 + i * 3, 3, 2, 3);
  } else if (/arrow|bloom|rain|bow/.test(v)) {
    L(x, '#e5e7eb', 2, 14, 13, 3, 1);
    R(x, col, 12, 2, 3, 3);
    L(x, l, 2, 14, 5, 11, 1);
    L(x, l, 3, 15, 6, 12, 1);
  } else {
    disc(x, col, 8, 8, 4);
    R(x, l, 7, 1, 2, 14);
    R(x, l, 1, 7, 14, 2);
  }
  const u = cv.toDataURL();
  icons.set(key, u);
  return u;
}

export function pxClassPreview(classId: ClassId, specKind: number | boolean): HTMLCanvasElement {
  const id: ClassId = classId in CLS ? classId : 'warrior';
  const k = specKind === true ? 1 : Number(specKind) || 0;
  const full = sprite(
    `hp_${id}_${k}_idle0_idle_idle_0`,
    76,
    78,
    (g) => {
      g.save();
      g.translate(10, 6);
      CLS[id](g, { stride: 'idle0', arm: 'idle', pose: 'idle', beat: 0, k });
      g.restore();
    },
    k === 1 ? ctxClassColors[id] : k === 2 ? '#fbbf24' : 'sel',
  );
  const key = `prev_${id}_${k}`;
  let prev = cache.get(key);
  if (!prev) {
    const [cv, cx] = mk(56, 68);
    cx.drawImage(full, 10, 6, 56, 68, 0, 0, 56, 68);
    cache.set(key, cv);
    prev = cv;
  }
  return prev;
}

export function pxSpirit(stage = 1): string {
  const st = Math.min(4, Math.max(1, Number(stage) || 1));
  const key = `spirit_${st}`;
  const cached = icons.get(key);
  if (cached) return cached;
  const [cv, x] = mk(30, 34);
  if (st === 1) {
    R(x, '#6d28d9', 12, 1, 2, 3);
    R(x, '#6d28d9', 17, 2, 2, 3);
  } else if (st === 2) {
    L(x, '#7c3aed', 9, 0, 12, 6, 2);
    L(x, '#7c3aed', 21, 0, 18, 6, 2);
  } else if (st === 3) {
    L(x, '#9333ea', 8, 0, 11, 7, 2);
    L(x, '#9333ea', 22, 0, 19, 7, 2);
    R(x, '#475569', 9, 5, 12, 3);
    R(x, '#fbbf24', 13, 5, 4, 2);
  } else {
    L(x, '#fbbf24', 7, 0, 11, 7, 2);
    L(x, '#fbbf24', 23, 0, 19, 7, 2);
    R(x, '#fbbf24', 14, 0, 2, 5);
    R(x, '#e11d48', 11, 4, 8, 3);
  }
  const wScale = st === 1 ? 11 : st === 2 ? 12.2 : 13;
  for (let y = 3; y < 32; y++) {
    const hw =
      y < 20
        ? Math.sqrt(Math.max(0, 1 - ((y - 14) / 13) ** 2)) * wScale
        : Math.max(0, (32 - y) * 1.1) + Math.sin(y * 2) * 1.2;
    const X = Math.round(15 - hw);
    const Wd = Math.round(hw * 2);
    if (Wd < 1) continue;
    R(x, st === 4 ? '#1b0728' : '#140a22', X, y, Wd, 1);
    R(x, st >= 4 ? '#e11d48' : '#6d28d9', X, y, 2, 1);
    R(x, st >= 3 ? '#581c87' : '#3b0f6b', X + Wd - 3, y, 3, 1);
  }
  if (st >= 3) {
    R(x, '#334155', 4, 15, 4, 8);
    R(x, '#334155', 22, 15, 4, 8);
    R(x, st === 4 ? '#fbbf24' : '#94a3b8', 4, 15, 4, 2);
    R(x, st === 4 ? '#fbbf24' : '#94a3b8', 22, 15, 4, 2);
  }
  const eyeCol = st === 4 ? '#fde047' : '#f43f5e';
  R(x, eyeCol, 8, 13, 5, 3);
  R(x, eyeCol, 17, 13, 5, 3);
  R(x, '#fff', 9, 13, 1, 1);
  R(x, '#fff', 18, 13, 1, 1);
  if (st === 1) {
    R(x, '#f43f5e', 10, 21, 10, 1);
    R(x, '#fff', 11, 22, 1, 2);
    R(x, '#fff', 18, 22, 1, 2);
  } else {
    R(x, '#f43f5e', 8, 20, 14, 3);
    for (let t = 9; t <= 20; t += 3) {
      R(x, '#fff', t, 20, 2, 2);
      R(x, '#fff', t + 1, 22, 1, 1);
    }
  }
  outline(cv, x, st === 4 ? '#fbbf24' : '#7f1d1d');
  const u = cv.toDataURL();
  icons.set(key, u);
  return u;
}

/* Title scene art & pixel lettering */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dith = (px: number, py: number) => (BAYER[(py & 3) * 4 + (px & 3)] + 0.5) / 16;

const G5: Record<string, string> = {
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11100 10010 10001 10001 10001 10010 11100',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '111 010 010 010 010 010 111',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 11001 11001 10101 10011 10011 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
  '/': '00001 00001 00010 00100 01000 10000 10000',
  '?': '01110 10001 00001 00110 00100 00000 00100',
  ' ': '000 000 000 000 000 000 000',
};

const G7: Record<string, string> = {
  E: '1111111 1100011 1100000 1100100 1111100 1100100 1100000 1100011 1111111',
  M: '1100011 1110111 1111111 1101011 1100011 1100011 1100011 1100011 1100011',
  B: '1111110 1100011 1100011 1100011 1111110 1100011 1100011 1100011 1111110',
  R: '1111110 1100011 1100011 1100011 1111110 1101100 1100110 1100011 1100011',
  D: '1111100 1100110 1100011 1100011 1100011 1100011 1100011 1100110 1111100',
  U: '1100011 1100011 1100011 1100011 1100011 1100011 1100011 1100011 0111110',
  N: '1100011 1110011 1110011 1111011 1101111 1100111 1100111 1100011 1100011',
};

function layoutText(str: string, font: Record<string, string>, gap: number) {
  const glyphs = [...str.toUpperCase()].map((ch) => (font[ch] || font[' '] || '000').split(' '));
  return { glyphs, w: glyphs.reduce((s, g) => s + g[0].length + gap, 0) - gap, h: glyphs[0].length };
}

function paintGlyphs(
  x: CanvasRenderingContext2D,
  ly: { glyphs: string[][] },
  ox: number,
  oy: number,
  s: number,
  colorAt: (yOff: number) => string,
  gap: number,
) {
  let cx = ox;
  ly.glyphs.forEach((g) => {
    g.forEach((row, j) => {
      [...row].forEach((b, i) => {
        if (b === '1') {
          for (let v = 0; v < s; v++) R(x, colorAt(j * s + v), cx + i * s, oy + j * s + v, s, 1);
        }
      });
    });
    cx += (g[0].length + gap) * s;
  });
}

function renderPixelText(str: string, color = '#eadfbe', shadow = '#0a0820'): HTMLCanvasElement {
  const ly = layoutText(str, G5, 1);
  const [c, x] = mk(ly.w + 1, ly.h + 1);
  paintGlyphs(x, ly, 1, 1, 1, () => shadow, 1);
  paintGlyphs(x, ly, 0, 0, 1, () => color, 1);
  return c;
}

function renderLogo(): HTMLCanvasElement {
  const big = layoutText('EMBERDUNE', G7, 1);
  const sub = layoutText('CHRONICLES', G5, 2);
  const W = big.w * 2 + 8;
  const H = big.h * 2 + 22;
  const [c, x] = mk(W, H);
  const [m, mx] = mk(W, H);
  const bands = [
    '#ffe3b0', '#ffe3b0', '#f6bd7e', '#f6bd7e', '#e39a5e', '#e39a5e', '#e39a5e',
    '#c97c48', '#c97c48', '#c97c48', '#a8603a', '#a8603a', '#8d4c31', '#8d4c31',
    '#4f9d8c', '#3d8478', '#2f6c66', '#2f6c66',
  ];
  paintGlyphs(mx, big, 3, 2, 2, (v) => bands[v] || '#2f6c66', 1);
  const src = mx.getImageData(0, 0, W, H).data;
  const solid = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && src[(j * W + i) * 4 + 3] > 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (solid(i, j)) continue;
      let near = false;
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) if (solid(i + a, j + b)) near = true;
      }
      if (near) R(x, '#12092a', i, j);
      else if (solid(i - 2, j - 3) || solid(i - 1, j - 3)) R(x, 'rgba(6,4,20,.75)', i, j);
    }
  }
  x.drawImage(m, 0, 0);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) if (solid(i, j) && !solid(i, j - 1)) R(x, '#fff4d8', i, j);
  }
  const sy = big.h * 2 + 10;
  const sx = Math.round((W - sub.w) / 2);
  paintGlyphs(x, sub, sx + 1, sy + 1, 1, () => '#0a0820', 2);
  paintGlyphs(x, sub, sx, sy, 1, (v) => (v < 3 ? '#a6f2e2' : '#5fd6c4'), 2);
  [[3, sx - 8], [sx + sub.w + 8, W - 3]].forEach(([a, b]) => {
    R(x, '#c07a48', a, sy + 3, b - a, 1);
    R(x, '#5a3326', a, sy + 4, b - a, 1);
  });
  [sx - 6, sx + sub.w + 5].forEach((cx) => {
    R(x, '#ff9d45', cx, sy + 2, 1, 3);
    R(x, '#ff9d45', cx - 1, sy + 3, 3, 1);
    R(x, '#ffe3b0', cx, sy + 3);
  });
  return c;
}

function menuBands(x: CanvasRenderingContext2D, W: number, y0: number, y1: number, stops: string[]): void {
  for (let y = y0; y < y1; y++) {
    const f = ((y - y0) / Math.max(1, y1 - y0 - 1)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(f));
    const t = f - i;
    for (let px = 0; px < W; px++) R(x, t > dith(px, y) ? stops[i + 1] : stops[i], px, y);
  }
}

function menuRidge(
  x: CanvasRenderingContext2D,
  W: number,
  base: number,
  amp: number,
  color: string,
  rim: string,
  seed: number,
  flat: boolean,
): void {
  const r = rng(seed);
  const pts: number[] = [];
  for (let i = 0; i <= Math.ceil(W / 22) + 1; i++) pts.push(r());
  for (let px = 0; px < W; px++) {
    const k = px / 22;
    const i = Math.floor(k);
    let t = k - i;
    if (flat) t = Math.max(0, Math.min(1, (t - 0.3) * 2.5));
    const h = Math.round((pts[i] + (pts[i + 1] - pts[i]) * t) * amp + (flat ? 0 : Math.sin(px * 0.31) * 0.8));
    R(x, color, px, base - h, 1, h + 1);
    R(x, rim, px, base - h, 1, 1);
  }
}

function stoneBlock(x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, seed: number, base = '#55527a'): void {
  R(x, base, a, b, w, h);
  const r = rng(seed);
  for (let j = 0; j < h; j += 4) {
    R(x, '#3c3a60', a, b + j + 3, w, 1);
    for (let i = ((j / 4) % 2) * 4 + 3; i < w - 1; i += 8) {
      R(x, '#3c3a60', a + i, b + j, 1, Math.min(3, h - j));
    }
  }
  for (let n = 0; n < (w * h) / 38; n++) R(x, r() < 0.5 ? '#6b6892' : '#46446c', a + r() * (w - 2), b + r() * h, 2, 1);
  const lit = Math.max(2, (w * 0.24) | 0);
  const dark = Math.max(2, (w * 0.28) | 0);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (i >= w - lit && (i - (w - lit)) / lit > dith(i, j)) R(x, 'rgba(176,190,230,.28)', a + i, b + j);
      if (i < dark && 1 - i / dark > dith(i, j)) R(x, 'rgba(10,8,32,.5)', a + i, b + j);
    }
  }
}

function archWindow(x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, wins: Array<[number, number, number, number]>): void {
  R(x, '#201a38', a - 1, b, w + 2, h + 1);
  R(x, '#201a38', a, b - 1, w, 1);
  R(x, '#ffb454', a, b + 1, w, h - 1);
  R(x, '#ffb454', a + 1, b, w - 2, 1);
  R(x, '#ffe2a4', a + 1, b + 2, w - 2, Math.max(1, h - 5));
  R(x, '#8a4a2c', a + (w >> 1), b + 1, 1, h - 1);
  R(x, '#9aa0c4', a - 1, b + h + 1, w + 2, 1);
  wins.push([a, b, w, h]);
}

function dome(x: CanvasRenderingContext2D, cx: number, by: number, r: number): void {
  for (let j = 0; j <= r; j++) {
    const w = Math.floor(Math.sqrt(r * r - j * j * 0.98));
    const y = by - j;
    for (let i = -w; i <= w; i++) {
      const lx = (i / r + 1) / 2 + (j / r) * 0.25;
      let c = lx > 0.86 ? '#e6a36c' : lx > 0.62 ? '#bd7447' : lx > 0.34 ? '#8f5236' : '#5f3430';
      if (lx - 0.62 > 0 && lx - 0.62 < 0.06 && dith(i + 64, y) > 0.5) c = '#e6a36c';
      R(x, c, cx + i, y);
    }
  }
  const r2 = rng(417);
  for (let n = 0; n < 34; n++) {
    const i = Math.round((r2() * 2 - 1) * r * 0.92);
    const top = Math.floor(Math.sqrt(Math.max(0, r * r - i * i)));
    const y = by - Math.floor(r2() * top * 0.7);
    const len = 2 + r2() * 7;
    for (let k = 0; k < len && y + k <= by; k++) {
      R(x, i > r * 0.35 ? '#66c2ae' : i > -r * 0.3 ? '#3f9a8c' : '#2c6a68', cx + i, y + k);
    }
  }
  [-0.62, -0.22, 0.62].forEach((f) => {
    for (let j = 0; j < r; j++) R(x, 'rgba(35,16,28,.55)', cx + Math.round(f * Math.sqrt(r * r - j * j)), by - j);
  });
  R(x, '#2a1a2c', cx - r - 2, by, r * 2 + 5, 4);
  R(x, '#d08a55', cx - r - 2, by, r * 2 + 5, 1);
  R(x, '#3f9a8c', cx - r - 2, by + 3, r * 2 + 5, 1);
  for (let i = -r; i <= r; i += 6) R(x, '#e6a36c', cx + i, by + 1, 2, 2);
}

function spire(x: CanvasRenderingContext2D, cx: number, by: number, half: number, h: number): void {
  for (let j = 0; j < h; j++) {
    const w = Math.round(half * (1 - j / h));
    R(x, '#6e3d2e', cx - w, by - j, w * 2 + 1, 1);
    R(x, '#b5704a', cx + 1, by - j, w, 1);
    if (j % 5 === 2) R(x, '#3f9a8c', cx - w, by - j, w * 2 + 1, 1);
  }
  R(x, '#2a1a2c', cx - half - 1, by + 1, half * 2 + 3, 2);
  R(x, '#e6a36c', cx, by - h - 5, 1, 6);
  R(x, '#ffe3b0', cx - 1, by - h - 4, 3, 1);
}

export interface MenuSceneData {
  W: number;
  H: number;
  HZ: number;
  ox: number;
  top: number;
  land: HTMLCanvasElement;
  fore: HTMLCanvasElement;
  stars: Array<{ x: number; y: number; p: number; big: boolean }>;
  wins: Array<[number, number, number, number]>;
  moon: { x: number; y: number; r: number };
  fire: { x: number; y: number };
  lamp: { x: number; y: number };
}

function lineMenu(x: CanvasRenderingContext2D, c: string, x0: number, y0: number, x1: number, y1: number, t = 1): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) R(x, c, Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), t, t);
}

function buildMenuScene(W: number, H: number): MenuSceneData {
  const HZ = Math.round(H * 0.68);
  const ox = Math.round(Math.max(W * 0.69, Math.min(W - 78, 250)));
  const top = HZ - 46;
  const [land, x] = mk(W, HZ);
  const r = rng(2026);
  const wins: Array<[number, number, number, number]> = [];
  menuBands(x, W, 0, HZ, ['#0b0a22', '#141338', '#1f2154', '#2b3a6a', '#3a5c7c', '#5f8d90']);
  const stars: Array<{ x: number; y: number; p: number; big: boolean }> = [];
  for (let i = 0; i < (W * HZ) / 330; i++) {
    const s = { x: (r() * W) | 0, y: (r() * r() * HZ * 0.85) | 0, p: r() * 6.28, big: r() < 0.035 };
    R(x, r() < 0.25 ? '#9fb4e8' : '#6f78ae', s.x, s.y);
    if (r() < 0.3) stars.push(s);
  }
  const mx = Math.min(W - 34, ox + 78);
  const my = Math.round(H * 0.17);
  const mr = Math.max(17, Math.round(H * 0.082));
  for (let j = -mr * 2; j <= mr * 2; j++) {
    for (let i = -mr * 2; i <= mr * 2; i++) {
      const d = Math.hypot(i, j) / mr;
      if (d > 1 && d < 2 && (2 - d) * 0.55 > dith(i + 80, j + 80)) R(x, 'rgba(150,176,224,.22)', mx + i, my + j);
    }
  }
  disc(x, '#d9ccaa', mx, my, mr);
  disc(x, '#f3ead0', mx + 2, my - 1, mr - 2);
  [[-0.4, -0.25, 0.22], [0.2, 0.3, 0.17], [0.35, -0.4, 0.11], [-0.2, 0.45, 0.1], [0.05, -0.05, 0.08]].forEach(([a, b, s]) => {
    const cr = Math.max(1, Math.round(s * mr));
    disc(x, '#cbbd9d', (mx + a * mr) | 0, (my + b * mr) | 0, cr);
    disc(x, '#ded1b0', ((mx + a * mr) | 0) + 1, ((my + b * mr) | 0) + 1, Math.max(0, cr - 1));
  });
  for (let n = 0; n < 9; n++) {
    const cy = (HZ * (0.18 + r() * 0.5)) | 0;
    const cx = (r() * W) | 0;
    const len = 30 + r() * 80;
    for (let k = 0; k < 3; k++) {
      for (let i = k * 7; i < len - k * 11; i++) {
        if (dith(cx + i, cy + k) < 0.55) R(x, 'rgba(105,122,178,.28)', cx + i, cy + k);
      }
    }
  }
  menuRidge(x, W, HZ - 9, 30, '#2c4067', '#4d6c8c', 11, true);
  menuRidge(x, W, HZ - 4, 19, '#202d52', '#3a5278', 23, false);
  menuRidge(x, W, HZ - 1, 10, '#161d3c', '#32456a', 37, false);
  const prof = [[-96, 0], [-82, 13], [-70, 17], [-62, 31], [-50, 35], [-44, 46], [48, 46], [54, 36], [66, 33], [72, 19], [86, 14], [102, 0]];
  const heightAt = (i: number) => {
    for (let k = 1; k < prof.length; k++) {
      if (i <= prof[k][0]) {
        const [a, b] = prof[k - 1];
        const [c, d] = prof[k];
        return b + ((d - b) * (i - a)) / (c - a);
      }
    }
    return 0;
  };
  for (let i = -96; i <= 102; i++) {
    const h = Math.round(heightAt(i) + (Math.abs(i) < 44 ? 0 : r() * 2));
    R(x, i > 40 ? '#3f3860' : i < -40 ? '#1d1934' : '#2a2446', ox + i, HZ - h, 1, h);
    R(x, i > 20 ? '#8d86b4' : '#554c78', ox + i, HZ - h, 1, 1);
  }
  for (let n = 0; n < 150; n++) {
    const i = Math.round(r() * 184 - 90);
    const h = heightAt(i);
    if (h < 5) continue;
    const y = HZ - Math.round(r() * (h - 3)) - 1;
    const len = 2 + r() * 7;
    R(x, r() < 0.55 ? '#18142c' : '#4a4270', ox + i, y, Math.min(len, 4), 1);
    if (r() < 0.4) R(x, '#18142c', ox + i, y, 1, Math.min(len, HZ - y));
  }
  stoneBlock(x, ox - 40, top - 52, 14, 52, 5);
  spire(x, ox - 33, top - 54, 9, 20);
  archWindow(x, ox - 35, top - 43, 4, 8, wins);
  archWindow(x, ox - 35, top - 22, 4, 7, wins);
  stoneBlock(x, ox + 18, top - 27, 30, 27, 9);
  R(x, '#2a1a2c', ox + 17, top - 31, 33, 4);
  R(x, '#bd7447', ox + 17, top - 31, 33, 1);
  for (let i = 0; i < 32; i += 6) R(x, '#77759c', ox + 18 + i, top - 35, 3, 4);
  [24, 33, 42].forEach((i) => archWindow(x, ox + i - 2, top - 18, 5, 11, wins));
  stoneBlock(x, ox - 23, top - 56, 43, 56, 13, '#605d86');
  R(x, '#9a97bc', ox - 25, top - 31, 47, 2);
  R(x, '#34325a', ox - 25, top - 29, 47, 2);
  [-15, -3, 9].forEach((i) => archWindow(x, ox + i, top - 48, 5, 11, wins));
  R(x, '#201a38', ox - 7, top - 19, 11, 19);
  R(x, '#201a38', ox - 5, top - 21, 7, 2);
  R(x, '#7a4632', ox - 5, top - 18, 7, 18);
  R(x, '#a8643c', ox - 2, top - 18, 1, 18);
  archWindow(x, ox - 17, top - 20, 4, 8, wins);
  archWindow(x, ox + 10, top - 20, 4, 8, wins);
  dome(x, ox - 2, top - 60, 24);
  for (let k = 0; k < 17; k++) R(x, '#120c22', ox - 1 + ((k * 0.42) | 0), top - 66 - k, 7, 1);
  const bx = ox + 4;
  const by = top - 74;
  const ang = Math.atan2(my - by, mx - bx);
  const tx = Math.round(bx + Math.cos(ang) * 31);
  const ty = Math.round(by + Math.sin(ang) * 31);
  lineMenu(x, '#1a1230', bx - 1, by - 1, tx - 1, ty - 1, 6);
  lineMenu(x, '#a8643c', bx, by, tx, ty, 4);
  lineMenu(x, '#f0b47c', bx, by, tx, ty, 1);
  lineMenu(x, '#66c2ae', tx - 2, ty - 1, tx + 1, ty + 1, 4);
  R(x, '#eaf6ff', tx + 2, ty, 2, 2);
  R(x, '#4a4770', ox - 46, top - 3, 96, 4);
  R(x, '#9a97bc', ox - 46, top - 4, 96, 1);
  for (let i = -46; i < 50; i += 7) {
    R(x, '#6b6892', ox + i, top - 8, 2, 5);
    R(x, '#b3b0d2', ox + i, top - 9, 2, 1);
  }
  let sx = ox - 6;
  let sy = top + 2;
  [[-1, 8], [1, 9], [-1, 7]].forEach(([d, n]) => {
    for (let k = 0; k < n && sy < HZ - 2; k++) {
      R(x, '#16122a', sx - 1, sy + 1, 6, 2);
      R(x, k % 2 ? '#625a8a' : '#756d9e', sx, sy, 4, 1);
      sx += d * 2;
      sy += 2;
    }
    R(x, '#16122a', sx - 2, sy + 1, 9, 2);
    R(x, '#756d9e', sx - 1, sy, 7, 1);
  });
  R(x, '#201a38', ox + 56, HZ - 33, 1, 10);
  R(x, '#ffb454', ox + 55, HZ - 36, 3, 3);
  R(x, '#8ea9bd', 0, HZ - 1, W, 1);

  const [fore, f] = mk(W, H);
  const bank = (px: number) => {
    const a = Math.max(0, 1 - px / (W * 0.5));
    const b = Math.max(0, (px - W * 0.84) / (W * 0.16));
    return Math.round(a * a * (H - HZ) * 0.62 + b * (H - HZ) * 0.45 + 7 + Math.sin(px * 0.07) * 2 + Math.sin(px * 0.23));
  };
  for (let px = 0; px < W; px++) {
    const h = bank(px);
    const y = H - h;
    R(f, '#12102a', px, y, 1, h);
    R(f, '#b9bdd6', px, y, 1, 1);
    if (dith(px, y) < 0.6) R(f, '#6d7096', px, y + 1);
    if (dith(px, y + 2) < 0.3) R(f, '#464870', px, y + 2);
  }
  for (let n = 0; n < W / 3; n++) {
    const px = (r() * W) | 0;
    const d = r() * (bank(px) - 5) + 4;
    if (d < bank(px)) R(f, r() < 0.3 ? '#6d7096' : '#2c2a4e', px, (H - d) | 0, 1 + r() * 4, 1);
  }
  const rock = (cx: number, cy: number, w: number, h: number) => {
    for (let j = 0; j < h; j++) {
      const ww = Math.round(w * Math.sqrt((j + 1) / h));
      R(f, '#0c0a1e', cx - ww / 2, cy - h + j, ww, 1);
      R(f, '#5a5884', cx - ww / 2 + ww - 3, cy - h + j, 2, 1);
    }
    R(f, '#9ea2c4', cx - 2, cy - h, 6, 1);
  };
  rock(W * 0.06, H - bank((W * 0.06) | 0) + 7, 36, 17);
  rock(W * 0.115, H - bank((W * 0.115) | 0) + 6, 22, 10);
  rock(W * 0.95, H - bank((W * 0.95) | 0) + 6, 34, 15);
  const reeds = (cx: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const px = (cx + r() * 34 - 17) | 0;
      const y = H - bank(Math.max(0, Math.min(W - 1, px))) + 3;
      const h = 7 + r() * 17;
      const lean = r() * 8 - 4;
      lineMenu(f, '#0c0a1e', px, y, (px + lean) | 0, (y - h) | 0);
      if (r() < 0.45) R(f, '#7a5a52', px + lean - 1, y - h - 2, 2, 4);
    }
  };
  reeds(W * 0.025, 22);
  reeds(W * 0.19, 12);
  reeds(W * 0.91, 18);
  const fx = Math.round(Math.min(W - 40, Math.max(W * 0.47, 150)));
  const fy = H - bank(fx) + 3;
  lineMenu(f, '#0c0a1e', fx - 5, fy, fx - 2, fy - 9, 2);
  lineMenu(f, '#0c0a1e', fx + 5, fy, fx + 2, fy - 9, 2);
  R(f, '#6e3d2e', fx - 7, fy - 13, 15, 4);
  R(f, '#d08a55', fx - 8, fy - 14, 17, 1);
  R(f, '#3f9a8c', fx - 6, fy - 10, 13, 1);

  return {
    W,
    H,
    HZ,
    ox,
    top,
    land,
    fore,
    stars,
    wins,
    moon: { x: mx, y: my, r: mr },
    fire: { x: fx, y: fy - 15 },
    lamp: { x: ox + 56, y: HZ - 35 },
  };
}

function glow(x: CanvasRenderingContext2D, cx: number, cy: number, rad: number, rgb: string, a: number): void {
  for (let k = 3; k >= 1; k--) {
    x.fillStyle = `rgba(${rgb},${a / k})`;
    const q = Math.round((rad * k) / 3);
    for (let j = -q; j <= q; j++) {
      const w = Math.floor(Math.sqrt(q * q - j * j));
      x.fillRect(cx - w, cy + j, w * 2 + 1, 1);
    }
  }
}

function drawMenuScene(x: CanvasRenderingContext2D, S: MenuSceneData, t: number): void {
  const { W, H, HZ } = S;
  x.drawImage(S.land, 0, 0);
  S.stars.forEach((s) => {
    const v = Math.sin(t * 1.7 + s.p);
    if (v > 0.35) {
      R(x, v > 0.8 ? '#ffffff' : '#c3d2ff', s.x, s.y);
      if (s.big && v > 0.75) {
        R(x, '#8fa4e0', s.x - 1, s.y, 3, 1);
        R(x, '#8fa4e0', s.x, s.y - 1, 1, 3);
        R(x, '#fff', s.x, s.y);
      }
    }
  });
  const shoot = (t % 11) / 11;
  if (shoot < 0.07) {
    const q = shoot / 0.07;
    for (let i = 0; i < 12; i++) {
      R(x, i < 3 ? '#fff' : 'rgba(170,196,255,.55)', W * 0.62 - q * 60 + i * 2, HZ * 0.08 + q * 26 - i);
    }
  }
  S.wins.forEach(([a, b, w, h], i) => {
    glow(x, a + (w >> 1), b + (h >> 1), 8, '255,170,80', 0.06 + 0.025 * Math.sin(t * 3 + i * 2.3));
  });
  glow(x, S.lamp.x + 1, S.lamp.y + 1, 7, '255,170,80', 0.1 + 0.03 * Math.sin(t * 7));
  const px = S.ox + 47;
  const py = S.top - 35;
  R(x, '#9a97bc', px, py - 16, 1, 16);
  for (let i = 0; i < 15; i++) {
    const w = Math.round(Math.sin(i * 0.55 - t * 3.4) * (i / 9));
    R(x, i % 6 < 3 ? '#5fd6c4' : '#3f9a8c', px + 1 + i, py - 16 + w, 1, Math.max(1, 6 - ((i >> 1) | 0)));
  }
  R(x, '#10153a', 0, HZ, W, H - HZ);
  for (let y = HZ; y < H; y++) {
    const d = y - HZ;
    const srcY = Math.max(0, HZ - 1 - Math.round(d * 1.55));
    const off = Math.round(Math.sin(y * 0.83 + t * 1.9) * (0.4 + d * 0.035) + Math.sin(y * 0.27 - t * 1.1) * (d * 0.03));
    x.drawImage(S.land, 0, srcY, W, 1, off, y, W, 1);
    R(x, `rgba(9,14,44,${Math.min(0.78, 0.34 + (d / (H - HZ)) * 0.5)})`, 0, y, W, 1);
  }
  for (let d = 2; d < H - HZ; d += 3) {
    const w = 3 + d * 0.32;
    const wob = Math.sin(t * 2.2 + d * 1.7) * (2 + d * 0.08);
    const len = Math.max(2, w * (0.55 + 0.45 * Math.sin(t * 3 + d)));
    R(x, d % 2 ? 'rgba(243,234,208,.7)' : 'rgba(170,200,224,.55)', S.moon.x + wob - len / 2, HZ + d, len, 1);
  }
  const r = rng(77);
  for (let i = 0; i < 70; i++) {
    const gx = r() * W;
    const gy = HZ + 2 + r() * (H - HZ - 4);
    const p = r() * 6.28;
    const v = Math.sin(t * 1.3 + p);
    if (v > 0.55) {
      R(x, `rgba(125,214,206,${(v - 0.55) * 0.9})`, gx + Math.sin(t * 0.6 + p) * 5, gy, 2 + (v > 0.85 ? 3 : 0), 1);
    }
  }
  x.drawImage(S.fore, 0, 0);
  const F = S.fire;
  glow(x, F.x, F.y, 34, '255,130,50', 0.085 + 0.02 * Math.sin(t * 9) + 0.012 * Math.sin(t * 23));
  for (let i = -5; i <= 5; i++) {
    const h = Math.max(2, Math.round((1 - Math.abs(i) / 6) * 13 + Math.sin(t * 11 + i * 2.1) * 2.5 + Math.sin(t * 17 + i) * 1.5));
    R(x, '#d9482b', F.x + i, F.y - h, 1, h);
    R(x, '#ff9d45', F.x + i, F.y - h * 0.68, 1, h * 0.68);
    if (Math.abs(i) < 3) R(x, '#ffe08a', F.x + i, F.y - h * 0.36, 1, h * 0.36);
  }
  const e = rng(9001);
  for (let i = 0; i < 40; i++) {
    const sp = 0.22 + e() * 0.3;
    const ph = e();
    const k = (t * sp + ph) % 1;
    const sw = e() * 6.28;
    const dx = e() * 44 - 12;
    const ex = F.x + dx * k + Math.sin(t * 2.3 + sw) * 5 * k;
    const ey = F.y - 6 - k * (36 + e() * 70);
    if (k < 0.88 || Math.sin(t * 20 + sw) > 0) {
      R(x, k < 0.3 ? '#ffe08a' : k < 0.65 ? '#ff9d45' : '#c95134', ex, ey, k < 0.3 && i % 3 === 0 ? 2 : 1, 1);
    }
  }
  for (let i = 0; i < 46; i++) {
    const bx = e() * W;
    const by = e() * H;
    const vx = 3 + e() * 7;
    const vy = 4 + e() * 9;
    const p = e() * 6.28;
    const ex = (bx + t * vx + Math.sin(t * 0.9 + p) * 7) % W;
    const ey = H - ((H - by + t * vy) % H);
    const v = Math.sin(t * 2 + p);
    if (v > -0.25) {
      R(x, v > 0.65 ? '#ffc470' : '#d0663a', ex, ey, i % 9 === 0 ? 2 : 1, i % 9 === 0 ? 2 : 1);
      if (v > 0.85) R(x, 'rgba(255,150,70,.25)', ex - 1, ey - 1, 3, 3);
    }
  }
}

export const EmberArt = {
  mk,
  text: renderPixelText,
  logo: renderLogo,
  build: buildMenuScene,
  draw: drawMenuScene,
};
