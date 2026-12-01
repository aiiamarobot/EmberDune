import type {
  CastTier,
  ClassId,
  HeroPoseKind,
  RoamVfx,
  VfxCastContext,
  VfxCastTarget,
  VfxParticle,
} from '../types/game';
import { drawStickmanCharacter } from './pixelArt';

const TILT = 0.62;
const MAX_VFX = 64;
const MAX_PARTICLES = 380;
const INK = '#09090b';

export type ScreenProjectFn = (wx: number, wy: number) => [number, number];

export interface VfxSpawnContext {
  playerX: number;
  playerY: number;
  playerFace: 1 | -1;
  classId: ClassId;
  accentHex: string;
}

export interface VfxPool {
  vfxs: RoamVfx[];
  particles: VfxParticle[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function snap2(v: number): number {
  return Math.round(v * 0.5) * 2;
}

function isBasicAttackVfx(v: Pick<RoamVfx | VfxCastContext, 'skillId' | 'type'>): boolean {
  return !v.skillId && (v.type === 'slash' || v.type === 'fireball');
}

function resolveEffectiveTier(v: Pick<RoamVfx | VfxCastContext, 'castTier' | 'twistKind' | 'useAap' | 'step' | 'isAoe'>): CastTier {
  if (v.castTier) return v.castTier;
  if (v.twistKind === 'awakening' || v.useAap) return 'awakening';
  if (v.twistKind === 'succession' || (v.step ?? 0) >= 3) return 'finisher';
  if ((v.step ?? 0) === 2 || v.isAoe) return 'combo';
  return 'opener';
}

function getTierScale(v: RoamVfx): number {
  if (isBasicAttackVfx(v)) return 0.68;
  const tier = resolveEffectiveTier(v);
  if (tier === 'awakening') return 1.34;
  if (tier === 'finisher') return 1.2;
  if (tier === 'combo') return 1.06;
  return 0.94;
}

function drawPixelDot(
  c: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  size: number,
  color: string,
  coreColor?: string,
  outline = true,
): void {
  const px = snap2(sx);
  const py = snap2(sy);
  const s = Math.max(2, snap2(size));
  const half = s * 0.5;
  if (outline && s >= 4) {
    c.fillStyle = INK;
    c.fillRect(px - half - 1, py - half - 1, s + 2, s + 2);
  }
  c.fillStyle = color;
  c.fillRect(px - half, py - half, s, s);
  if (coreColor && s >= 4) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = coreColor;
    const cs = Math.max(2, Math.floor(s * 0.5));
    c.fillRect(px - Math.floor(cs * 0.5), py - Math.floor(cs * 0.5), cs, cs);
    c.restore();
  }
}

function drawTiltedEllipse(
  c: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rx: number,
  ry: number,
  fill: string | null,
  stroke?: string | null,
  lw = 2,
  outlineStroke = true,
): void {
  c.save();
  c.translate(sx, sy);
  c.scale(1, ry / Math.max(1, rx));
  c.beginPath();
  c.arc(0, 0, Math.max(1, rx), 0, Math.PI * 2);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    if (outlineStroke) {
      c.strokeStyle = INK;
      c.lineWidth = lw + 2.4;
      c.stroke();
    }
    c.strokeStyle = stroke;
    c.lineWidth = lw;
    c.stroke();
  }
  c.restore();
}

function drawTiltedRune(
  c: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  rot: number,
  strokeColor: string,
  fillAlphaColor: string,
  opts: {
    sides?: number;
    innerRing?: boolean;
    crossTicks?: boolean;
    doubleRim?: boolean;
    lw?: number;
  } = {},
): void {
  const r = Math.max(8, radius);
  const ry = r * TILT;
  const sides = opts.sides ?? 4;
  const lw = opts.lw ?? 2.2;

  drawTiltedEllipse(c, sx, sy, r, ry, fillAlphaColor, strokeColor, lw, true);

  if (opts.doubleRim) {
    drawTiltedEllipse(c, sx, sy, r * 0.82, ry * 0.82, null, strokeColor, Math.max(1.2, lw * 0.72), true);
  }
  if (opts.innerRing) {
    drawTiltedEllipse(c, sx, sy, r * 0.52, ry * 0.52, null, '#ffffff', 1.2, false);
  }

  // Inscribed geometric polygon projected onto tilted plane
  c.save();
  c.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const px = sx + Math.cos(a) * r * 0.78;
    const py = sy + Math.sin(a) * ry * 0.78;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.strokeStyle = INK;
  c.lineWidth = 3.2;
  c.stroke();
  c.strokeStyle = strokeColor;
  c.lineWidth = 1.5;
  c.stroke();

  if (opts.crossTicks) {
    for (let i = 0; i < 4; i++) {
      const a = rot + i * (Math.PI * 0.5);
      const x0 = sx + Math.cos(a) * (r * 0.86);
      const y0 = sy + Math.sin(a) * (ry * 0.86);
      const x1 = sx + Math.cos(a) * (r * 1.15);
      const y1 = sy + Math.sin(a) * (ry * 1.15);
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.strokeStyle = INK;
      c.lineWidth = 3.4;
      c.stroke();
      c.strokeStyle = strokeColor;
      c.lineWidth = 1.6;
      c.stroke();
      drawPixelDot(c, x1, y1, 4, strokeColor, '#ffffff', true);
    }
  }
  c.restore();
}

function drawJaggedBolt(
  c: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  segments: number,
  jitter: number,
  seed: number,
  outerColor: string,
  innerColor: string,
  width = 3.5,
): void {
  const pts: Array<[number, number]> = [[x0, y0]];
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const osc = Math.sin(seed * 13.7 + i * 4.9) * jitter * (1 - Math.abs(t - 0.5) * 0.35);
    pts.push([snap2(x0 + dx * t + nx * osc), snap2(y0 + dy * t + ny * osc)]);
  }
  pts.push([x1, y1]);

  const tracePath = () => {
    c.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
  };

  c.save();
  c.lineCap = 'square';
  c.lineJoin = 'miter';

  // Dark pixel-art under-stroke
  tracePath();
  c.strokeStyle = INK;
  c.lineWidth = width + 4.5;
  c.stroke();

  // Saturated outer pigment
  tracePath();
  c.strokeStyle = outerColor;
  c.lineWidth = width + 1.5;
  c.stroke();

  // Additive bright inner core
  c.globalCompositeOperation = 'lighter';
  tracePath();
  c.strokeStyle = innerColor;
  c.lineWidth = Math.max(1.8, width * 0.52);
  c.stroke();
  c.restore();
}

function drawOutlinedBeam(
  c: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  outerColor: string,
  coreColor: string,
): void {
  c.save();
  c.lineCap = 'square';

  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1);
  c.strokeStyle = INK;
  c.lineWidth = width + 4.5;
  c.stroke();

  c.strokeStyle = outerColor;
  c.lineWidth = width;
  c.stroke();

  c.globalCompositeOperation = 'lighter';
  c.strokeStyle = coreColor;
  c.lineWidth = Math.max(2, width * 0.44);
  c.stroke();
  c.restore();
}

function drawPixelSlashArc(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startAng: number,
  endAng: number,
  outerColor: string,
  coreColor: string,
  thickness = 6,
  tiltAng = 0,
): void {
  const steps = 16;
  c.save();
  c.translate(cx, cy);
  if (tiltAng !== 0) c.rotate(tiltAng);

  const traceCrescent = (pad: number) => {
    c.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const a = startAng + (endAng - startAng) * u;
      const w = Math.sin(u * Math.PI) * thickness + pad;
      const px = Math.cos(a) * (rx + w * 0.55);
      const py = Math.sin(a) * (ry + w * 0.55);
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    for (let i = steps; i >= 0; i--) {
      const u = i / steps;
      const a = startAng + (endAng - startAng) * u;
      const w = Math.sin(u * Math.PI) * thickness + pad;
      const px = Math.cos(a) * (rx - w * 0.65);
      const py = Math.sin(a) * (ry - w * 0.65);
      c.lineTo(px, py);
    }
    c.closePath();
  };

  // Pass 1: Bold dark ink silhouette under-fill
  traceCrescent(2.4);
  c.fillStyle = INK;
  c.fill();

  // Pass 2: Saturated class pigment crescent
  traceCrescent(0);
  c.fillStyle = outerColor;
  c.fill();

  // Pass 3: Additive bright white-hot leading rim core
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.beginPath();
  for (let i = 1; i < steps; i++) {
    const u = i / steps;
    const a = startAng + (endAng - startAng) * u;
    const px = Math.cos(a) * (rx + thickness * 0.16);
    const py = Math.sin(a) * (ry + thickness * 0.16);
    if (i === 1) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.strokeStyle = coreColor;
  c.lineWidth = Math.max(2, thickness * 0.4);
  c.stroke();
  c.restore();

  // Tip pixel glint
  drawPixelDot(c, Math.cos(endAng) * rx, Math.sin(endAng) * ry, 5, outerColor, '#ffffff', true);
  c.restore();
}

function drawShuriken(
  c: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  rot: number,
  color: string,
): void {
  c.save();
  c.translate(snap2(sx), snap2(sy));
  c.rotate(rot);

  const traceBlades = (pad: number) => {
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI * 0.5);
      c.beginPath();
      c.moveTo(-pad, -2.2 - pad);
      c.lineTo(radius + pad, -2.2 - pad);
      c.lineTo((radius + pad) * 0.45, 2.2 + pad);
      c.lineTo(-pad, 2.2 + pad);
      c.closePath();
      c.fill();
    }
  };

  c.fillStyle = INK;
  traceBlades(1.5);
  c.fillStyle = color;
  traceBlades(0);
  c.fillStyle = '#ffffff';
  c.fillRect(-2, -2, 4, 4);
  c.restore();
}

function drawFeatherArrow(
  c: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  ang: number,
  len: number,
  trailLen: number,
  color: string,
  coreColor: string,
): void {
  c.save();
  c.translate(sx, sy);
  c.rotate(ang);

  if (trailLen > 2) {
    c.strokeStyle = 'rgba(9,9,11,0.7)';
    c.lineWidth = 4.5;
    c.beginPath();
    c.moveTo(-trailLen, 0);
    c.lineTo(0, 0);
    c.stroke();

    const grad = c.createLinearGradient(-trailLen, 0, 0, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, color);
    c.strokeStyle = grad;
    c.lineWidth = 2.8;
    c.beginPath();
    c.moveTo(-trailLen, 0);
    c.lineTo(0, 0);
    c.stroke();
  }

  // Dark pixel casing
  c.fillStyle = INK;
  c.fillRect(-len * 0.5 - 1, -3, len + 2, 6);
  c.fillRect(len * 0.5 - 3, -4, 6, 8);
  c.fillRect(len * 0.5 + 1, -2, 6, 4);

  // Colored shaft & bright core
  c.fillStyle = color;
  c.fillRect(-len * 0.5, -2, len, 4);
  c.fillStyle = coreColor;
  c.fillRect(-len * 0.35, -1, len * 0.85, 2);

  // Broad arrow head
  c.fillStyle = color;
  c.fillRect(len * 0.5 - 2, -3, 4, 6);
  c.fillStyle = '#ffffff';
  c.fillRect(len * 0.5 + 1, -1, 4, 2);
  c.restore();
}

function resolveVfxDuration(ctx: VfxCastContext): number {
  if (isBasicAttackVfx(ctx)) return 0.34;
  const sid = ctx.skillId || '';
  const tier = resolveEffectiveTier(ctx);
  if (
    ctx.type === 'cataclysm' ||
    ctx.type === 'grave_lava' ||
    ctx.type === 'serpent_sura' ||
    ctx.type === 'echo_clones' ||
    ctx.type === 'greatbow_blast'
  ) {
    return 0.88;
  }
  if (ctx.type === 'meteor' || ctx.type === 'arrow_rain' || sid === 'wz_b4') {
    return 0.78;
  }
  if (ctx.type === 'heal_aura') return 0.78;
  if (tier === 'awakening') return 0.82;
  if (tier === 'finisher') return 0.72;
  if (tier === 'combo') return 0.62;
  return 0.52;
}

function getThemeColors(v: RoamVfx): { primary: string; secondary: string; core: string; glowFill: string } {
  const sid = v.skillId || '';
  if (sid === 'wz_c2' || sid === 'wz_b4') {
    return {
      primary: '#38bdf8',
      secondary: '#bae6fd',
      core: '#f0f9ff',
      glowFill: 'rgba(56,189,248,0.2)',
    };
  }
  if (sid === 'wz_k1' || sid === 'wz_k3') {
    return {
      primary: '#0ea5e9',
      secondary: '#67e8f9',
      core: '#ecfeff',
      glowFill: 'rgba(14,165,233,0.22)',
    };
  }
  if (v.type === 'cataclysm') {
    return {
      primary: '#f97316',
      secondary: '#38bdf8',
      core: '#fffbeb',
      glowFill: 'rgba(249,115,22,0.2)',
    };
  }
  if (v.type === 'fireball' || v.type === 'meteor' || v.type === 'grave_lava') {
    return {
      primary: '#f97316',
      secondary: '#fbbf24',
      core: '#fffbeb',
      glowFill: 'rgba(249,115,22,0.2)',
    };
  }
  if (v.type === 'lightning') {
    return {
      primary: '#38bdf8',
      secondary: '#e0f2fe',
      core: '#ffffff',
      glowFill: 'rgba(56,189,248,0.18)',
    };
  }
  if (v.type === 'heal_aura') {
    return {
      primary: '#10b981',
      secondary: '#fde68a',
      core: '#ecfdf5',
      glowFill: 'rgba(16,185,129,0.2)',
    };
  }
  if (v.type === 'slash_red' || v.type === 'cross_red') {
    return {
      primary: v.useAap ? '#fb923c' : '#f43f5e',
      secondary: v.useAap ? '#fbbf24' : '#fda4af',
      core: '#fff1f2',
      glowFill: v.useAap ? 'rgba(251,146,60,0.2)' : 'rgba(244,63,94,0.19)',
    };
  }
  if (v.type === 'behead_crimson') {
    return {
      primary: '#ef4444',
      secondary: v.useAap ? '#fbbf24' : '#c084fc',
      core: '#fef2f2',
      glowFill: 'rgba(239,68,68,0.2)',
    };
  }
  if (v.type === 'slash_purple' || v.type === 'shadow_stomp' || v.type === 'serpent_sura') {
    return {
      primary: '#a855f7',
      secondary: v.useAap ? '#f43f5e' : '#e879f9',
      core: '#faf5ff',
      glowFill: 'rgba(168,85,247,0.2)',
    };
  }
  if (
    v.type === 'punch_gold' ||
    v.type === 'wolf_dash' ||
    v.type === 'spiral_gold' ||
    v.type === 'echo_clones'
  ) {
    return {
      primary: '#f59e0b',
      secondary: '#fde047',
      core: '#fffbeb',
      glowFill: 'rgba(245,158,11,0.2)',
    };
  }
  if (
    v.type === 'arrow_beam' ||
    v.type === 'arrow_fan' ||
    v.type === 'arrow_rain' ||
    v.type === 'greatbow_blast'
  ) {
    return {
      primary: v.classId === 'wizard' ? '#38bdf8' : '#10b981',
      secondary: v.useAap ? '#fbbf24' : v.classId === 'wizard' ? '#bae6fd' : '#6ee7b7',
      core: '#f0fdf4',
      glowFill: v.useAap ? 'rgba(251,191,36,0.19)' : 'rgba(16,185,129,0.18)',
    };
  }
  if (v.type === 'slam_earth') {
    return {
      primary: v.useAap ? '#f59e0b' : v.color || '#d97706',
      secondary: '#fde68a',
      core: '#fef3c7',
      glowFill: 'rgba(217,119,6,0.19)',
    };
  }
  return {
    primary: v.color || '#fbbf24',
    secondary: '#fde68a',
    core: '#ffffff',
    glowFill: 'rgba(251,191,36,0.16)',
  };
}

export function spawnParticles(
  pool: VfxPool,
  x: number,
  y: number,
  count: number,
  opts: {
    color: string;
    coreColor?: string;
    speedMin?: number;
    speedMax?: number;
    z?: number;
    vzMin?: number;
    vzMax?: number;
    gravity?: number;
    size?: number;
    durMin?: number;
    durMax?: number;
    kind?: VfxParticle['kind'];
    spreadAngle?: number;
    baseAngle?: number;
  },
): void {
  const sMin = opts.speedMin ?? 45;
  const sMax = opts.speedMax ?? 150;
  const spread = opts.spreadAngle ?? Math.PI * 2;
  const baseA = opts.baseAngle ?? 0;

  for (let i = 0; i < count; i++) {
    if (pool.particles.length >= MAX_PARTICLES) {
      pool.particles.shift();
    }
    const a = baseA + (Math.random() - 0.5) * spread;
    const spd = sMin + Math.random() * (sMax - sMin);
    const dMin = opts.durMin ?? 0.25;
    const dMax = opts.durMax ?? 0.52;
    pool.particles.push({
      x,
      y,
      z: opts.z ?? 8,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      vz: (opts.vzMin ?? 40) + Math.random() * ((opts.vzMax ?? 125) - (opts.vzMin ?? 40)),
      size: opts.size ?? (Math.random() < 0.55 ? 4 : 2),
      color: opts.color,
      coreColor: opts.coreColor ?? '#ffffff',
      t: 0,
      dur: dMin + Math.random() * (dMax - dMin),
      gravity: opts.gravity ?? 250,
      kind: opts.kind ?? 'pixel',
    });
  }
}

export function spawnRichVfx(
  pool: VfxPool,
  typeOrCtx: string | VfxCastContext,
  color: string | undefined,
  ctx: VfxSpawnContext,
  overrideX?: number,
  overrideY?: number,
  overrideDir?: number,
  overrideDur?: number,
): void {
  if (pool.vfxs.length >= MAX_VFX) {
    pool.vfxs.shift();
  }

  const c: VfxCastContext =
    typeof typeOrCtx === 'string'
      ? { type: typeOrCtx, color: color || ctx.accentHex || '#fbbf24' }
      : typeOrCtx;

  const wx = overrideX ?? ctx.playerX;
  const wy = overrideY ?? ctx.playerY;
  const dir = overrideDir ?? ctx.playerFace ?? 1;
  const tx = c.targetX ?? wx + dir * 72;
  const ty = c.targetY ?? wy;
  const targets: VfxCastTarget[] =
    c.targets && c.targets.length > 0 ? c.targets : [{ x: tx, y: ty }];
  const dur = overrideDur ?? resolveVfxDuration(c);
  const castTier = c.skillId ? resolveEffectiveTier(c) : undefined;

  const vfx: RoamVfx = {
    type: c.type,
    skillId: c.skillId,
    skillName: c.skillName,
    castTier,
    classId: c.classId ?? ctx.classId,
    x: wx,
    y: wy,
    targetX: tx,
    targetY: ty,
    targets,
    color: c.color || ctx.accentHex || '#fbbf24',
    t: 0,
    dur,
    seed: Math.random() * 6.28,
    dir: tx >= wx ? (tx === wx ? dir : 1) : -1,
    isAoe: c.isAoe,
    useAap: c.useAap,
    hasFlow: c.hasFlow,
    twistKind: c.twistKind,
    chainCount: c.chainCount,
    step: c.step,
    hadCrit: c.hadCrit,
  };

  pool.vfxs.push(vfx);

  const pal = getThemeColors(vfx);
  const impactX = tx;
  const impactY = ty;
  const aimAng = Math.atan2(ty - wy, tx - wx);
  const tierScale = getTierScale(vfx);
  const isBasic = isBasicAttackVfx(vfx);

  if (c.type === 'hit_spark') {
    spawnParticles(pool, wx, wy, 4, {
      color: vfx.color,
      coreColor: '#ffffff',
      speedMin: 35,
      speedMax: 85,
      z: 10,
      durMin: 0.16,
      durMax: 0.28,
      size: 2,
    });
    return;
  }

  if (isBasic) {
    spawnParticles(pool, impactX, impactY, 4, {
      color: pal.primary,
      coreColor: '#ffffff',
      speedMin: 40,
      speedMax: 95,
      z: 10,
      durMin: 0.18,
      durMax: 0.3,
      size: 2,
      baseAngle: aimAng,
      spreadAngle: Math.PI * 0.9,
    });
    return;
  }

  const tierCount =
    castTier === 'awakening'
      ? 22
      : castTier === 'finisher'
        ? 16
        : castTier === 'combo'
          ? 12
          : 9;

  if (c.type === 'shadow_stomp') {
    spawnParticles(pool, wx, wy, 10, {
      color: '#6b21a8',
      coreColor: '#e2e8f0',
      speedMin: 30,
      speedMax: 85,
      z: 8,
      gravity: 35,
      vzMin: 24,
      vzMax: 64,
      size: 4,
      kind: 'smoke',
    });
    spawnParticles(pool, impactX, impactY, tierCount, {
      color: pal.primary,
      coreColor: pal.core,
      speedMin: 60,
      speedMax: 155 * tierScale,
      z: 8,
      size: 4,
    });
    return;
  }

  if (c.type === 'heal_aura') {
    spawnParticles(pool, wx, wy, 16, {
      color: '#10b981',
      coreColor: '#fef08a',
      speedMin: 20,
      speedMax: 68,
      z: 4,
      gravity: -105,
      vzMin: 48,
      vzMax: 110,
      size: 4,
      durMin: 0.4,
      durMax: 0.72,
      kind: 'ember',
    });
    return;
  }

  if (c.type === 'slam_earth' || c.type === 'grave_lava') {
    const count = c.type === 'grave_lava' ? 24 : tierCount + 2;
    spawnParticles(pool, impactX, impactY, count, {
      color: c.type === 'grave_lava' ? '#f97316' : pal.primary,
      coreColor: c.type === 'grave_lava' ? '#fef08a' : pal.core,
      speedMin: 60,
      speedMax: 165 * tierScale,
      z: 4,
      vzMin: 95,
      vzMax: 195,
      gravity: 330,
      size: c.type === 'grave_lava' ? 6 : 4,
      kind: 'shard',
    });
    return;
  }

  if (c.type === 'lightning') {
    for (const tgt of targets.slice(0, 5)) {
      spawnParticles(pool, tgt.x, tgt.y, Math.round(tierCount * 0.55), {
        color: pal.primary,
        coreColor: '#ffffff',
        speedMin: 65,
        speedMax: 160 * tierScale,
        z: 14,
        gravity: 140,
        size: 4,
      });
    }
    return;
  }

  if (c.type === 'meteor' || c.type === 'arrow_rain' || c.type === 'cataclysm') {
    const burstTargetCount = Math.min(4, targets.length);
    for (let i = 0; i < burstTargetCount; i++) {
      spawnParticles(pool, targets[i].x, targets[i].y, Math.round(tierCount * 0.65), {
        color: pal.primary,
        coreColor: pal.core,
        speedMin: 55,
        speedMax: 165 * tierScale,
        z: 10,
        size: 4,
      });
    }
    return;
  }

  if (c.type === 'echo_clones' || c.type === 'serpent_sura' || c.type === 'greatbow_blast') {
    spawnParticles(pool, impactX, impactY, 24, {
      color: pal.primary,
      coreColor: pal.core,
      speedMin: 80,
      speedMax: 195,
      z: 14,
      size: 6,
      durMin: 0.3,
      durMax: 0.58,
    });
    return;
  }

  spawnParticles(pool, impactX, impactY, tierCount + (c.hasFlow ? 4 : 0), {
    color: pal.primary,
    coreColor: pal.core,
    speedMin: 60,
    speedMax: 150 * tierScale,
    z: 12,
    size: c.hadCrit || castTier === 'finisher' || castTier === 'awakening' ? 4 : 3,
    baseAngle: aimAng,
    spreadAngle: c.isAoe ? Math.PI * 2 : Math.PI * 1.2,
  });
}

export function stepVfxPool(pool: VfxPool, dt: number): void {
  for (let i = pool.vfxs.length - 1; i >= 0; i--) {
    pool.vfxs[i].t += dt;
    if (pool.vfxs[i].t >= pool.vfxs[i].dur) {
      pool.vfxs.splice(i, 1);
    }
  }

  for (let i = pool.particles.length - 1; i >= 0; i--) {
    const pt = pool.particles[i];
    pt.t += dt;
    if (pt.t >= pt.dur) {
      pool.particles.splice(i, 1);
      continue;
    }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vz -= pt.gravity * dt;
    pt.z = Math.max(0, pt.z + pt.vz * dt);
    if (pt.z === 0 && pt.vz < 0) {
      pt.vz = -pt.vz * 0.25;
      pt.vx *= 0.65;
      pt.vy *= 0.65;
    }
  }
}

/**
 * Hero-space unclipped weapon smear drawn around the hero during beat 2 of any skill release.
 */
export function drawHeroSkillSmear(
  c: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  face: 1 | -1,
  pose: HeroPoseKind,
  ap: number,
  color: string,
  tier: CastTier,
): void {
  if (ap <= 0 || ap >= 0.46) return;
  const u = clamp(ap / 0.46, 0, 1);
  const fade = Math.sin(u * Math.PI);
  const tierScale =
    tier === 'awakening' ? 1.28 : tier === 'finisher' ? 1.15 : tier === 'combo' ? 1.05 : 0.96;

  c.save();
  c.globalAlpha = fade * 0.95;

  if (pose === 'whirlwind') {
    const r = (40 + u * 12) * tierScale;
    const rot = u * 7 * face;
    drawPixelSlashArc(c, sx, sy - 18, r, r * TILT, rot, rot + 2.8, color, '#ffffff', 7);
    drawPixelSlashArc(c, sx, sy - 18, r * 0.85, r * 0.85 * TILT, rot + Math.PI, rot + Math.PI + 2.5, '#fde047', '#ffffff', 4);
  } else if (pose === 'overhead_slam' || pose === 'earth_breaker') {
    const r = (34 + u * 10) * tierScale;
    const a0 = face > 0 ? -1.85 : Math.PI - 0.55;
    const a1 = face > 0 ? 0.55 : Math.PI + 1.85;
    drawPixelSlashArc(c, sx + face * 10, sy - 18, r, r * 0.92, a0, a1, color, '#ffffff', 8);
  } else if (pose === 'cross' || pose === 'twin_slash' || pose === 'beast_lunge') {
    const r = (30 + u * 8) * tierScale;
    const base = face > 0 ? -1.05 : Math.PI - 1.05;
    drawPixelSlashArc(c, sx + face * 14, sy - 18, r, r * 0.55, base, base + 2.1, color, '#ffffff', 6, 0.52 * face);
    drawPixelSlashArc(c, sx + face * 14, sy - 18, r * 0.9, r * 0.5, base, base + 2.1, '#ffffff', '#ffffff', 4, -0.52 * face);
  } else if (pose === 'iaijutsu_draw') {
    const reach = (50 + u * 18) * tierScale;
    drawOutlinedBeam(c, sx - face * 8, sy - 20, sx + face * reach, sy - 21, 5 * tierScale, color, '#ffffff');
  } else if (pose === 'shield_bash') {
    const a0 = face > 0 ? -1.1 : Math.PI - 1.1;
    drawPixelSlashArc(c, sx + face * 18, sy - 18, 22 * tierScale, 24 * tierScale, a0, a0 + 2.2, '#fbbf24', '#fffbeb', 7);
  } else if (pose === 'uppercut_kick') {
    const a0 = face > 0 ? -1.9 : Math.PI - 0.1;
    const a1 = face > 0 ? 0.1 : Math.PI + 1.9;
    drawPixelSlashArc(c, sx + face * 8, sy - 20, 28 * tierScale, 32 * tierScale, a0, a1, color, '#ffffff', 6);
  } else if (pose === 'straight_punch') {
    const reach = (36 + u * 12) * tierScale;
    drawOutlinedBeam(c, sx + face * 10, sy - 21, sx + face * reach, sy - 21, 6 * tierScale, color, '#fffbeb');
  } else if (pose === 'sky_call' || pose === 'sanctuary' || pose === 'ground_eruption' || pose === 'cast_bolt') {
    const fx = pose === 'cast_bolt' ? sx + face * 24 : sx + face * 6;
    const fy = pose === 'ground_eruption' ? sy - 8 : pose === 'cast_bolt' ? sy - 22 : sy - 44;
    const ringR = (10 + u * 12) * tierScale;
    drawTiltedEllipse(c, fx, fy, ringR, ringR * 0.72, null, color, 2.4, true);
    drawPixelDot(c, fx, fy, 6 * tierScale, color, '#ffffff', true);
  } else if (pose === 'quick_shot' || pose === 'evasive_fan' || pose === 'sky_volley' || pose === 'solar_full_draw') {
    const bx = sx + face * 22;
    const by = pose === 'sky_volley' ? sy - 34 : sy - 22;
    const r = (14 + u * 8) * tierScale;
    const a0 = face > 0 ? -1.15 : Math.PI - 1.15;
    drawPixelSlashArc(c, bx, by, r * 0.7, r * 1.1, a0, a0 + 2.3, color, '#ffffff', 5);
  } else {
    // Cleave / throw / vanish_drop
    const base = face > 0 ? -1.25 : Math.PI - 1.25;
    const r = (30 + u * 10) * tierScale;
    drawPixelSlashArc(c, sx + face * 12, sy - 18, r, r * 0.84, base + u * 0.35 * face, base + 2.35 + u * 0.35 * face, color, '#ffffff', 7);
  }

  c.restore();
}

/**
 * Pass 1: Tilted Ground Runes, Fissures, Shockwave Rings, and Sanctuary Circles.
 */
export function drawVfxGroundPass(
  c: CanvasRenderingContext2D,
  pool: VfxPool,
  w2s: ScreenProjectFn,
): void {
  for (const v of pool.vfxs) {
    if (v.type === 'hit_spark' || isBasicAttackVfx(v)) continue;
    const k = clamp(v.t / v.dur, 0, 1);
    const fade = k < 0.74 ? 1 : (1 - k) / 0.26;
    const pal = getThemeColors(v);
    const tierScale = getTierScale(v);
    const tx = v.targetX ?? v.x + v.dir * 52;
    const ty = v.targetY ?? v.y;
    const [cx, cy] = w2s(v.x, v.y);
    const [tsx, tsy] = w2s(tx, ty);
    const isPrime = v.twistKind === 'succession';
    const isAwk = v.useAap || v.twistKind === 'awakening';
    const sid = v.skillId || '';

    c.save();
    c.globalAlpha = fade;

    if (v.type === 'heal_aura' || v.type === 'lvl') {
      const r = (42 + Math.sin(k * Math.PI) * 16) * tierScale;
      drawTiltedRune(c, cx, cy + 3, r, v.seed + k * 2.2, pal.primary, pal.glowFill, {
        sides: 6,
        innerRing: true,
        crossTicks: true,
        doubleRim: true,
        lw: 2.4,
      });
      c.strokeStyle = pal.secondary;
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(cx - r * 0.48, cy + 3);
      c.lineTo(cx + r * 0.48, cy + 3);
      c.moveTo(cx, cy + 3 - r * TILT * 0.48);
      c.lineTo(cx, cy + 3 + r * TILT * 0.48);
      c.stroke();
    } else if (v.type === 'awk_transform') {
      const r = 62 * (0.35 + k * 0.85);
      drawTiltedRune(c, cx, cy + 2, r, v.seed - k * 3.1, v.color, 'rgba(139,92,246,0.2)', {
        sides: 6,
        innerRing: true,
        doubleRim: true,
        crossTicks: true,
        lw: 2.4,
      });
    } else if (v.type === 'grave_lava') {
      const r = 74 * (0.5 + k * 0.58);
      drawTiltedRune(c, tsx, tsy + 2, r, v.seed + k * 1.4, '#fbbf24', 'rgba(220,38,38,0.26)', {
        sides: 4,
        doubleRim: true,
        crossTicks: true,
        lw: 2.8,
      });
      for (let i = 0; i < 6; i++) {
        const a = v.seed + (i / 6) * Math.PI * 2;
        const len = r * (0.62 + 0.4 * Math.min(1, k * 2));
        drawJaggedBolt(
          c,
          tsx,
          tsy + 2,
          tsx + Math.cos(a) * len,
          tsy + 2 + Math.sin(a) * len * TILT,
          4,
          7,
          v.seed + i,
          '#f97316',
          '#fef08a',
          2.6,
        );
      }
    } else if (v.type === 'cataclysm') {
      const r = 76 * (0.45 + k * 0.68);
      drawTiltedRune(c, tsx, tsy + 2, r, v.seed + k * 2.8, '#f97316', 'rgba(249,115,22,0.22)', {
        sides: 6,
        crossTicks: true,
        lw: 2.6,
      });
      drawTiltedRune(c, tsx, tsy + 2, r * 0.68, -v.seed - k * 3.4, '#38bdf8', 'rgba(56,189,248,0.18)', {
        sides: 4,
        innerRing: true,
        lw: 2.2,
      });
    } else if (v.type === 'slam_earth') {
      const baseRx = sid === 'w_c4' || sid === 'wz_c4' || sid === 'w_k2' || v.isAoe ? 54 : 36;
      const r = baseRx * tierScale * (0.45 + k * 0.68);
      drawTiltedRune(c, tsx, tsy + 2, r, v.seed, pal.primary, pal.glowFill, {
        sides: sid === 'w_a2' || sid === 'w_c2' ? 4 : 5,
        doubleRim: isPrime || isAwk || v.isAoe,
        crossTicks: sid === 'w_c4' || sid === 'w_k2',
        lw: 2.4,
      });
      // Ground shatter cracks
      for (let i = 0; i < 5; i++) {
        const a = v.seed + i * 1.26;
        c.strokeStyle = INK;
        c.lineWidth = 3.2;
        c.beginPath();
        c.moveTo(tsx + Math.cos(a) * 6, tsy + 2 + Math.sin(a) * 4);
        c.lineTo(tsx + Math.cos(a) * r * 0.9, tsy + 2 + Math.sin(a) * r * TILT * 0.9);
        c.stroke();
        c.strokeStyle = pal.secondary;
        c.lineWidth = 1.6;
        c.stroke();
      }
      if (sid === 'w_a3') {
        // Warcry expanding shock rings
        const roarR = 26 + k * 54;
        drawTiltedEllipse(c, cx, cy + 2, roarR, roarR * TILT, null, pal.secondary, 2.2, true);
      }
    } else if (
      v.type === 'meteor' ||
      v.type === 'arrow_rain' ||
      v.type === 'greatbow_blast' ||
      v.type === 'spiral_gold' ||
      v.type === 'echo_clones' ||
      v.type === 'serpent_sura'
    ) {
      const r = (v.isAoe ? 52 : 38) * tierScale * (0.55 + Math.sin(k * Math.PI * 0.65) * 0.5);
      drawTiltedRune(c, tsx, tsy + 2, r, v.seed + k * 2.1, pal.primary, pal.glowFill, {
        sides: v.type === 'arrow_rain' || v.type === 'greatbow_blast' ? 3 : 6,
        innerRing: true,
        doubleRim: isPrime || isAwk || (v.step ?? 0) >= 2,
        crossTicks: v.type === 'greatbow_blast' || v.type === 'serpent_sura' || v.type === 'echo_clones',
        lw: 2.3,
      });
    } else if (v.type === 'shadow_stomp') {
      const r = 44 * tierScale * (0.5 + k * 0.55);
      drawTiltedRune(c, tsx, tsy + 2, r, v.seed - k * 2.5, '#a855f7', 'rgba(88,28,135,0.24)', {
        sides: 4,
        innerRing: true,
        doubleRim: isPrime || isAwk,
        lw: 2.2,
      });
    } else if (v.type === 'lightning') {
      const r = (sid === 'wz_k1' ? 42 : sid === 'wz_b3' ? 50 : 32) * tierScale;
      drawTiltedRune(c, tsx, tsy + 2, r * (0.5 + k * 0.55), v.seed + k * 2.4, pal.primary, pal.glowFill, {
        sides: sid === 'wz_k1' ? 6 : 4,
        innerRing: sid === 'wz_a3' || sid === 'wz_b3',
        doubleRim: isPrime || isAwk,
        lw: 2.1,
      });
    } else if (sid === 'wz_c2' || sid === 'wz_b4' || sid === 'wz_k3') {
      const r = 40 * tierScale * (0.4 + k * 0.8);
      drawTiltedRune(c, tsx, tsy + 2, r, v.seed + k * 1.5, pal.primary, pal.glowFill, {
        sides: 6,
        doubleRim: true,
        lw: 2.1,
      });
    } else {
      // Impact pulse ring for directional skill strikes (combo, finisher, Prime, Awakening)
      const pulseR = (18 + k * 24) * tierScale;
      drawTiltedEllipse(c, tsx, tsy + 2, pulseR, pulseR * TILT, pal.glowFill, pal.primary, 1.8, true);
      if (isPrime || isAwk || v.isAoe) {
        drawTiltedEllipse(c, cx, cy + 3, 24 * tierScale, 24 * tierScale * TILT, null, pal.secondary, 1.5, true);
      }
    }

    c.restore();
  }
}

/**
 * Pass 3 Helper: Collect Y-sorted actor-plane VFX (Echo Spirit clones, Shadow Doppelgangers, Great Sword plunge).
 */
export function collectVfxActorDrawables(
  c: CanvasRenderingContext2D,
  pool: VfxPool,
  w2s: ScreenProjectFn,
  out: Array<{ y: number; fn: () => void }>,
): void {
  for (const v of pool.vfxs) {
    const k = clamp(v.t / v.dur, 0, 1);
    const fade = k < 0.74 ? 1 : (1 - k) / 0.26;
    const tx = v.targetX ?? v.x + v.dir * 48;
    const ty = v.targetY ?? v.y;

    if (v.type === 'echo_clones') {
      const cloneOffsets: Array<[number, number, 1 | -1]> = [
        [-36, -9, 1],
        [36, 7, -1],
      ];
      cloneOffsets.forEach(([ox, oy, f], idx) => {
        const cyWorld = ty + oy;
        const cxWorld = tx + ox;
        out.push({
          y: cyWorld,
          fn: () => {
            const [sx, sy] = w2s(cxWorld, cyWorld);
            const lunge = Math.sin(Math.min(1, k * 2.2) * Math.PI) * 18 * f;
            c.save();
            c.globalAlpha = fade * 0.85;
            c.translate(sx + lunge, sy);
            if (f < 0) c.scale(-1, 1);
            drawStickmanCharacter(c, 0, 0, {
              isPlayer: true,
              classId: 'striker',
              isAwakened: true,
              isSuccession: false,
              phase: k * 8 + idx * 1.7,
              attackProgress: clamp(k * 1.8 - idx * 0.15, 0, 1),
              isSkillRelease: true,
              castTier: 'awakening',
              castColor: '#fbbf24',
              moveSpeed: 0,
              poseKind: 'earth_breaker',
              hitFlash: 0,
              isClone: true,
            });
            c.restore();
          },
        });
      });
    } else if (v.type === 'shadow_stomp' && (v.hasFlow || v.skillId === 'n_a3' || v.twistKind === 'succession')) {
      out.push({
        y: ty - 2,
        fn: () => {
          const [sx, sy] = w2s(tx - v.dir * 22, ty - 2);
          c.save();
          c.globalAlpha = fade * 0.78;
          c.translate(sx, sy);
          if (v.dir < 0) c.scale(-1, 1);
          drawStickmanCharacter(c, 0, 0, {
            isPlayer: true,
            classId: 'ninja',
            isAwakened: !!v.useAap,
            isSuccession: v.twistKind === 'succession',
            phase: k * 9,
            attackProgress: clamp(k * 2, 0, 1),
            isSkillRelease: true,
            castTier: v.castTier || 'combo',
            castColor: '#a855f7',
            moveSpeed: 0,
            poseKind: 'vanish_drop',
            hitFlash: 0,
            isClone: true,
          });
          c.restore();
        },
      });
    } else if (v.type === 'grave_lava') {
      // Giant outlined spectral Great Sword plunging down onto the target center
      out.push({
        y: ty + 1,
        fn: () => {
          const [sx, sy] = w2s(tx, ty);
          const drop = k < 0.25 ? (1 - k / 0.25) * 95 : 0;
          const by = sy - drop;
          c.save();
          c.globalAlpha = fade;
          // Dark ink silhouette
          c.fillStyle = INK;
          c.fillRect(sx - 8, by - 76, 16, 62);
          c.fillRect(sx - 15, by - 80, 30, 8);
          c.fillRect(sx - 4, by - 94, 8, 16);
          // Molten blade body
          c.fillStyle = '#f97316';
          c.fillRect(sx - 6, by - 74, 12, 58);
          c.fillStyle = '#fbbf24';
          c.fillRect(sx - 3, by - 72, 6, 54);
          c.fillStyle = '#fffbeb';
          c.fillRect(sx - 1, by - 70, 2, 50);
          // Crossguard & hilt
          c.fillStyle = '#fbbf24';
          c.fillRect(sx - 13, by - 78, 26, 5);
          c.fillStyle = '#78350f';
          c.fillRect(sx - 2, by - 92, 4, 14);
          c.restore();
        },
      });
    }
  }
}

/**
 * Pass 4 & 5: High-Contrast Aerial Projectiles, Lightning Forks, Slashes, Beams & Pixel Core Bursts.
 */
export function drawVfxAerialPass(
  c: CanvasRenderingContext2D,
  pool: VfxPool,
  w2s: ScreenProjectFn,
): void {
  for (const v of pool.vfxs) {
    if (v.type === 'hit_spark' || v.type === 'awk_transform') continue;
    const k = clamp(v.t / v.dur, 0, 1);
    const fade = k < 0.72 ? 1 : (1 - k) / 0.28;
    const pal = getThemeColors(v);
    const tierScale = getTierScale(v);
    const isBasic = isBasicAttackVfx(v);
    const sid = v.skillId || '';
    const tx = v.targetX ?? v.x + v.dir * 64;
    const ty = v.targetY ?? v.y;
    const [cx, cy] = w2s(v.x, v.y);
    const [tsx, tsy] = w2s(tx, ty);
    const aimAng = Math.atan2(tsy - (cy - 14), tsx - cx);
    const targets = v.targets && v.targets.length > 0 ? v.targets : [{ x: tx, y: ty }];

    c.save();
    c.globalAlpha = fade;

    // ------------------------------------------------------------------
    // COMPACT BASIC AUTO-ATTACKS (intentionally smaller than skills)
    // ------------------------------------------------------------------
    if (isBasic) {
      if (v.type === 'fireball') {
        const flight = clamp(k / 0.55, 0, 1);
        const px = cx + (tsx - cx) * flight;
        const py = cy - 16 + (tsy - 12 - (cy - 16)) * flight;
        if (k < 0.6) {
          drawPixelDot(c, px, py, 6, pal.primary, pal.core, true);
        } else {
          const exR = 14 * (0.4 + ((k - 0.55) / 0.45) * 0.7);
          drawTiltedEllipse(c, tsx, tsy - 10, exR, exR * 0.8, null, pal.secondary, 1.5, true);
        }
      } else {
        const baseA = v.dir > 0 ? -0.95 : Math.PI - 0.95;
        drawPixelSlashArc(
          c,
          cx + v.dir * 12,
          cy - 15,
          20 + k * 6,
          17 + k * 5,
          baseA,
          baseA + 1.85,
          v.color || '#e2e8f0',
          '#ffffff',
          4,
        );
      }
      c.restore();
      continue;
    }

    // ------------------------------------------------------------------
    // WARRIOR & NINJA SLASHES / CROSSES / BEHEADING / SURA
    // ------------------------------------------------------------------
    if (v.type === 'slash_red' || v.type === 'slash_purple' || v.type === 'slash') {
      if (sid === 'n_c1') {
        const count = v.hasFlow ? 5 : 4;
        for (let i = 0; i < count; i++) {
          const tgt = targets[i % targets.length];
          const [gx, gy] = w2s(tgt.x, tgt.y);
          const spread = (i - (count - 1) * 0.5) * 14;
          const fly = clamp(k * 1.75 - i * 0.08, 0, 1);
          const px = cx + (gx - cx) * fly;
          const py = cy - 16 + (gy - 12 + spread - (cy - 16)) * fly;
          drawOutlinedBeam(
            c,
            px - Math.cos(aimAng) * 24,
            py - Math.sin(aimAng) * 24,
            px,
            py,
            3,
            pal.primary,
            pal.core,
          );
          drawShuriken(c, px, py, 8, k * 20 + i * 1.3, pal.primary);
        }
      } else if (sid === 'w_a4' || sid === 'n_b3' || sid === 'n_k3') {
        const r = (sid === 'n_k3' ? 48 : 40) * tierScale * (0.88 + k * 0.25);
        const spin = v.seed + k * 10 * v.dir;
        drawPixelSlashArc(c, cx, cy - 12, r, r * TILT, spin, spin + 2.8, pal.primary, pal.core, 7);
        drawPixelSlashArc(
          c,
          cx,
          cy - 12,
          r * 0.82,
          r * 0.82 * TILT,
          spin + Math.PI,
          spin + Math.PI + 2.6,
          pal.secondary,
          '#ffffff',
          5,
        );
        if (sid === 'n_k3') {
          drawPixelSlashArc(c, cx, cy - 18, r * 0.65, r * 0.65 * TILT, -spin, -spin + 2.2, '#f43f5e', '#ffffff', 4);
        }
      } else if (sid === 'n_k1') {
        drawOutlinedBeam(c, cx, cy - 16, tsx, tsy - 14, 5 * (1 - k * 0.4), pal.primary, '#ffffff');
        drawPixelSlashArc(c, tsx, tsy - 14, 34 * tierScale, 25 * tierScale, -0.85, 1.55, pal.secondary, '#ffffff', 6);
      } else if (sid === 'w_c1') {
        const len = (42 + k * 26) * tierScale;
        drawOutlinedBeam(c, cx + v.dir * 8, cy - 14, cx + v.dir * (12 + len), cy - 14, 7, pal.primary, pal.core);
        drawTiltedEllipse(c, cx + v.dir * 16, cy - 14, 7, 15, null, pal.secondary, 2, true);
      } else {
        const baseA = v.dir > 0 ? -1.2 : Math.PI - 1.2;
        const arcW = 2.3;
        const rad = (v.isAoe ? 38 : 28) * tierScale + k * 14;
        const th = Math.round(6 * tierScale);
        drawPixelSlashArc(
          c,
          cx + v.dir * 12,
          cy - 15,
          rad,
          rad * 0.82,
          baseA + k * 0.45 * v.dir,
          baseA + arcW + k * 0.45 * v.dir,
          pal.primary,
          pal.core,
          th,
        );
        if (sid === 'n_a1' || sid === 'n_b1' || sid === 'w_k1' || v.hasFlow || (v.step ?? 0) >= 1) {
          drawPixelSlashArc(
            c,
            tsx,
            tsy - 14,
            rad * 0.82,
            rad * 0.62,
            baseA - 0.3,
            baseA + 1.85,
            pal.secondary,
            '#ffffff',
            Math.max(4, th - 2),
            0.35 * v.dir,
          );
        }
      }
    } else if (v.type === 'cross_red') {
      const size = (v.isAoe ? 36 : 26) * tierScale + k * 10;
      const drawX = (ox: number, oy: number, sc: number) => {
        drawPixelSlashArc(c, ox, oy - 14, sc, sc * 0.48, -2.4, -0.45, pal.primary, pal.core, 7, 0.72);
        drawPixelSlashArc(c, ox, oy - 14, sc, sc * 0.48, -2.4, -0.45, pal.secondary, '#ffffff', 7, -0.72);
      };
      drawX(tsx, tsy, size);
      if (sid === 'w_c3' || sid === 'w_b4' || sid === 'w_k3' || v.hasFlow) {
        drawX(tsx + v.dir * 16, tsy - 8, size * 0.82);
      }
      if (sid === 'w_b4' || sid === 'w_k3') {
        drawTiltedEllipse(c, tsx, tsy + 2, size * 1.05, size * 1.05 * TILT, null, pal.secondary, 2.2, true);
      }
    } else if (v.type === 'behead_crimson') {
      if (sid === 'n_b2') {
        drawOutlinedBeam(c, cx, cy - 16, tsx, tsy - 14, 5, pal.primary, '#ffffff');
        drawPixelDot(c, tsx, tsy - 14, 14 * (1 - k * 0.35), pal.primary, '#ffffff', true);
      } else {
        const rad = (v.isAoe ? 44 : 32) * tierScale + k * 16;
        const a0 = v.dir > 0 ? -1.45 : Math.PI - 1.45;
        drawPixelSlashArc(c, tsx, tsy - 12, rad, rad * 0.65, a0, a0 + 2.6, pal.primary, pal.core, 8);
        if (sid === 'n_b4' || sid === 'n_c4' || sid === 'n_k2' || v.hasFlow) {
          drawPixelSlashArc(
            c,
            tsx,
            tsy - 12,
            rad * 0.78,
            rad * 0.52,
            a0 + 0.45,
            a0 + 2.8,
            pal.secondary,
            '#ffffff',
            5,
            -0.32,
          );
        }
        if (sid === 'n_b4') {
          drawTiltedEllipse(c, tsx, tsy - 26, rad * 0.65, rad * 0.65, 'rgba(9,9,11,0.45)', '#c084fc', 2, true);
        }
      }
    } else if (v.type === 'serpent_sura') {
      const traceDragon = () => {
        c.beginPath();
        for (let i = 0; i <= 20; i++) {
          const u = i / 20;
          const px = cx + (tsx - cx) * u + Math.sin(u * Math.PI * 3 + k * 8) * 26;
          const py = cy - 14 + (tsy - cy) * u - Math.sin(u * Math.PI) * 30;
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
      };
      traceDragon();
      c.strokeStyle = INK;
      c.lineWidth = 9;
      c.stroke();
      c.strokeStyle = '#a855f7';
      c.lineWidth = 6;
      c.stroke();
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = '#faf5ff';
      c.lineWidth = 2;
      c.stroke();
      c.restore();

      for (let i = 0; i < 6; i++) {
        const tgt = targets[i % targets.length];
        const [gx, gy] = w2s(tgt.x, tgt.y);
        const phase = clamp(k * 2.2 - i * 0.14, 0, 1);
        if (phase > 0 && phase < 1) {
          const ang = v.seed + i * 1.05;
          drawPixelSlashArc(
            c,
            gx,
            gy - 14,
            28,
            14,
            -1.15,
            1.15,
            i % 2 === 0 ? '#f43f5e' : '#c084fc',
            '#ffffff',
            5,
            ang,
          );
        }
      }
    } else if (v.type === 'shadow_stomp') {
      if (sid === 'n_c3') {
        for (let i = 0; i < Math.min(5, targets.length); i++) {
          const [gx, gy] = w2s(targets[i].x, targets[i].y);
          c.strokeStyle = INK;
          c.lineWidth = 4;
          c.setLineDash([5, 3]);
          c.beginPath();
          c.moveTo(cx, cy - 16);
          c.lineTo(gx, gy - 10);
          c.stroke();
          c.strokeStyle = '#a855f7';
          c.lineWidth = 2.2;
          c.stroke();
          c.setLineDash([]);
          drawPixelDot(c, gx, gy - 10, 8, '#e879f9', '#ffffff', true);
        }
      } else {
        const pillarH = 54 * tierScale * (1 - k * 0.45);
        c.fillStyle = INK;
        c.fillRect(tsx - 9, tsy - pillarH - 2, 18, pillarH + 2);
        c.fillStyle = '#7e22ce';
        c.fillRect(tsx - 7, tsy - pillarH, 14, pillarH);
        c.fillStyle = '#e879f9';
        c.fillRect(tsx - 4, tsy - pillarH, 8, pillarH);
        c.fillStyle = '#faf5ff';
        c.fillRect(tsx - 2, tsy - pillarH, 4, pillarH);
      }
    }
    // ------------------------------------------------------------------
    // WARRIOR & WIZARD & STRIKER EARTH SLAMS / LAVA
    // ------------------------------------------------------------------
    else if (v.type === 'slam_earth') {
      if (sid === 'w_a2' || sid === 'w_c2') {
        drawPixelSlashArc(
          c,
          cx + v.dir * 20,
          cy - 14,
          24 * tierScale + k * 8,
          26 * tierScale + k * 6,
          v.dir > 0 ? -1.05 : Math.PI - 1.05,
          v.dir > 0 ? 1.05 : Math.PI + 1.05,
          '#fbbf24',
          '#fffbeb',
          7,
        );
        drawTiltedEllipse(c, tsx, tsy - 4, 20 + k * 18, (20 + k * 18) * TILT, null, '#fde047', 2.2, true);
      } else if (sid === 'wz_a2' || sid === 'wz_c4') {
        const rise = Math.sin(k * Math.PI) * (sid === 'wz_c4' ? 36 : 28);
        for (let i = 0; i < Math.min(5, targets.length); i++) {
          const [gx, gy] = w2s(targets[i].x, targets[i].y);
          c.fillStyle = INK;
          c.beginPath();
          c.moveTo(gx - 10, gy + 1);
          c.lineTo(gx, gy - rise - 12);
          c.lineTo(gx + 10, gy + 1);
          c.closePath();
          c.fill();
          c.fillStyle = '#57534e';
          c.beginPath();
          c.moveTo(gx - 8, gy);
          c.lineTo(gx, gy - rise - 9);
          c.lineTo(gx + 8, gy);
          c.closePath();
          c.fill();
          c.fillStyle = '#fbbf24';
          c.fillRect(gx - 2, gy - rise - 7, 4, Math.max(5, rise * 0.65));
        }
      } else {
        const r = (28 + k * 34) * tierScale;
        drawTiltedEllipse(c, tsx, tsy - k * 8, r, r * TILT, null, pal.secondary, 2.6, true);
        if (sid === 'w_k2' || sid === 's_k1' || sid === 'w_c4') {
          drawTiltedEllipse(c, tsx, tsy - k * 12, r * 0.65, r * 0.65 * TILT, null, '#ffffff', 1.8, false);
        }
      }
    } else if (v.type === 'grave_lava') {
      for (let i = 0; i < 6; i++) {
        const ox = Math.cos(v.seed + i * 1.05) * 28;
        const oy = Math.sin(v.seed + i * 1.05) * 15;
        const h = Math.sin(k * Math.PI) * 42;
        c.fillStyle = INK;
        c.fillRect(tsx + ox - 5, tsy + oy - h - 2, 10, h + 2);
        c.fillStyle = '#f97316';
        c.fillRect(tsx + ox - 3, tsy + oy - h, 6, h);
        c.fillStyle = '#fef08a';
        c.fillRect(tsx + ox - 1, tsy + oy - h, 2, h);
      }
    }
    // ------------------------------------------------------------------
    // WIZARD PROJECTILES, FREEZE, HYDRO, LIGHTNING, METEORS, BLIZZARD, HEAL, CATACLYSM
    // ------------------------------------------------------------------
    else if (v.type === 'fireball') {
      if (sid === 'wz_c2') {
        // Freeze: crystalline ice-cyan prism spikes encasing targets
        const rise = Math.sin(Math.min(1, k * 1.4) * Math.PI) * 28;
        for (let i = 0; i < Math.min(3, targets.length); i++) {
          const [gx, gy] = w2s(targets[i].x, targets[i].y);
          c.fillStyle = INK;
          c.beginPath();
          c.moveTo(gx - 12, gy);
          c.lineTo(gx - 4, gy - rise - 12);
          c.lineTo(gx + 5, gy - rise - 10);
          c.lineTo(gx + 12, gy);
          c.closePath();
          c.fill();
          c.fillStyle = pal.primary;
          c.beginPath();
          c.moveTo(gx - 10, gy - 1);
          c.lineTo(gx - 3, gy - rise - 9);
          c.lineTo(gx + 4, gy - rise - 8);
          c.lineTo(gx + 10, gy - 1);
          c.closePath();
          c.fill();
          c.fillStyle = '#ecfeff';
          c.fillRect(gx - 2, gy - rise - 6, 4, Math.max(4, rise * 0.65));
        }
      } else {
        const flight = clamp(k / 0.55, 0, 1);
        const px = cx + (tsx - cx) * flight;
        const py = cy - 16 + (tsy - 12 - (cy - 16)) * flight;
        if (k < 0.6) {
          const wakeW = sid === 'wz_k3' ? 10 : 6;
          drawOutlinedBeam(
            c,
            cx + (px - cx) * 0.35,
            cy - 16 + (py - (cy - 16)) * 0.35,
            px,
            py,
            wakeW,
            pal.primary,
            pal.secondary,
          );
          const orbR = sid === 'wz_k3' ? 14 : 9;
          c.fillStyle = INK;
          c.beginPath();
          c.arc(px, py, orbR + 2, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = pal.primary;
          c.beginPath();
          c.arc(px, py, orbR, 0, Math.PI * 2);
          c.fill();
          drawPixelDot(c, px, py, orbR, pal.secondary, pal.core, false);
        } else {
          const exK = (k - 0.55) / 0.45;
          const exR = (sid === 'wz_k3' ? 48 : 32) * (0.4 + exK * 0.85);
          drawTiltedEllipse(c, tsx, tsy - 10, exR, exR * 0.82, pal.glowFill, pal.secondary, 2.6, true);
        }
      }
    } else if (v.type === 'lightning') {
      if (sid === 'wz_k1') {
        const colR = 30 * (1 - k * 0.4);
        for (let i = 0; i < Math.min(4, targets.length); i++) {
          const [gx, gy] = w2s(targets[i].x, targets[i].y);
          drawTiltedEllipse(c, gx, gy - 12, colR, colR * 0.72, pal.glowFill, pal.secondary, 2.4, true);
          c.fillStyle = INK;
          c.fillRect(gx - 4, gy - 38 * (1 - k * 0.35) - 1, 8, 28);
          c.fillStyle = pal.core;
          c.fillRect(gx - 2, gy - 38 * (1 - k * 0.35), 4, 26);
        }
      } else {
        const boltW = sid === 'wz_b3' ? 5.5 : 3.8 * tierScale;
        drawJaggedBolt(c, tsx + Math.sin(v.seed) * 16, tsy - 148, tsx, tsy - 6, 8, 13, v.seed, pal.primary, '#ffffff', boltW);
        if (sid === 'wz_b3' || sid === 'wz_a3') {
          drawJaggedBolt(c, tsx - 20, tsy - 135, tsx - 10, tsy - 4, 6, 9, v.seed + 3.1, pal.secondary, '#ffffff', 2.4);
        }
        if ((sid === 'wz_b2' || sid === 'wz_a3' || sid === 'wz_b3' || v.isAoe) && targets.length > 1) {
          let prevX = tsx;
          let prevY = tsy - 12;
          for (let i = 1; i < Math.min(5, targets.length); i++) {
            const [nx, ny] = w2s(targets[i].x, targets[i].y);
            drawJaggedBolt(c, prevX, prevY, nx, ny - 12, 4, 8, v.seed + i, pal.primary, '#ffffff', 2.8);
            prevX = nx;
            prevY = ny - 12;
          }
        }
      }
    } else if (v.type === 'meteor') {
      if (sid === 'wz_b4') {
        for (let i = 0; i < 9; i++) {
          const tgt = targets[i % targets.length];
          const [gx, gy] = w2s(tgt.x, tgt.y);
          const ox = Math.sin(v.seed + i * 2.1) * 32;
          const oy = Math.cos(v.seed + i * 1.7) * 16;
          const drop = clamp(k * 1.9 - i * 0.07, 0, 1);
          const sx0 = gx + ox + 32 * (1 - drop);
          const sy0 = gy + oy - 105 * (1 - drop);
          drawFeatherArrow(c, sx0, sy0, 1.9, 16, 22, '#38bdf8', '#f0f9ff');
        }
      } else {
        const count = sid === 'wz_k2' ? 2 : 5;
        for (let i = 0; i < count; i++) {
          const tgt = targets[i % targets.length];
          const [gx, gy] = w2s(tgt.x, tgt.y);
          const ox = i === 0 ? 0 : Math.cos(v.seed + i * 2.1) * 28;
          const oy = i === 0 ? 0 : Math.sin(v.seed + i * 2.1) * 14;
          const fall = clamp(k * 1.8 - i * 0.11, 0, 1);
          const mx = gx + ox - 48 * (1 - fall);
          const my = gy + oy - 120 * (1 - fall);
          if (fall < 0.96) {
            drawOutlinedBeam(c, mx - 16, my - 38, mx, my, sid === 'wz_k2' ? 9 : 6, '#f97316', '#fde047');
            drawPixelDot(c, mx, my, sid === 'wz_k2' ? 16 : 11, '#f97316', '#fffbeb', true);
          } else {
            const shockR = (sid === 'wz_k2' ? 46 : 28) * (1 - (1 - k) * 0.4);
            drawTiltedEllipse(c, gx + ox, gy + oy, shockR, shockR * TILT, pal.glowFill, '#fbbf24', 2.4, true);
          }
        }
      }
    } else if (v.type === 'heal_aura') {
      for (let i = 0; i < 5; i++) {
        const ox = (i - 2) * 11;
        const h = 34 + k * 28;
        c.fillStyle = INK;
        c.fillRect(cx + ox - 2, cy - 8 - h - 1, 4, 20);
        c.fillStyle = i % 2 === 0 ? '#10b981' : '#fde68a';
        c.fillRect(cx + ox - 1, cy - 8 - h, 2, 18);
      }
    } else if (v.type === 'cataclysm') {
      const spin = k * 8.5;
      const r = 54 * (1 - k * 0.32);
      drawPixelSlashArc(c, tsx, tsy - 14, r, r * 0.72, spin, spin + 2.5, '#f97316', '#fffbeb', 7);
      drawPixelSlashArc(c, tsx, tsy - 14, r, r * 0.72, spin + Math.PI, spin + Math.PI + 2.5, '#38bdf8', '#f0f9ff', 7);
      if (k > 0.42) {
        const blastR = ((k - 0.42) / 0.58) * 70;
        drawTiltedEllipse(c, tsx, tsy - 12, blastR, blastR * TILT, 'rgba(255,251,235,0.14)', '#fffbeb', 2.8, true);
      }
    }
    // ------------------------------------------------------------------
    // STRIKER GAUNTLET, WOLF DASH, SPIRAL, ECHO CLONES
    // ------------------------------------------------------------------
    else if (v.type === 'punch_gold') {
      if (sid === 's_b3') {
        for (let i = 0; i < 7; i++) {
          const ox = v.dir * (14 + ((i * 11) % 30));
          const oy = -22 + ((i * 9) % 22) - 4;
          const p = clamp(k * 2.5 - i * 0.13, 0, 1);
          if (p > 0 && p < 1) {
            drawPixelDot(c, cx + ox, cy + oy, 12 * (1 - p * 0.35), '#f59e0b', '#fffbeb', true);
          }
        }
      } else {
        const coneLen = (32 + k * 18) * tierScale;
        drawOutlinedBeam(c, cx + v.dir * 10, cy - 16, cx + v.dir * (10 + coneLen), cy - 24, 3.5, pal.primary, pal.core);
        drawOutlinedBeam(c, cx + v.dir * 10, cy - 12, cx + v.dir * (10 + coneLen), cy - 4, 3.5, pal.primary, pal.core);
        drawPixelDot(c, tsx, tsy - 14, 14 * tierScale * (1 - k * 0.35), pal.primary, '#ffffff', true);
      }
    } else if (v.type === 'wolf_dash') {
      const slant = v.dir * 0.35;
      for (let i = -1; i <= 1; i++) {
        drawPixelSlashArc(
          c,
          tsx,
          tsy - 14 + i * 7,
          30 * tierScale,
          14 * tierScale,
          -1.05,
          1.05,
          i === 0 ? '#fde047' : '#f59e0b',
          '#fffbeb',
          5,
          slant,
        );
      }
      drawOutlinedBeam(c, cx, cy - 16, tsx, tsy - 16, 4, '#f59e0b', '#fffbeb');
    } else if (v.type === 'spiral_gold') {
      if (sid === 's_k2') {
        for (let i = 0; i < 5; i++) {
          const u = i / 4;
          const rx = cx + (tsx - cx) * u;
          const ry = cy - 14 + (tsy - cy) * u;
          const r = 11 + i * 4;
          drawTiltedEllipse(c, rx, ry, r * 0.45, r, null, i % 2 === 0 ? '#fbbf24' : '#fffbeb', 2.5, true);
        }
      } else {
        const r = (38 + k * 16) * tierScale;
        const spin = k * 11.5;
        drawPixelSlashArc(c, tsx, tsy - 14, r, r * TILT, spin, spin + 2.8, '#f59e0b', '#fffbeb', 7);
        drawPixelSlashArc(c, tsx, tsy - 26, r * 0.74, r * 0.44, -spin, -spin + 2.5, '#fde047', '#ffffff', 5);
      }
    } else if (v.type === 'echo_clones') {
      const ringR = 20 + k * 52;
      drawTiltedEllipse(c, tsx, tsy - 14, ringR, ringR * TILT, 'rgba(251,191,36,0.16)', '#fde047', 3, true);
      drawPixelDot(c, tsx, tsy - 14, 18 * (1 - k * 0.35), '#f59e0b', '#ffffff', true);
    }
    // ------------------------------------------------------------------
    // ARCHER & WIZARD BEAMS, FANS, ARROW RAIN, GREATBOW BLAST
    // ------------------------------------------------------------------
    else if (v.type === 'arrow_beam') {
      const beamW = (sid === 'a_a4' || sid === 'a_c4' || sid === 'a_k1' ? 8 : 5) * tierScale;
      const dist = Math.hypot(tsx - cx, tsy - 14 - (cy - 16));
      const extend = Math.max(dist + (v.isAoe ? 48 : 16), 76);
      const ex = cx + Math.cos(aimAng) * extend;
      const ey = cy - 16 + Math.sin(aimAng) * extend;

      drawTiltedEllipse(c, cx + Math.cos(aimAng) * 14, cy - 16 + Math.sin(aimAng) * 14, 7, 14, null, pal.secondary, 2, true);
      drawOutlinedBeam(
        c,
        cx + Math.cos(aimAng) * 12,
        cy - 16 + Math.sin(aimAng) * 12,
        ex,
        ey,
        beamW * (1 - k * 0.42),
        pal.primary,
        '#ffffff',
      );

      drawPixelDot(c, tsx, tsy - 14, beamW + 5, pal.secondary, '#ffffff', true);
      if (sid === 'a_c1' || sid === 'a_c4' || sid === 'a_k1') {
        const ringR = 18 + k * 28;
        drawTiltedEllipse(c, tsx, tsy + 2, ringR, ringR * TILT, null, pal.secondary, 2.2, true);
      }
    } else if (v.type === 'arrow_fan') {
      const count = sid === 'a_k2' ? 7 : sid === 'a_b3' || sid === 'a_c3' ? 5 : sid === 'a_b2' ? 3 : 2;
      const arcSpread = count >= 7 ? 0.98 : count >= 5 ? 0.74 : 0.4;
      const flight = clamp(k * 1.85, 0, 1);
      for (let i = 0; i < count; i++) {
        const u = i / (count - 1) - 0.5;
        const a = aimAng + u * arcSpread;
        const dist = 24 + flight * 150;
        const ax = cx + Math.cos(a) * dist;
        const ay = cy - 16 + Math.sin(a) * dist;
        drawFeatherArrow(c, ax, ay, a, 15, 28, pal.primary, pal.core);
      }
    } else if (v.type === 'arrow_rain') {
      const shafts = sid === 'a_k3' || sid === 'a_b4' ? 10 : 7;
      for (let i = 0; i < shafts; i++) {
        const tgt = targets[i % targets.length];
        const [gx, gy] = w2s(tgt.x, tgt.y);
        const ox = Math.sin(v.seed + i * 2.4) * 32;
        const oy = Math.cos(v.seed + i * 1.9) * 16;
        const drop = clamp(k * 1.95 - i * 0.06, 0, 1);
        const px = gx + ox - 20 * (1 - drop);
        const py = gy + oy - 108 * (1 - drop);
        drawFeatherArrow(c, px, py, 1.38, 17, 26, pal.primary, pal.core);
      }
    } else if (v.type === 'greatbow_blast') {
      drawTiltedEllipse(c, cx + Math.cos(aimAng) * 16, cy - 16 + Math.sin(aimAng) * 16, 11, 21, null, '#fde047', 2.5, true);
      drawOutlinedBeam(
        c,
        cx + Math.cos(aimAng) * 16,
        cy - 16 + Math.sin(aimAng) * 16,
        tsx + Math.cos(aimAng) * 38,
        tsy - 14 + Math.sin(aimAng) * 38,
        11 * (1 - k * 0.35),
        '#10b981',
        '#fffbeb',
      );
      const blastR = 22 + k * 56;
      drawTiltedEllipse(c, tsx, tsy - 12, blastR, blastR * TILT, 'rgba(251,191,36,0.16)', '#fbbf24', 2.8, true);
    } else if (v.type === 'lvl') {
      const h = 74 * Math.sin(k * Math.PI);
      c.fillStyle = 'rgba(251,191,36,0.24)';
      c.fillRect(cx - 14, cy - h, 28, h);
      c.fillStyle = INK;
      c.fillRect(cx - 4, cy - h - 8, 8, h);
      c.fillStyle = '#fef08a';
      c.fillRect(cx - 2, cy - h - 8, 4, h);
    }

    // Flow bonus spark diamond on impact
    if (v.hasFlow && k > 0.16 && k < 0.72) {
      drawPixelDot(c, tsx + v.dir * 10, tsy - 24, 7, pal.secondary, '#ffffff', true);
    }

    c.restore();
  }

  // Pass 5: Snapped Outlined Pixel Core Particles
  for (const pt of pool.particles) {
    const k = clamp(pt.t / pt.dur, 0, 1);
    const fade = 1 - k * k;
    const [sx, sy] = w2s(pt.x, pt.y);
    c.save();
    c.globalAlpha = pt.kind === 'smoke' ? fade * 0.62 : fade;
    const drawSize = pt.kind === 'smoke' ? pt.size + k * 4 : Math.max(2, pt.size * (1 - k * 0.4));
    drawPixelDot(c, sx, sy - pt.z, drawSize, pt.color, pt.coreColor, pt.kind !== 'smoke');
    c.restore();
  }
}
