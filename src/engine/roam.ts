import { EmberEvents } from '../core/events';
import {
  AUTOBOSS_KEY,
  SPOT_BOSS_KILLS,
  clamp,
  formatNum,
  hash2,
  hashStr,
} from '../core/utils';
import { CLASSES_CONFIG } from '../data/classes';
import { GEAR_CATALOG } from '../data/gear';
import { saveGame } from '../state/persistence';
import {
  calculatePlayerStats,
  createGearInstance,
  curSpotCfg,
  curTerr,
  gameState,
  runtime,
  spotBossReady,
  territoryBossUnlocked,
} from '../state/store';
import type {
  CastTier,
  ClassId,
  EnemyProjKind,
  EnemyRole,
  HeroPoseKind,
  RoamBossState,
  RoamDmg,
  RoamEnemy,
  RoamGroup,
  RoamPickup,
  RoamPlayer,
  RoamProj,
  RoamSkillCallout,
  RoamVfx,
  SpotEnemyDef,
  VfxCastContext,
  VfxCastTarget,
  VfxParticle,
} from '../types/game';
import {
  grantPlayerExp,
  grantSkillExp,
  handleEnemyDefeated,
  registerCombatWorldBridge,
  registerKills,
} from './combat';
import {
  EmberTH,
  PX,
  drawStickmanCharacter,
  resolveHeroAtkDur,
  resolveHeroPose,
} from './pixelArt';
import {
  PROP_CELL,
  drawBiomeWeather,
  drawHorizonHaze,
  drawOrganicTerrain,
  drawRoamBackdrop,
  drawWorldPropItem,
  getHorizonY,
  getPropCellItems,
  resetBiomeProps,
  resetBiomeWeather,
  resetTerrainChunks,
  stepBiomeWeather,
} from './biomeArt';
import {
  collectVfxActorDrawables,
  drawHeroSkillSmear,
  drawVfxAerialPass,
  drawVfxGroundPass,
  spawnRichVfx,
  stepVfxPool,
} from './vfx';

const TILT = 0.62;
const LANE_Y_MIN = -175;
const LANE_Y_MAX = 185;
const CELL = 520;
const RANGE_LOAD = 2;
const RANGE_UNLOAD = 3;
const SPEED = 150;
const MELEE = 78;
const RANGED: Partial<Record<ClassId, number>> = { wizard: 190, archer: 190 };
const AWARE = 200;
const LEASH = 260;
const MAG = 170;
const VAC = 3.5;
const CAP = 150;

interface RoamState {
  cvs: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  w: number;
  h: number;
  renderScale: number;
  camX: number;
  camY: number;
  time: number;
  spotId: string | null;
  seed: number;
  pal: string[] | null;
  cells: Map<string, RoamGroup>;
  pickups: RoamPickup[];
  vfxs: RoamVfx[];
  particles: VfxParticle[];
  dmgs: RoamDmg[];
  callouts: RoamSkillCallout[];
  skillTrail: {
    remaining: number;
    timer: number;
    interval: number;
    color: string;
    poseKind: HeroPoseKind;
    tier: CastTier;
  } | null;
  projectiles: RoamProj[];
  nextId: number;
  deadT: number;
  invT: number;
  dustT: number;
  dbg: boolean;
  shakeT: number;
  shakeMag: number;
  boss: RoamBossState | null;
  bossDeaths: number;
  autoBoss: boolean;
  autoBossCool: number;
  p: RoamPlayer;
  bag: {
    silver: number;
    trash: number;
    trashVal: number;
    bsW: number;
    bsA: number;
    mem: number;
    gear: number;
    t: number;
  };
}

let autoBossPref = true;
try {
  autoBossPref = localStorage.getItem(AUTOBOSS_KEY) !== '0';
} catch {
  autoBossPref = true;
}

const R: RoamState = {
  cvs: null,
  ctx: null,
  w: 800,
  h: 450,
  renderScale: 1,
  camX: 0,
  camY: 0,
  time: 0,
  spotId: null,
  seed: 0,
  pal: null,
  cells: new Map(),
  pickups: [],
  vfxs: [],
  particles: [],
  dmgs: [],
  callouts: [],
  skillTrail: null,
  projectiles: [],
  nextId: 1,
  deadT: 0,
  invT: 0,
  dustT: 0,
  dbg: false,
  shakeT: 0,
  shakeMag: 0,
  boss: null,
  bossDeaths: 0,
  autoBoss: autoBossPref,
  autoBossCool: 0,
  p: {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    moveSpeed: 0,
    face: 1,
    state: 'wander',
    targetId: null,
    pickTarget: null,
    wp: null,
    wait: 0,
    phase: 0,
    atkCd: 0,
    atkT: 0,
    atkDur: 0.28,
    poseKind: 'idle',
    isSkillRelease: false,
    castReleaseT: 0,
    castReleaseDur: 0.18,
    castReleaseColor: '#fbbf24',
    castReleaseTier: 'opener',
    dodgeT: 0,
    recoilT: 0,
    hitFlash: 0,
    afterimages: [],
    stepPrev: 0,
  },
  bag: {
    silver: 0,
    trash: 0,
    trashVal: 0,
    bsW: 0,
    bsA: 0,
    mem: 0,
    gear: 0,
    t: 0,
  },
};

function clsRange(): number {
  return RANGED[gameState.classId] || MELEE;
}

function w2s(wx: number, wy: number): [number, number] {
  return [
    Math.round(R.w * 0.5 + (wx - R.camX)),
    Math.round(R.h * 0.56 + (wy - R.camY) * TILT),
  ];
}

function getCameraYBounds(): [number, number] {
  const horizonY = getHorizonY(R.h);
  const topCamMax = LANE_Y_MIN - (horizonY + 30 - R.h * 0.56) / TILT;
  const botCamMin = LANE_Y_MAX - (R.h - 22 - R.h * 0.56) / TILT;
  if (botCamMin > topCamMax) {
    const mid = (botCamMin + topCamMax) * 0.5;
    return [mid, mid];
  }
  return [botCamMin, topCamMax];
}

function clampCamY(val: number): number {
  const [minCamY, maxCamY] = getCameraYBounds();
  return clamp(val, minCamY, maxCamY);
}

function getPlayableYBounds(): [number, number] {
  const horizonY = getHorizonY(R.h);
  const minY = Math.max(LANE_Y_MIN, R.camY + (horizonY + 30 - R.h * 0.56) / TILT);
  const maxY = Math.min(LANE_Y_MAX, R.camY + (R.h - 22 - R.h * 0.56) / TILT);
  if (minY > maxY) {
    const mid = (minY + maxY) * 0.5;
    return [mid, mid];
  }
  return [minY, maxY];
}

function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function hexMix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r},${g},${bl})`;
}

function roCircle(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string | null,
  stroke?: string | null,
  lw = 2,
): void {
  c.save();
  c.translate(x, y);
  c.scale(1, ry / Math.max(1, rx));
  c.beginPath();
  c.arc(0, 0, Math.max(1, rx), 0, Math.PI * 2);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = lw;
    c.stroke();
  }
  c.restore();
}

function addFloat(wx: number, wy: number, text: string, color: string, size = 13): void {
  R.dmgs.push({
    x: wx + (Math.random() - 0.5) * 20,
    y: wy - 36,
    vy: -44,
    text,
    color,
    size,
    t: 0,
    dur: 0.9,
  });
}

function addCallout(
  wx: number,
  wy: number,
  text: string,
  color: string,
  borderColor: string,
  tier: CastTier,
): void {
  // Keep callout stack uncluttered above the hero
  if (R.callouts.length >= 2) {
    R.callouts.shift();
  }
  for (const prev of R.callouts) {
    prev.y -= 18;
  }
  const dur = tier === 'awakening' ? 1.15 : tier === 'finisher' ? 1.0 : 0.85;
  R.callouts.push({
    x: wx,
    y: wy - 56,
    text,
    color,
    borderColor,
    tier,
    t: 0,
    dur,
  });
}

function addVfx(type: string, x: number, y: number, color: string, dir = 1, dur = 0.48): void {
  const cls = CLASSES_CONFIG[gameState.classId];
  spawnRichVfx(
    R,
    type,
    color,
    {
      playerX: R.p.x,
      playerY: R.p.y,
      playerFace: R.p.face,
      classId: gameState.classId,
      accentHex: cls.accentHex,
    },
    x,
    y,
    dir || R.p.face || 1,
    dur,
  );
}

function triggerSkillVfx(typeOrCtx: string | VfxCastContext, color?: string): void {
  const cls = CLASSES_CONFIG[gameState.classId];
  if (typeof typeOrCtx !== 'string') {
    const pose = resolveHeroPose(gameState.classId, typeOrCtx.skillId, typeOrCtx.type);
    const tier: CastTier =
      typeOrCtx.castTier ||
      (typeOrCtx.twistKind === 'awakening' || typeOrCtx.useAap
        ? 'awakening'
        : (typeOrCtx.step ?? 0) >= 3
          ? 'finisher'
          : (typeOrCtx.step ?? 0) === 2 || typeOrCtx.isAoe
            ? 'combo'
            : 'opener');
    const dur = resolveHeroAtkDur(pose, typeOrCtx.twistKind, tier, false);
    R.p.poseKind = pose;
    R.p.atkDur = dur;
    R.p.atkT = dur;
    R.p.isSkillRelease = true;
    R.p.castReleaseDur = 0.22;
    R.p.castReleaseT = 0.22;
    R.p.castReleaseColor = typeOrCtx.color;
    R.p.castReleaseTier = tier;

    const trailCount =
      tier === 'awakening' ? 4 : tier === 'finisher' ? 3 : tier === 'combo' ? 2 : 1;
    R.p.afterimages.push({
      x: R.p.x - R.p.face * 8,
      y: R.p.y,
      face: R.p.face,
      a: 0.78,
      phase: R.p.phase,
      color: typeOrCtx.color || cls.accentHex,
      poseKind: pose,
      atkProgress: 0.12,
      isSkillRelease: true,
    });
    R.skillTrail =
      trailCount > 1
        ? {
            remaining: trailCount - 1,
            timer: 0.042,
            interval: 0.042,
            color: typeOrCtx.color || cls.accentHex,
            poseKind: pose,
            tier,
          }
        : null;
  } else {
    R.p.isSkillRelease = false;
    R.skillTrail = null;
  }
  spawnRichVfx(R, typeOrCtx, color, {
    playerX: R.p.x,
    playerY: R.p.y,
    playerFace: R.p.face,
    classId: gameState.classId,
    accentHex: cls.accentHex,
  });
}

function findMobById(id: string | null): RoamEnemy | null {
  if (!id) return null;
  if (R.boss && R.boss.mob && R.boss.mob.id === id) return R.boss.mob;
  for (const g of R.cells.values()) {
    for (const m of g.mobs) {
      if (m.id === id) return m;
    }
  }
  return null;
}

const cachedLiveMobs: RoamEnemy[] = [];
let liveMobsDirty = true;

function markLiveMobsDirty(): void {
  liveMobsDirty = true;
}

function liveMobs(): RoamEnemy[] {
  if (!liveMobsDirty) return cachedLiveMobs;
  cachedLiveMobs.length = 0;
  if (R.boss && R.boss.mob && R.boss.mob.state !== 'dead' && R.boss.introT <= 0) {
    cachedLiveMobs.push(R.boss.mob);
  }
  for (const g of R.cells.values()) {
    for (const m of g.mobs) {
      if (m.state !== 'dead') cachedLiveMobs.push(m);
    }
  }
  liveMobsDirty = false;
  return cachedLiveMobs;
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildPalette(spotId: string): string[] {
  const theme = EmberTH[spotId] || EmberTH[curTerr().id] || EmberTH.balenos;
  const g0 = theme.gA;
  const g1 = theme.gB || g0;
  return [
    hexMix(g0, '#000000', 0.24),
    hexMix(g0, '#000000', 0.1),
    g0,
    hexMix(g0, g1, 0.5),
    g1,
    hexMix(g1, '#fff3c8', 0.14),
  ];
}

function syncTerrain(): void {
  const sp = curSpotCfg();
  if (R.spotId === sp.id) return;
  R.spotId = sp.id;
  R.seed = hashStr(sp.id);
  R.pal = buildPalette(sp.id);
}

const ROLE_TUNING: Record<
  EnemyRole,
  {
    hp: number;
    ap: number;
    dp: number;
    scale: number;
    speed: number;
    range: number;
    atkInt: number;
    tele: number;
  }
> = {
  skirmisher: { hp: 0.96, ap: 1.0, dp: 0.95, scale: 0.96, speed: 92, range: 54, atkInt: 1.48, tele: 0.28 },
  bruiser: { hp: 1.38, ap: 1.16, dp: 1.25, scale: 1.1, speed: 74, range: 58, atkInt: 1.95, tele: 0.38 },
  charger: { hp: 0.92, ap: 1.12, dp: 0.9, scale: 1.0, speed: 124, range: 50, atkInt: 1.38, tele: 0.24 },
  archer: { hp: 0.82, ap: 0.96, dp: 0.84, scale: 0.94, speed: 88, range: 170, atkInt: 1.68, tele: 0.32 },
  caster: { hp: 0.86, ap: 1.1, dp: 0.84, scale: 0.98, speed: 82, range: 155, atkInt: 1.92, tele: 0.42 },
};

function spawnGroup(cx: number, cy: number): RoamGroup {
  const sp = curSpotCfg();
  const cellHash = (hash2(cx, cy, R.seed) * 4294967296) >>> 0;
  const rr = mulberry32(cellHash);
  const gid = Math.floor(hash2(cx, cy, 9) * 1e9);
  const gx = (cx + 0.22 + rr() * 0.56) * CELL;
  const laneSpan = Math.max(40, LANE_Y_MAX - LANE_Y_MIN - 96);
  const gy = clamp(LANE_Y_MIN + 48 + rr() * laneSpan, LANE_Y_MIN + 24, LANE_Y_MAX - 24);
  const count = 5;
  const eliteIdx = rr() < 0.28 ? (rr() * count) | 0 : -1;
  const defs: SpotEnemyDef[] = sp.mobDefs?.length
    ? sp.mobDefs
    : sp.mobNames.map((name) => ({ name, role: 'skirmisher' as const, arch: 'rebel' }));

  // Fisher-Yates shuffle a copy of the spot's BDO enemy pool so each pack mixes all types cleanly
  const pool = [...defs];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = (rr() * (i + 1)) | 0;
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  const mobs: RoamEnemy[] = [];

  for (let i = 0; i < count; i++) {
    const def = pool[i % pool.length];
    const role: EnemyRole = def.role || 'skirmisher';
    const tune = ROLE_TUNING[role];
    const isElite = i === eliteIdx;
    const isRanged = role === 'archer' || role === 'caster';

    const a = (i / count) * Math.PI * 2 + (rr() - 0.5) * 0.45;
    const d = (isRanged ? 84 : 52) + rr() * 42;
    const scale = Number(((tune.scale + (rr() - 0.5) * 0.06) * (isElite ? 1.2 : 1)).toFixed(2));
    const hp = Math.round(sp.hp * tune.hp * (isElite ? 1.75 : 0.9 + rr() * 0.2));
    const nm = (isElite ? 'Elite ' : '') + def.name;
    const spdMult = 0.88 + rr() * 0.24;
    const mx = gx + Math.cos(a) * d;
    const my = clamp(gy + Math.sin(a) * d * 0.72, LANE_Y_MIN + 18, LANE_Y_MAX - 18);
    const atkInt = tune.atkInt * spdMult;

    mobs.push({
      id: 'm' + R.nextId++,
      gid,
      name: nm,
      isBoss: false,
      isElite,
      maxHp: hp,
      hp,
      ap: Math.round(sp.ap * tune.ap * (isElite ? 1.25 : 1)),
      dp: Math.round(sp.dp * tune.dp),
      eva: sp.eva,
      acc: sp.acc,
      scale,
      color: def.color || curTerr().theme,
      accentColor: def.accent || '#fbbf24',
      role,
      arch: def.arch,
      moveSpeed: Math.round(tune.speed * (isElite ? 1.08 : 1)),
      engageRange: tune.range,
      projKind: isRanged ? def.projKind || (role === 'caster' ? 'orb' : 'arrow') : undefined,
      x: mx,
      y: my,
      homeX: mx,
      homeY: my,
      vx: 0,
      vy: 0,
      face: rr() < 0.5 ? -1 : 1,
      state: 'idle',
      deadT: 0,
      phase: rr() * 6.28,
      animPhase: rr() * 6.28,
      atkT: 0,
      attackTimer: 0,
      attackInterval: atkInt,
      atkCd: 0.35 + rr() * 0.75,
      atkInt,
      windup: 0,
      tele: 0,
      hitFlash: 0,
      variant: i % 3,
      bsv: isRanged ? 0 : undefined,
      dpShred: 0,
      dpShredTimer: 0,
    });
  }

  return { id: gid, x: gx, y: gy, r: 120, mobs, respawn: 0 };
}

function updateCells(): void {
  const pcx = Math.floor(R.p.x / CELL);
  let changed = false;
  for (let dx = -RANGE_LOAD; dx <= RANGE_LOAD; dx++) {
    const key = `${pcx + dx},0`;
    if (!R.cells.has(key)) {
      R.cells.set(key, spawnGroup(pcx + dx, 0));
      changed = true;
    }
  }
  for (const [key] of R.cells) {
    const [cx, cy] = key.split(',').map(Number);
    if (cy !== 0 || Math.abs(cx - pcx) > RANGE_UNLOAD) {
      R.cells.delete(key);
      changed = true;
    }
  }
  if (changed) markLiveMobsDirty();
}

function dropItem(wx: number, wy: number, kind: RoamPickup['kind'], amount: number, tplId?: string): void {
  if (R.pickups.length >= CAP) {
    const oldest = R.pickups.shift();
    if (oldest) collectItem(oldest);
  }
  const [minY, maxY] = getPlayableYBounds();
  const a = Math.random() * 6.28;
  const sp = 55 + Math.random() * 70;
  R.pickups.push({
    id: R.nextId++,
    x: wx,
    y: clamp(wy, minY, maxY),
    vx: Math.cos(a) * sp,
    vy: Math.sin(a) * sp,
    z: 8,
    vz: 110 + Math.random() * 40,
    age: 0,
    kind,
    amount,
    tplId,
    magnet: 0,
    bob: Math.random() * 6.28,
    done: false,
  });
}

function dropFrom(m: RoamEnemy): void {
  const sp = curSpotCfg();
  const em = m.isElite ?? m.scale > 1.18 ? 1.8 : 1;
  const sil = Math.round(sp.silver * em * (0.9 + Math.random() * 0.25));
  dropItem(m.x, m.y, 'silver', sil);
  dropItem(m.x, m.y, 'trash', Math.round(sp.trashVal * em));
  if (Math.random() < 0.08 * em) dropItem(m.x, m.y, 'bsW', 1);
  if (Math.random() < 0.08 * em) dropItem(m.x, m.y, 'bsA', 1);
  if (Math.random() < 0.025 * em) dropItem(m.x, m.y, 'mem', 1);
  if (Math.random() < 0.012 * em && sp.drops.length) {
    const tid = sp.drops[(Math.random() * sp.drops.length) | 0];
    if (GEAR_CATALOG[tid]) dropItem(m.x, m.y, 'gear', 1, tid);
  }
}

function collectItem(pk: RoamPickup): void {
  if (pk.done) return;
  pk.done = true;

  if (pk.kind === 'silver') {
    gameState.currencies.silver += pk.amount;
    R.bag.silver += pk.amount;
  } else if (pk.kind === 'trash') {
    if (gameState.autoSellTrash) {
      gameState.currencies.silver += pk.amount;
      R.bag.silver += pk.amount;
    } else {
      gameState.trashLoot.count += 1;
      gameState.trashLoot.value += pk.amount;
      R.bag.trash += 1;
      R.bag.trashVal += pk.amount;
    }
  } else if (pk.kind === 'bsW') {
    gameState.currencies.blackStoneWeapon += pk.amount;
    R.bag.bsW += pk.amount;
  } else if (pk.kind === 'bsA') {
    gameState.currencies.blackStoneArmor += pk.amount;
    R.bag.bsA += pk.amount;
  } else if (pk.kind === 'mem') {
    gameState.currencies.memoryFragments += pk.amount;
    R.bag.mem += pk.amount;
  } else if (pk.kind === 'gear' && pk.tplId && GEAR_CATALOG[pk.tplId]) {
    if (gameState.inventory.length < 60) {
      gameState.inventory.push(createGearInstance(pk.tplId, 0));
      R.bag.gear += 1;
      const gName = GEAR_CATALOG[pk.tplId].name;
      addFloat(R.p.x, R.p.y - 24, gName, '#fcd34d', 13);
      EmberEvents.emit('log:added', { message: `Picked up ${gName}`, category: 'loot' });
    } else {
      const sv = GEAR_CATALOG[pk.tplId].sell || 500;
      gameState.currencies.silver += sv;
      R.bag.silver += sv;
    }
  }
}

function flushBag(): void {
  const b = R.bag;
  const parts: string[] = [];
  if (b.silver > 0) parts.push('+' + formatNum(b.silver) + 'S');
  if (b.trash > 0) parts.push('+' + b.trash + ' Trash');
  if (b.bsW > 0) parts.push('+' + b.bsW + ' W.Stone');
  if (b.bsA > 0) parts.push('+' + b.bsA + ' A.Stone');
  if (b.mem > 0) parts.push('+' + b.mem + ' Mem');
  if (parts.length) addFloat(R.p.x, R.p.y - 16, parts.join('  '), '#fde68a', 12);
  b.silver = 0;
  b.trash = 0;
  b.trashVal = 0;
  b.bsW = 0;
  b.bsA = 0;
  b.mem = 0;
  b.gear = 0;
  b.t = 0;
}

function bankPickups(): void {
  while (R.pickups.length) {
    const pk = R.pickups.pop();
    if (pk) collectItem(pk);
  }
  flushBag();
}

function onPlayerKilled(mob: RoamEnemy): void {
  R.deadT = 2.5;
  R.p.state = 'dead';
  R.p.targetId = null;
  R.p.wp = null;
  R.p.vx = 0;
  R.p.vy = 0;
  R.p.atkT = 0;
  R.p.isSkillRelease = false;
  R.p.castReleaseT = 0;
  R.p.poseKind = 'idle';
  R.skillTrail = null;
  runtime.pendingCast = null;
  runtime.playerHp = 0;
  addFloat(R.p.x, R.p.y - 18, "Elion's Tear...", '#f87171', 15);
  EmberEvents.emit('log:added', {
    message: `Defeated by ${mob.name}! Reviving shortly...`,
    category: 'combat',
  });
  if (R.boss) {
    R.bossDeaths += 1;
    if (R.bossDeaths >= 2) {
      EmberEvents.emit('toast:shown', {
        message: `${R.boss.mob.name} overwhelmed you twice — Dark Rift collapsed!`,
        type: 'error',
      });
      R.boss = null;
      R.bossDeaths = 0;
      runtime.isBossFight = false;
      markLiveMobsDirty();
      EmberEvents.emit('ui:refresh', undefined);
    }
  }
}

function hitPlayer(mob: RoamEnemy, dmgMult = 1): void {
  if (R.deadT > 0 || R.invT > 0) return;
  const pStats = calculatePlayerStats();
  const evaDiff = Math.max(-0.2, Math.min(0.45, (pStats.eva - mob.acc) / 220));
  const dodgeChance = clamp(0.06 + evaDiff, 0.03, 0.45);
  if (Math.random() < dodgeChance) {
    R.p.dodgeT = 0.25;
    R.p.afterimages.push({
      x: R.p.x - R.p.face * 12,
      y: R.p.y,
      face: R.p.face,
      a: 0.72,
      phase: R.p.phase,
      color: '#38bdf8',
      poseKind: R.p.poseKind,
      atkProgress: R.p.atkT > 0 ? 1 - R.p.atkT / Math.max(0.01, R.p.atkDur) : 0,
    });
    addFloat(R.p.x, R.p.y - 12, 'EVADE', '#38bdf8', 11);
    EmberEvents.emit('enemy:attack', { enemy: mob, damage: 0, dodged: true });
    return;
  }

  const dpRed = 100 / (100 + pStats.dp * 1.15);
  const raw = Math.max(2, mob.ap * dmgMult * dpRed * (0.9 + Math.random() * 0.2));
  const dmg = Math.max(1, Math.round(raw));

  runtime.playerHp = Math.max(0, runtime.playerHp - dmg);
  R.p.hitFlash = 0.22;
  R.p.recoilT = 0.22;
  runtime.playerAnim.hitFlash = 0.22;
  R.shakeT = 0.16;
  R.shakeMag = Math.min(7, 2 + (mob.isBoss ? 3 : 0));
  addFloat(R.p.x, R.p.y - 12, `-${dmg}`, '#f87171', 12);
  EmberEvents.emit('enemy:attack', { enemy: mob, damage: dmg, dodged: false });

  if (runtime.playerHp <= 0) onPlayerKilled(mob);
}

function dealDamage(
  mult: number,
  critRoll: number,
  isAoe: boolean,
  opts: {
    useAap?: boolean;
    dpShred?: number;
    dpShredDur?: number;
    vfxType?: string;
    skillId?: string;
    isSkill?: boolean;
  } = {},
): { primary: RoamEnemy | null; targets: VfxCastTarget[]; hadCrit: boolean; kills: number } {
  const pStats = calculatePlayerStats();
  const baseAp = opts.useAap ? pStats.aap : pStats.ap;
  const rngLim = clsRange() + 36;
  const r2 = rngLim * rngLim;

  const live = liveMobs();
  const inRange = live
    .filter((m) => dist2(R.p.x, R.p.y, m.x, m.y) <= r2)
    .sort((a, b) => dist2(R.p.x, R.p.y, a.x, a.y) - dist2(R.p.x, R.p.y, b.x, b.y));

  if (!inRange.length) return { primary: null, targets: [], hadCrit: false, kills: 0 };

  let primary = inRange.find((m) => m.id === R.p.targetId) || inRange[0];
  R.p.targetId = primary.id;
  R.p.face = primary.x >= R.p.x ? 1 : -1;
  R.p.poseKind = resolveHeroPose(gameState.classId, opts.skillId, opts.vfxType);
  R.p.atkDur = resolveHeroAtkDur(
    R.p.poseKind,
    undefined,
    opts.isSkill ? R.p.castReleaseTier : undefined,
    !opts.isSkill,
  );
  R.p.atkT = R.p.atkDur;
  R.p.isSkillRelease = !!opts.isSkill;
  R.p.atkCd = 0.35;

  const targets = isAoe ? inRange.slice(0, 6) : [primary];
  const hitTargetCoords: VfxCastTarget[] = targets.map((m) => ({ x: m.x, y: m.y }));
  let hadCrit = false;
  let kills = 0;

  for (const m of targets) {
    if (opts.dpShred && opts.dpShredDur) {
      m.dpShred = Math.max(m.dpShred || 0, opts.dpShred);
      m.dpShredTimer = Math.max(m.dpShredTimer || 0, opts.dpShredDur);
    }

    const hitChance = clamp(0.86 + (pStats.acc - m.eva) / 260, 0.55, 0.99);
    if (Math.random() > hitChance) {
      addFloat(m.x, m.y - 10, 'MISS', '#9ca3af', 11);
      continue;
    }

    const effDp = m.dp * (1 - (m.dpShred || 0));
    const dpMit = 100 / (100 + effDp * 0.72);
    const isCrit = Math.random() < critRoll;
    if (isCrit) hadCrit = true;

    const dmg = Math.max(
      1,
      Math.round(baseAp * mult * dpMit * (isCrit ? 1.75 : 1.0) * (0.92 + Math.random() * 0.16)),
    );

    m.hp -= dmg;
    m.hitFlash = 0.14;
    if (m.state === 'idle') m.state = 'aggro';

    addFloat(m.x, m.y - 8, isCrit ? `${dmg}!` : `${dmg}`, isCrit ? '#fbbf24' : '#ffffff', isCrit ? 16 : 13);
    addVfx('hit_spark', m.x, m.y, isCrit ? '#fbbf24' : '#f8fafc', R.p.face, 0.25);

    if (m.isBoss && m.bars && m.barMax && m.hp > 0) {
      const remBars = Math.ceil(m.hp / m.barMax);
      if (remBars !== m.barNow) {
        m.barNow = remBars;
      }
      if (m.hp < m.maxHp * 0.35 && !m.rage) {
        m.rage = true;
        addFloat(m.x, m.y - 42, 'ENRAGED!', '#ef4444', 15);
      }
    }

    if (m.hp <= 0) {
      kills += 1;
      m.hp = 0;
      m.state = 'dead';
      m.deadT = m.isBoss ? 1.5 : 0.7;
      markLiveMobsDirty();

      if (m.isBoss) {
        handleEnemyDefeated(m);
        R.boss = null;
        R.bossDeaths = 0;
      } else {
        const spot = curSpotCfg();
        const em = m.isElite ?? m.scale > 1.18 ? 1.8 : 1;
        registerKills(1);
        gameState.stats.totalKills += 1;
        const expDrop = Math.round(spot.exp * em);
        grantPlayerExp(expDrop);
        grantSkillExp(Math.round(expDrop * 0.85));
        dropFrom(m);
        EmberEvents.emit('enemy:defeated', {
          enemy: m,
          silver: Math.round(spot.silver * em),
          exp: expDrop,
          isBoss: false,
        });
      }
    }
  }

  return { primary, targets: hitTargetCoords, hadCrit, kills };
}

function startBoss(kind: 'spot' | 'terr'): boolean {
  if (R.boss) {
    EmberEvents.emit('toast:shown', { message: 'A boss is already present!', type: 'info' });
    return false;
  }

  const t = curTerr();
  const s = curSpotCfg();

  if (kind === 'spot') {
    if (!spotBossReady()) {
      EmberEvents.emit('toast:shown', {
        message: `Kill ${SPOT_BOSS_KILLS} monsters at ${s.name} first (${gameState.spotKills[s.id] || 0}/${SPOT_BOSS_KILLS}).`,
        type: 'info',
      });
      return false;
    }
    gameState.spotKills[s.id] = 0;
  } else {
    if (!territoryBossUnlocked(t.id)) {
      EmberEvents.emit('toast:shown', {
        message: `Clear all 3 Spot Bosses in ${t.name} first!`,
        type: 'info',
      });
      return false;
    }
    t.spots.forEach((sp) => {
      gameState.spotBossCleared[sp.id] = false;
    });
  }

  const [minY, maxY] = getPlayableYBounds();
  const ang = (Math.random() - 0.5) * 1.4;
  const dist = 190;
  const bx = R.p.x + (R.p.face || 1) * Math.cos(ang) * dist;
  const by = clamp(R.p.y + Math.sin(ang) * dist * 0.7, minY, maxY);

  const isSpot = kind === 'spot';
  const cfg = isSpot ? s.sb : t.boss;
  const bars = isSpot ? 1 : t.boss.bars || 2;
  const hp = cfg.hp;

  const mob: RoamEnemy = {
    id: 'boss_' + R.nextId++,
    gid: -1,
    name: cfg.name,
    isBoss: true,
    isSpotBoss: isSpot,
    maxHp: hp,
    hp,
    bars,
    barNow: bars,
    barMax: Math.ceil(hp / bars),
    rage: false,
    spotIdx: gameState.spotIndex,
    tid: t.id,
    ap: cfg.ap,
    dp: cfg.dp,
    eva: cfg.eva,
    acc: cfg.acc,
    scale: isSpot ? 1.55 : 1.9,
    color: isSpot ? '#f97316' : '#ef4444',
    x: bx,
    y: by,
    homeX: bx,
    homeY: by,
    vx: 0,
    vy: 0,
    face: bx >= R.p.x ? -1 : 1,
    state: 'aggro',
    deadT: 0,
    phase: 0,
    animPhase: 0,
    atkT: 0,
    attackTimer: 0,
    attackInterval: isSpot ? 1.6 : 1.35,
    atkCd: 1.4,
    atkInt: isSpot ? 1.6 : 1.35,
    windup: 0,
    tele: 0,
    hitFlash: 0,
    variant: isSpot ? 1 : 2,
    dpShred: 0,
    dpShredTimer: 0,
  };

  R.boss = {
    kind,
    mob,
    spotIdx: gameState.spotIndex,
    tid: t.id,
    riftT: 2.2,
    introT: 1.2,
  };
  R.bossDeaths = 0;
  runtime.isBossFight = true;
  markLiveMobsDirty();

  addVfx('awk_transform', bx, by, mob.color, 1, 0.9);
  EmberEvents.emit('boss:spawned', {
    boss: { name: mob.name },
    territory: t,
    spotBoss: isSpot,
  });
  EmberEvents.emit('toast:shown', {
    message: `Dark Rift opened: ${mob.name}!`,
    type: 'boss',
  });
  EmberEvents.emit('log:added', {
    message: `Summoned ${isSpot ? 'Spot' : 'Territory'} Boss: ${mob.name}!`,
    category: 'combat',
  });
  EmberEvents.emit('ui:refresh', undefined);
  saveGame(true);
  return true;
}

function stepPlayer(dt: number): void {
  const p = R.p;
  let animDt = dt;
  if (runtime.playerAnim.hitStop > 0) {
    runtime.playerAnim.hitStop = Math.max(0, runtime.playerAnim.hitStop - dt);
    animDt = dt * 0.12;
  }
  p.phase += animDt * (p.moveSpeed > 8 ? 11 : 2.4);
  if (p.castReleaseT > 0) {
    p.castReleaseT = Math.max(0, p.castReleaseT - animDt);
  }
  if (p.atkT > 0) {
    p.atkT = Math.max(0, p.atkT - animDt);
    if (p.atkT <= 0 && !runtime.pendingCast) {
      p.poseKind = 'idle';
      p.isSkillRelease = false;
    }
  }
  if (p.atkCd > 0) p.atkCd = Math.max(0, p.atkCd - dt);
  if (p.dodgeT > 0) p.dodgeT = Math.max(0, p.dodgeT - dt);
  if (p.recoilT > 0) p.recoilT = Math.max(0, p.recoilT - dt);
  if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);

  for (let i = p.afterimages.length - 1; i >= 0; i--) {
    p.afterimages[i].a -= dt * 3.1;
    if (p.afterimages[i].a <= 0) p.afterimages.splice(i, 1);
  }

  if (R.skillTrail && R.skillTrail.remaining > 0) {
    if (p.atkT <= 0 || !p.isSkillRelease || runtime.pendingCast) {
      R.skillTrail = null;
    } else {
      R.skillTrail.timer -= animDt;
      if (R.skillTrail.timer <= 0) {
        const ap = 1 - p.atkT / Math.max(0.01, p.atkDur);
        const stepShift = (3 - R.skillTrail.remaining) * 5;
        p.afterimages.push({
          x: p.x + p.face * stepShift,
          y: p.y,
          face: p.face,
          a: 0.72,
          phase: p.phase,
          color: R.skillTrail.color,
          poseKind: R.skillTrail.poseKind,
          atkProgress: Math.min(0.45, Math.max(0.14, ap)),
          isSkillRelease: true,
        });
        R.skillTrail.remaining -= 1;
        R.skillTrail.timer = R.skillTrail.interval;
        if (R.skillTrail.remaining <= 0) R.skillTrail = null;
      }
    }
  }

  const [minY, maxY] = getPlayableYBounds();

  if (R.deadT > 0) {
    R.deadT = Math.max(0, R.deadT - dt);
    if (R.deadT <= 0) {
      const pStats = calculatePlayerStats();
      runtime.playerHp = pStats.hp;
      R.invT = 2.5;
      p.state = 'wander';
      for (const m of liveMobs()) {
        const dx = m.x - p.x;
        const dy = m.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 140) {
          m.x += (dx / d) * 110;
          m.y = clamp(m.y + (dy / d) * 110, minY, maxY);
        }
      }
      addFloat(p.x, p.y - 24, 'Revived!', '#34d399', 14);
      addVfx('heal_aura', p.x, p.y, '#34d399', 1, 0.7);
    }
    return;
  }

  if (R.invT > 0) R.invT = Math.max(0, R.invT - dt);

  // Move priority: boss > pickups nearby > nearest enemy > wander
  const live = liveMobs();
  const range = clsRange();

  let target = findMobById(p.targetId);
  if (!target || target.state === 'dead') {
    p.targetId = null;
    target = null;
  }

  if (R.boss && R.boss.mob.state !== 'dead' && R.boss.introT <= 0) {
    target = R.boss.mob;
    p.targetId = target.id;
  }

  if (!target && live.length) {
    let bestD = Infinity;
    for (const m of live) {
      const d = dist2(p.x, p.y, m.x, m.y);
      if (d < bestD) {
        bestD = d;
        target = m;
      }
    }
    if (target) p.targetId = target.id;
  }

  const nearPick = R.pickups.find((pk) => !pk.done && dist2(p.x, p.y, pk.x, pk.y) < 180 * 180);

  let mx = 0;
  let my = 0;

  if (runtime.pendingCast) {
    p.state = 'fight';
    p.poseKind = runtime.pendingCast.poseKind;
    p.atkT = 0;
    p.isSkillRelease = false;
    if (target) p.face = target.x >= p.x ? 1 : -1;
    mx = 0;
    my = 0;
  } else if (target) {
    const d = Math.hypot(target.x - p.x, target.y - p.y);
    if (d > range * 0.85) {
      p.state = 'approach';
      const ang = Math.atan2(target.y - p.y, target.x - p.x);
      mx = Math.cos(ang);
      my = Math.sin(ang);
    } else {
      p.state = 'fight';
      p.face = target.x >= p.x ? 1 : -1;
    }
  } else if (nearPick) {
    p.state = 'collect';
    const ang = Math.atan2(nearPick.y - p.y, nearPick.x - p.x);
    mx = Math.cos(ang);
    my = Math.sin(ang);
  } else {
    p.state = 'wander';
    if (!p.wp || dist2(p.x, p.y, p.wp.x, p.wp.y) < 400) {
      if (p.wait > 0) {
        p.wait -= dt;
      } else {
        const a = Math.random() * 6.28;
        const d = 140 + Math.random() * 160;
        const wpPad = Math.min(14, (maxY - minY) * 0.25);
        p.wp = {
          x: p.x + Math.cos(a) * d,
          y: clamp(p.y + Math.sin(a) * d, minY + wpPad, maxY - wpPad),
        };
        p.wait = 0.5 + Math.random() * 0.9;
      }
    }
    if (p.wp && p.wait <= 0) {
      const ang = Math.atan2(p.wp.y - p.y, p.wp.x - p.x);
      mx = Math.cos(ang) * 0.72;
      my = Math.sin(ang) * 0.72;
    }
  }

  const pStats = calculatePlayerStats();
  const spd = SPEED * (1 + pStats.spd * 0.35);
  p.vx = mx * spd;
  p.vy = my * spd;
  p.moveSpeed = Math.hypot(p.vx, p.vy);
  p.x += p.vx * dt;
  p.y = clamp(p.y + p.vy * dt, minY, maxY);

  if (Math.abs(p.vx) > 6) p.face = p.vx >= 0 ? 1 : -1;

  // Footstep dust
  if (p.moveSpeed > 30) {
    R.dustT += dt;
    if (R.dustT >= 0.22) {
      R.dustT = 0;
      addVfx('hit_spark', p.x - p.face * 6, p.y + 4, '#a8a29e', p.face, 0.25);
    }
    if (runtime.playerAnim.echoTimer > 0 && Math.random() < 0.35) {
      p.afterimages.push({
        x: p.x,
        y: p.y,
        face: p.face,
        a: 0.65,
        phase: p.phase,
        color: '#f59e0b',
        poseKind: p.poseKind,
        atkProgress: p.atkT > 0 ? 1 - p.atkT / Math.max(0.01, p.atkDur) : 0,
      });
    }
  }
}

function stepMobs(dt: number): void {
  const p = R.p;
  const mobs = liveMobs();
  const [minY, maxY] = getPlayableYBounds();

  for (const g of R.cells.values()) {
    let alive = 0;
    for (const m of g.mobs) {
      if (m.state !== 'dead') alive += 1;
      else {
        m.deadT -= dt;
      }
    }
    if (alive === 0) {
      g.respawn += dt;
      if (g.respawn >= 4.2) {
        g.respawn = 0;
        const fresh = spawnGroup(Math.floor(g.x / CELL), 0);
        g.mobs = fresh.mobs;
        markLiveMobsDirty();
      }
    }
  }

  // Pre-compute aggro state & surround slots so packs fan out cleanly instead of stacking
  const aggroMelee: RoamEnemy[] = [];
  const aggroRanged: RoamEnemy[] = [];

  for (const m of mobs) {
    m.phase += dt * 5;
    if (m.hitFlash > 0) m.hitFlash = Math.max(0, m.hitFlash - dt);
    if (m.atkT > 0) m.atkT = Math.max(0, m.atkT - dt);
    if (m.dpShredTimer && m.dpShredTimer > 0) {
      m.dpShredTimer = Math.max(0, m.dpShredTimer - dt);
      if (m.dpShredTimer <= 0) m.dpShred = 0;
    }

    m.homeY = clamp(m.homeY, minY, maxY);
    const role: EnemyRole = m.role || 'skirmisher';
    const isRanged = role === 'archer' || role === 'caster' || m.bsv === 0;
    const awareDist = role === 'charger' ? AWARE * 1.3 : AWARE;
    const dP = Math.hypot(p.x - m.x, p.y - m.y);
    const dHome = Math.hypot(m.x - m.homeX, m.y - m.homeY);

    if (m.isBoss) {
      m.state = dP <= 95 ? 'attack' : 'aggro';
    } else if (m.state === 'idle' && dP < awareDist && R.deadT <= 0) {
      m.state = 'aggro';
    } else if (!m.isBoss && dHome > LEASH) {
      m.state = 'idle';
    }

    if (!m.isBoss && m.state !== 'idle') {
      if (isRanged) aggroRanged.push(m);
      else aggroMelee.push(m);
    }
  }

  aggroMelee.sort((a, b) => a.id.localeCompare(b.id));
  aggroRanged.sort((a, b) => a.id.localeCompare(b.id));
  const surroundSlot = new Map<string, { x: number; y: number }>();

  const meleeCount = aggroMelee.length;
  for (let i = 0; i < meleeCount; i++) {
    const m = aggroMelee[i];
    const role: EnemyRole = m.role || 'skirmisher';
    const wantR = m.engageRange || ROLE_TUNING[role].range;
    const jitter = ((hashStr(m.id) % 19) - 9) * 0.032;
    const ang = (i / Math.max(1, meleeCount)) * Math.PI * 2 + jitter;
    const ringR = Math.max(44, wantR * 0.94) + (i % 2) * 14;
    surroundSlot.set(m.id, {
      x: p.x + Math.cos(ang) * ringR,
      y: clamp(p.y + Math.sin(ang) * ringR * 0.72, minY, maxY),
    });
  }

  const rangedCount = aggroRanged.length;
  for (let i = 0; i < rangedCount; i++) {
    const m = aggroRanged[i];
    const role: EnemyRole = m.role || 'archer';
    const wantR = m.engageRange || ROLE_TUNING[role].range;
    const jitter = ((hashStr(m.id) % 17) - 8) * 0.03;
    const ang = (i / Math.max(1, rangedCount)) * Math.PI * 2 + 0.52 + jitter;
    const ringR = wantR * 0.92 + (i % 2) * 14;
    surroundSlot.set(m.id, {
      x: p.x + Math.cos(ang) * ringR,
      y: clamp(p.y + Math.sin(ang) * ringR * 0.72, minY, maxY),
    });
  }

  for (const m of mobs) {
    const role: EnemyRole = m.role || 'skirmisher';
    const isRanged = role === 'archer' || role === 'caster' || m.bsv === 0;
    const dP = Math.hypot(p.x - m.x, p.y - m.y);
    const dHome = Math.hypot(m.x - m.homeX, m.y - m.homeY);

    if (m.state === 'idle') {
      if (dHome > 12) {
        const ang = Math.atan2(m.homeY - m.y, m.homeX - m.x);
        m.x += Math.cos(ang) * 44 * dt;
        m.y += Math.sin(ang) * 44 * dt;
        m.face = m.homeX >= m.x ? 1 : -1;
      }
      m.y = clamp(m.y, minY, maxY);
      continue;
    }

    const wantRange = m.isBoss ? 86 : m.engageRange || (isRanged ? 160 : 54);
    const mSpd = m.isBoss ? (m.rage ? 128 : 104) : m.moveSpeed || ROLE_TUNING[role].speed;
    const slot = surroundSlot.get(m.id);

    if (m.isBoss) {
      if (dP > wantRange && R.deadT <= 0) {
        const ang = Math.atan2(p.y - m.y, p.x - m.x);
        m.x += Math.cos(ang) * mSpd * dt;
        m.y += Math.sin(ang) * mSpd * dt;
        m.face = p.x >= m.x ? 1 : -1;
      }
    } else if (R.deadT <= 0 && slot) {
      if (isRanged && dP < 72 && m.tele <= 0) {
        const ang = Math.atan2(m.y - p.y, m.x - p.x);
        m.x += Math.cos(ang) * (mSpd * 0.72) * dt;
        m.y += Math.sin(ang) * (mSpd * 0.55) * dt;
        m.face = p.x >= m.x ? 1 : -1;
      } else {
        const sd = Math.hypot(slot.x - m.x, slot.y - m.y);
        const moveThresh = dP > wantRange + 14 ? 8 : 14;
        if (sd > moveThresh && m.tele <= 0) {
          const ang = Math.atan2(slot.y - m.y, slot.x - m.x);
          const pace = dP > wantRange + 16 ? mSpd : mSpd * 0.78;
          const step = Math.min(sd, pace * dt);
          m.x += Math.cos(ang) * step;
          m.y += Math.sin(ang) * step;
          m.face = p.x >= m.x ? 1 : -1;
        }
      }
    }

    const canStrike =
      R.deadT <= 0 &&
      (m.isBoss
        ? dP <= wantRange + 18
        : isRanged
          ? dP <= wantRange + 28 && dP >= 52
          : dP <= wantRange + 20);

    if (canStrike) {
      m.face = p.x >= m.x ? 1 : -1;
      if (m.tele > 0) {
        m.tele -= dt;
        if (m.tele <= 0) {
          m.atkT = 0.26;
          if (m.isBoss) {
            const mult = m.rage ? 1.55 : 1.28;
            if (dP < 125) hitPlayer(m, mult);
            addVfx(m.rage ? 'grave_lava' : 'slam', m.x, m.y, m.color, m.face, 0.55);
          } else if (isRanged) {
            const a = Math.atan2(p.y - m.y, p.x - m.x);
            const pKind: EnemyProjKind = m.projKind || (role === 'caster' ? 'orb' : 'arrow');
            const pSpeed = pKind === 'bullet' ? 320 : pKind === 'arrow' || pKind === 'bolt' ? 275 : pKind === 'cannon' ? 210 : 230;
            R.projectiles.push({
              x: m.x,
              y: m.y - 12,
              vx: Math.cos(a) * pSpeed,
              vy: Math.sin(a) * pSpeed,
              dmg: m.ap,
              color: m.accentColor || m.color,
              t: 0,
              dur: 1.2,
              r: pKind === 'cannon' ? 7 : 5,
              fromBoss: false,
              kind: pKind,
            });
          } else {
            hitPlayer(m, role === 'bruiser' ? 1.1 : 1);
          }
          m.atkCd = m.atkInt / (m.rage ? 1.25 : 1);
        }
      } else {
        m.atkCd -= dt;
        if (m.atkCd <= 0) {
          m.tele = m.isBoss ? 0.55 : ROLE_TUNING[role].tele;
        }
      }
    }
    m.y = clamp(m.y, minY, maxY);
  }

  // Pairwise soft mob-to-mob repulsion pass so sprites stay readable and never stack
  const mobCount = mobs.length;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < mobCount; i++) {
      const a = mobs[i];
      for (let j = i + 1; j < mobCount; j++) {
        const b = mobs[j];
        const minDist =
          32 * ((a.scale + b.scale) * 0.5) +
          (a.isBoss || b.isBoss ? 12 : 0) +
          (a.isElite || b.isElite ? 5 : 0);
        const dx = b.x - a.x;
        const dy = (b.y - a.y) / 0.72;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minDist * minDist) continue;

        let nx = 1;
        let ny = 0;
        let dist = Math.sqrt(d2);
        if (dist < 0.001) {
          const ang = (hashStr(a.id + b.id) % 628) / 100;
          nx = Math.cos(ang);
          ny = Math.sin(ang);
          dist = 0.001;
        } else {
          nx = dx / dist;
          ny = dy / dist;
        }

        const pen = minDist - dist;
        const step = Math.min(pen * 0.52, 145 * dt);
        const wA = a.isBoss ? 0.15 : a.tele > 0 ? 0.25 : 0.5;
        const wB = b.isBoss ? 0.15 : b.tele > 0 ? 0.25 : 0.5;
        const wSum = wA + wB || 1;
        const pushA = step * (wA / wSum) * 2;
        const pushB = step * (wB / wSum) * 2;

        a.x -= nx * pushA;
        a.y = clamp(a.y - ny * pushA * 0.72, minY, maxY);
        b.x += nx * pushB;
        b.y = clamp(b.y + ny * pushB * 0.72, minY, maxY);
      }
    }
  }
}

function stepPickups(dt: number): void {
  const p = R.p;
  const [minY, maxY] = getPlayableYBounds();
  for (let i = R.pickups.length - 1; i >= 0; i--) {
    const pk = R.pickups[i];
    pk.age += dt;
    pk.bob += dt * 4;
    if (pk.z > 0 || pk.vz > 0) {
      pk.x += pk.vx * dt;
      pk.y += pk.vy * dt;
      pk.vz -= 420 * dt;
      pk.z += pk.vz * dt;
      if (pk.z <= 0) {
        pk.z = 0;
        pk.vz = 0;
        pk.vx = 0;
        pk.vy = 0;
      }
    }

    const d = Math.hypot(p.x - pk.x, p.y - pk.y);
    if (pk.age > 0.35 && (d < MAG || pk.magnet > 0)) {
      pk.magnet = Math.min(1, pk.magnet + dt * VAC);
      const ang = Math.atan2(p.y - pk.y, p.x - pk.x);
      const spd = 220 + pk.magnet * 260;
      pk.x += Math.cos(ang) * spd * dt;
      pk.y += Math.sin(ang) * spd * dt;
    }
    pk.y = clamp(pk.y, minY, maxY);

    if (d < 22 || pk.age > 24) {
      collectItem(pk);
      R.pickups.splice(i, 1);
    }
  }

  R.bag.t += dt;
  if (R.bag.t >= 0.55) flushBag();
}

function stepEffects(dt: number): void {
  stepVfxPool(R, dt);
  stepBiomeWeather(dt, R.w, R.h, curSpotCfg().id, curTerr().id);
  if (runtime.screenShake > 0) {
    R.shakeT = Math.max(R.shakeT, Math.min(0.16, runtime.screenShake * 0.4));
    R.shakeMag = Math.max(R.shakeMag, Math.min(4.2, runtime.screenShake * 9));
    runtime.screenShake = Math.max(0, runtime.screenShake - dt * 2.5);
  }
  for (let i = R.dmgs.length - 1; i >= 0; i--) {
    const d = R.dmgs[i];
    d.t += dt;
    d.y += d.vy * dt;
    d.vy *= 0.94;
    if (d.t >= d.dur) R.dmgs.splice(i, 1);
  }
  for (let i = R.callouts.length - 1; i >= 0; i--) {
    const co = R.callouts[i];
    co.t += dt;
    co.y -= 13 * dt;
    if (co.t >= co.dur) R.callouts.splice(i, 1);
  }
  for (let i = R.projectiles.length - 1; i >= 0; i--) {
    const pr = R.projectiles[i];
    pr.t += dt;
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    if (pr.dmg > 0 && dist2(pr.x, pr.y, R.p.x, R.p.y - 10) < 22 * 22) {
      const dummy: RoamEnemy = {
        id: 'proj',
        gid: -1,
        name: 'Enemy Bolt',
        isBoss: false,
        maxHp: 1,
        hp: 1,
        ap: pr.dmg,
        dp: 0,
        eva: 0,
        acc: 80,
        x: pr.x,
        y: pr.y,
        attackTimer: 0,
        attackInterval: 1,
        hitFlash: 0,
        animPhase: 0,
        scale: 1,
        color: pr.color,
        homeX: pr.x,
        homeY: pr.y,
        vx: 0,
        vy: 0,
        face: 1,
        state: 'idle',
        deadT: 0,
        phase: 0,
        atkT: 0,
        atkCd: 0,
        atkInt: 1,
        windup: 0,
        tele: 0,
        variant: 0,
      };
      hitPlayer(dummy, 1);
      if (pr.kind === 'cannon') {
        addVfx('slam', pr.x, pr.y, pr.color || '#fb923c', 1, 0.35);
      } else if (pr.kind === 'orb') {
        addVfx('hit_spark', pr.x, pr.y, pr.color || '#a855f7', 1, 0.22);
      }
      R.projectiles.splice(i, 1);
      continue;
    }
    if (pr.t >= pr.dur) R.projectiles.splice(i, 1);
  }

  if (R.shakeT > 0) R.shakeT = Math.max(0, R.shakeT - dt);

  if (R.boss) {
    if (R.boss.riftT > 0) R.boss.riftT = Math.max(0, R.boss.riftT - dt);
    if (R.boss.introT > 0) {
      R.boss.introT = Math.max(0, R.boss.introT - dt);
      if (R.boss.introT <= 0) markLiveMobsDirty();
    }
  }

  // Auto-Spot-Boss check
  if (R.autoBoss && !R.boss && R.deadT <= 0) {
    R.autoBossCool -= dt;
    if (R.autoBossCool <= 0) {
      R.autoBossCool = 1.5;
      if (spotBossReady()) {
        startBoss('spot');
      }
    }
  }
}

function drawTerrain(c: CanvasRenderingContext2D): void {
  const spotId = curSpotCfg().id;
  const terrId = curTerr().id;
  const pal = R.pal || buildPalette(spotId);
  const camX = R.camX;
  const camY = R.camY;
  const horizonY = getHorizonY(R.h);

  drawOrganicTerrain(
    c,
    R.w,
    R.h,
    horizonY,
    camX,
    camY,
    R.time,
    spotId,
    terrId,
    pal,
    R.seed,
  );

  // Layered pixel sky, stars, sun/moon & dual parallax silhouettes
  drawRoamBackdrop(c, R.w, R.h, camX, R.time, spotId, terrId, runtime.isBossFight);

  // Cached horizon transition haze over the northern ground edge
  drawHorizonHaze(c, R.w, horizonY, spotId, terrId);
}

function drawEnemy(c: CanvasRenderingContext2D, m: RoamEnemy): void {
  const [sx, sy] = w2s(m.x, m.y);
  const horizonY = getHorizonY(R.h);
  if (sx < -120 || sx > R.w + 120 || sy < horizonY + 18 || sy > R.h + 120) return;

  if (m.tele > 0) {
    const role = m.role || 'skirmisher';
    if (m.isBoss || role === 'bruiser' || role === 'charger') {
      const rx = m.isBoss ? 86 : role === 'bruiser' ? 42 : 34;
      roCircle(c, sx, sy, rx, rx * TILT, 'rgba(239,68,68,0.16)', '#ef4444', 2);
    } else if (role === 'caster') {
      const acc = m.accentColor || '#a855f7';
      roCircle(c, sx, sy, 26, 26 * TILT, 'rgba(168,85,247,0.14)', acc, 1.5);
    } else if (role === 'archer') {
      roCircle(c, sx, sy, 18, 18 * TILT, 'rgba(251,191,36,0.14)', '#fbbf24', 1.5);
    }
  }

  const dissolveAmt = m.state === 'dead' ? clamp(1 - m.deadT / 0.7, 0, 1) : 0;
  c.save();
  if (m.face > 0) {
    c.translate(sx, 0);
    c.scale(-1, 1);
    c.translate(-sx, 0);
  }
  drawStickmanCharacter(c, sx, sy, {
    isPlayer: false,
    isBoss: m.isBoss,
    name: m.name,
    uid: m.id,
    scale: m.scale || 1,
    phase: m.phase,
    attackProgress: m.atkT > 0 ? 1 - m.atkT / 0.26 : m.tele > 0 ? 0.25 : 0,
    hitFlash: m.hitFlash,
    dissolve: dissolveAmt,
    enemyRole: m.role,
    enemyArch: m.arch,
    enemyColor: m.color,
    enemyAccent: m.accentColor,
  });
  c.restore();

  if (m.state !== 'dead' && (m.hp < m.maxHp || m.isBoss || m.isElite)) {
    const bw = m.isBoss ? 78 : m.isElite ? 44 : 36;
    const bx = sx - bw / 2;
    const by = sy - (m.isBoss ? 92 : m.isElite ? 74 : 66);
    c.fillStyle = '#09090b';
    c.fillRect(bx - 1, by - 1, bw + 2, 6);
    const ratio = clamp(m.hp / m.maxHp, 0, 1);
    c.fillStyle = m.isBoss ? '#ef4444' : m.isElite ? '#f59e0b' : '#dc2626';
    c.fillRect(bx, by, Math.round(bw * ratio), 4);
  }
}

function drawPlayer(c: CanvasRenderingContext2D): void {
  const p = R.p;
  const cls = CLASSES_CONFIG[gameState.classId];
  const isAwk = gameState.level >= 56 && gameState.specMode === 'awakening';
  const isSuc = gameState.level >= 56 && gameState.specMode === 'succession';

  for (const a of p.afterimages) {
    const [ax, ay] = w2s(a.x, a.y);
    c.save();
    c.globalAlpha = a.a * 0.6;
    if (a.face < 0) {
      c.translate(ax, 0);
      c.scale(-1, 1);
      c.translate(-ax, 0);
    }
    drawStickmanCharacter(c, ax, ay, {
      isPlayer: true,
      classId: gameState.classId,
      isAwakened: isAwk,
      isSuccession: isSuc,
      phase: a.phase,
      moveSpeed: 90,
      poseKind: a.poseKind || p.poseKind,
      attackProgress: a.atkProgress ?? 0.35,
      isSkillRelease: a.isSkillRelease,
      castColor: a.color,
      hitFlash: 0,
      isClone: true,
    });
    c.restore();
  }

  const [sx, sy] = w2s(p.x, p.y);
  if (R.invT > 0 && Math.floor(R.time * 14) % 2 === 0) {
    c.save();
    c.globalAlpha = 0.45;
  }

  if (R.deadT > 0) {
    roCircle(c, sx, sy, 22, 13, 'rgba(248,113,113,0.18)', '#f87171', 2);
  } else {
    const activeCast = runtime.pendingCast;
    const isWindingUp = !!activeCast && activeCast.totalWindup > 0;
    const castProgress = isWindingUp
      ? clamp(1 - activeCast.remainingWindup / activeCast.totalWindup, 0, 1)
      : 0;
    const atkProgress = p.atkT > 0 ? 1 - p.atkT / Math.max(0.01, p.atkDur) : 0;

    c.save();
    if (p.face < 0) {
      c.translate(sx, 0);
      c.scale(-1, 1);
      c.translate(-sx, 0);
    }
    drawStickmanCharacter(c, sx, sy, {
      isPlayer: true,
      classId: gameState.classId,
      isAwakened: isAwk,
      isSuccession: isSuc,
      phase: p.phase,
      moveSpeed: p.moveSpeed,
      poseKind: isWindingUp ? activeCast.poseKind : p.poseKind,
      attackProgress: atkProgress,
      isWindingUp,
      isSkillRelease: p.isSkillRelease,
      castProgress,
      castTier: isWindingUp ? activeCast.tier : p.castReleaseTier,
      castColor: isWindingUp ? activeCast.accentHex : p.castReleaseColor,
      castReleaseFlash: p.castReleaseT > 0 ? p.castReleaseT / Math.max(0.01, p.castReleaseDur) : 0,
      dodgeProgress: p.dodgeT > 0 ? p.dodgeT / 0.25 : 0,
      recoilProgress: p.recoilT > 0 ? p.recoilT / 0.22 : 0,
      hitFlash: p.hitFlash,
    });
    c.restore();

    if (!isWindingUp && p.isSkillRelease && atkProgress > 0 && atkProgress < 0.46) {
      drawHeroSkillSmear(
        c,
        sx,
        sy,
        p.face,
        p.poseKind,
        atkProgress,
        p.castReleaseColor || cls.accentHex,
        p.castReleaseTier,
      );
    }

    if (runtime.playerBuffs.spdTimer > 0) {
      roCircle(c, sx, sy + 2, 22, 13, null, cls.accentHex, 1.5);
    }
  }

  if (R.invT > 0 && Math.floor(R.time * 14) % 2 === 0) {
    c.restore();
  }
}

function drawPickup(c: CanvasRenderingContext2D, pk: RoamPickup): void {
  const [sx, sy] = w2s(pk.x, pk.y);
  const horizonY = getHorizonY(R.h);
  if (sx < -40 || sx > R.w + 40 || sy < horizonY + 12 || sy > R.h + 40) return;
  const py = sy - pk.z - Math.abs(Math.sin(pk.bob)) * 4;
  roCircle(c, sx, sy + 3, 6, 3, 'rgba(0,0,0,0.35)');
  const col =
    pk.kind === 'silver'
      ? '#fbbf24'
      : pk.kind === 'gear'
        ? '#f59e0b'
        : pk.kind === 'mem'
          ? '#a855f7'
          : pk.kind === 'bsW' || pk.kind === 'bsA'
            ? '#f87171'
            : '#94a3b8';
  c.fillStyle = col;
  c.fillRect(sx - 4, py - 4, 8, 8);
  c.strokeStyle = '#09090b';
  c.lineWidth = 1.5;
  c.strokeRect(sx - 4, py - 4, 8, 8);
}

function drawBossBanner(c: CanvasRenderingContext2D): void {
  if (!R.boss) return;
  const m = R.boss.mob;
  const w = Math.min(360, R.w - 40);
  const x = (R.w - w) * 0.5;
  const y = 14;

  c.fillStyle = 'rgba(12,10,9,0.88)';
  c.fillRect(x, y, w, 34);
  c.strokeStyle = m.rage ? '#ef4444' : '#c9a45c';
  c.lineWidth = 2;
  c.strokeRect(x, y, w, 34);

  c.fillStyle = '#f5ecd9';
  c.font = 'bold 12px Cinzel, serif';
  c.textAlign = 'left';
  c.fillText(`${m.name}${m.bars && m.bars > 1 ? ` (x${m.barNow})` : ''}`, x + 8, y + 14);

  const curBarHp =
    m.bars && m.bars > 1 && m.barMax ? m.hp - Math.max(0, (m.barNow || 1) - 1) * m.barMax : m.hp;
  const maxBarHp = m.bars && m.bars > 1 && m.barMax ? m.barMax : m.maxHp;
  const pct = clamp(curBarHp / Math.max(1, maxBarHp), 0, 1);

  c.fillStyle = '#1c1917';
  c.fillRect(x + 8, y + 20, w - 16, 8);
  c.fillStyle = m.rage ? '#dc2626' : '#f59e0b';
  c.fillRect(x + 8, y + 20, Math.round((w - 16) * pct), 8);
}

const frameDrawList: Array<{ y: number; fn: () => void }> = [];

function render(): void {
  const c = R.ctx;
  if (!c) return;
  syncTerrain();

  const inv = 1 / R.renderScale;
  c.setTransform(inv, 0, 0, inv, 0, 0);
  c.imageSmoothingEnabled = false;

  c.save();
  if (R.shakeT > 0) {
    c.translate((Math.random() - 0.5) * R.shakeMag * 2, (Math.random() - 0.5) * R.shakeMag * 2);
  }

  drawTerrain(c);

  // Pass 1: Tilted ground runes, fissures, and aura circles (under actors & shadows)
  drawVfxGroundPass(c, R, w2s);

  const spotId = curSpotCfg().id;
  const terrId = curTerr().id;
  const pal = R.pal || buildPalette(spotId);
  const horizonY = getHorizonY(R.h);

  // Compute visible prop cell bounds across full viewport
  const halfW = R.w * 0.5 + 90;
  const topWy = R.camY + (horizonY - R.h * 0.56) / TILT - 60;
  const botWy = R.camY + (R.h - R.h * 0.56) / TILT + 110;
  const minCx = Math.floor((R.camX - halfW) / PROP_CELL);
  const maxCx = Math.floor((R.camX + halfW) / PROP_CELL);
  const minCy = Math.floor(topWy / PROP_CELL);
  const maxCy = Math.floor(botWy / PROP_CELL);

  frameDrawList.length = 0;

  // Ground scatter pass (pebbles, wildflowers, moss, rubble) & Y-sorted tall clusters
  for (let py = minCy; py <= maxCy; py++) {
    for (let px = minCx; px <= maxCx; px++) {
      const cell = getPropCellItems(px, py, spotId, terrId, pal, R.seed);
      for (let i = 0; i < cell.scatter.length; i++) {
        const item = cell.scatter[i];
        const [sx, sy] = w2s(item.wx, item.wy);
        if (sx >= -30 && sx <= R.w + 30 && sy >= horizonY + 4 && sy <= R.h + 24) {
          drawWorldPropItem(c, sx, sy, item);
        }
      }
      for (let i = 0; i < cell.tall.length; i++) {
        const item = cell.tall[i];
        const [sx, sy] = w2s(item.wx, item.wy);
        if (sx >= -90 && sx <= R.w + 90 && sy >= horizonY + 8 && sy <= R.h + 110) {
          frameDrawList.push({ y: item.wy, fn: () => drawWorldPropItem(c, sx, sy, item) });
        }
      }
    }
  }

  for (const pk of R.pickups) {
    frameDrawList.push({ y: pk.y, fn: () => drawPickup(c, pk) });
  }

  const mobs = liveMobs();
  for (let i = 0; i < mobs.length; i++) {
    const m = mobs[i];
    frameDrawList.push({ y: m.y, fn: () => drawEnemy(c, m) });
  }
  for (const g of R.cells.values()) {
    for (const m of g.mobs) {
      if (m.state === 'dead' && m.deadT > 0) {
        frameDrawList.push({ y: m.y, fn: () => drawEnemy(c, m) });
      }
    }
  }

  frameDrawList.push({ y: R.p.y, fn: () => drawPlayer(c) });
  collectVfxActorDrawables(c, R, w2s, frameDrawList);

  frameDrawList.sort((a, b) => a.y - b.y);
  for (let i = 0; i < frameDrawList.length; i++) frameDrawList[i].fn();

  // Boss portal intro ring
  if (R.boss && R.boss.riftT > 0) {
    const [bx, by] = w2s(R.boss.mob.x, R.boss.mob.y);
    roCircle(c, bx, by, 54, 34, 'rgba(139,92,246,0.2)', '#a855f7', 2.5);
  }

  for (const pr of R.projectiles) {
    const [px, py] = w2s(pr.x, pr.y);
    const sx = Math.round(px * 0.5) * 2;
    const sy = Math.round(py * 0.5) * 2;
    if (pr.kind === 'arrow' || pr.kind === 'bolt') {
      const ang = Math.atan2(pr.vy * TILT, pr.vx);
      c.save();
      c.translate(sx, sy);
      c.rotate(ang);
      c.fillStyle = '#78350f';
      c.fillRect(-8, -1, 14, 2);
      c.fillStyle = '#e2e8f0';
      c.fillRect(4, -2, 5, 4);
      c.fillStyle = pr.color || '#fbbf24';
      c.fillRect(-9, -2, 3, 4);
      c.restore();
    } else if (pr.kind === 'bullet') {
      const ang = Math.atan2(pr.vy * TILT, pr.vx);
      c.save();
      c.translate(sx, sy);
      c.rotate(ang);
      c.fillStyle = '#fbbf24';
      c.fillRect(-7, -2, 12, 4);
      c.fillStyle = '#ffffff';
      c.fillRect(1, -1, 5, 2);
      c.restore();
    } else if (pr.kind === 'cannon') {
      c.fillStyle = '#09090b';
      c.fillRect(sx - 6, sy - 6, 12, 12);
      c.fillStyle = '#475569';
      c.fillRect(sx - 4, sy - 4, 8, 8);
      c.fillStyle = '#fb923c';
      c.fillRect(sx - 2, sy - 6, 4, 3);
      c.fillStyle = '#fde047';
      c.fillRect(sx - 1, sy - 5, 2, 2);
    } else {
      c.fillStyle = pr.color;
      c.fillRect(sx - 4, sy - 4, 8, 8);
      c.fillStyle = '#fef2f2';
      c.fillRect(sx - 2, sy - 2, 4, 4);
    }
  }

  // Pass 4 & 5: Aerial trails, beams, lightning forks, slashes & pixel core bursts
  drawVfxAerialPass(c, R, w2s);

  // Subtle biome weather motes (fireflies, embers, wisps, desert dust, arcane sparks)
  drawBiomeWeather(c, R.time);

  // Floating numbers
  c.textAlign = 'center';
  for (const d of R.dmgs) {
    const [dx, dy] = w2s(d.x, d.y);
    c.save();
    c.globalAlpha = clamp(1 - d.t / d.dur, 0, 1);
    c.font = `bold ${d.size}px JetBrains Mono, monospace`;
    c.lineWidth = 3;
    c.strokeStyle = '#09090b';
    c.strokeText(d.text, dx, dy);
    c.fillStyle = d.color;
    c.fillText(d.text, dx, dy);
    c.restore();
  }

  // Floating skill callout tags above hero
  for (const co of R.callouts) {
    const [cx, cy] = w2s(co.x, co.y);
    const k = clamp(co.t / co.dur, 0, 1);
    const alpha = k < 0.7 ? 1 : (1 - k) / 0.3;
    const fSize = co.tier === 'awakening' ? 11 : 10;
    c.save();
    c.globalAlpha = alpha;
    c.font = `700 ${fSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const tw = Math.ceil(c.measureText(co.text).width);
    const pw = tw + 12;
    const ph = 16;
    const px = Math.round(cx - pw * 0.5);
    const py = Math.round(cy - ph * 0.5);
    c.fillStyle = 'rgba(8, 10, 16, 0.9)';
    c.fillRect(px, py, pw, ph);
    c.strokeStyle = '#09090b';
    c.lineWidth = 2.5;
    c.strokeRect(px - 1, py - 1, pw + 2, ph + 2);
    c.strokeStyle = co.borderColor;
    c.lineWidth = 1.2;
    c.strokeRect(px, py, pw, ph);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = co.color;
    c.fillText(co.text, cx, cy + 0.5);
    c.restore();
  }

  // Low HP vignette
  const pStats = calculatePlayerStats();
  if (runtime.playerHp > 0 && runtime.playerHp < pStats.hp * 0.25) {
    const pulse = 0.22 + 0.14 * Math.sin(R.time * 6);
    c.strokeStyle = `rgba(220,38,38,${pulse})`;
    c.lineWidth = 14;
    c.strokeRect(0, 0, R.w, R.h);
  }

  c.restore();

  drawBossBanner(c);

  if (R.dbg) {
    c.fillStyle = 'rgba(0,0,0,0.75)';
    c.fillRect(8, R.h - 62, 270, 54);
    c.fillStyle = '#34d399';
    c.font = '11px JetBrains Mono, monospace';
    c.textAlign = 'left';
    c.fillText(`Pos: ${Math.round(R.p.x)}, ${Math.round(R.p.y)} | State: ${R.p.state}`, 14, R.h - 44);
    c.fillText(`Cells: ${R.cells.size} | Mobs: ${liveMobs().length} | Pickups: ${R.pickups.length}`, 14, R.h - 28);
    c.fillText(`Spot: ${curSpotCfg().id} | PX=${PX} | Sim=${runtime.simSpeed}x`, 14, R.h - 14);
  }
}

function sizeStage(): void {
  const stage = document.getElementById('hx-stage');
  if (!stage) return;
  const top = document.getElementById('hx-top');
  const bot = document.getElementById('hx-bottom-nav');
  const th = top ? top.getBoundingClientRect().height : 56;
  const bh = bot ? bot.getBoundingClientRect().height : 56;
  const h = Math.max(240, window.innerHeight - th - bh);
  stage.style.height = `${h}px`;
}

function resizeCanvas(): void {
  const cvs = document.getElementById('battle-canvas') as HTMLCanvasElement | null;
  if (!cvs || !cvs.parentElement) return;
  R.cvs = cvs;
  R.ctx = cvs.getContext('2d');
  const rect = cvs.parentElement.getBoundingClientRect();
  R.w = Math.max(320, Math.round(rect.width));
  R.h = Math.max(220, Math.round(rect.height));
  const desired = R.w >= 1100 ? 1.5 : R.w >= 700 ? 1.25 : 1;
  const scale = Math.max(1, Math.min(desired, R.w / 320, R.h / 220));
  R.renderScale = scale;
  cvs.width = Math.round(R.w / scale);
  cvs.height = Math.round(R.h / scale);
  if (R.ctx) R.ctx.imageSmoothingEnabled = false;
  R.camY = clampCamY(R.camY);
  const [minY, maxY] = getPlayableYBounds();
  R.p.y = clamp(R.p.y, minY, maxY);
}

let roamInitialized = false;

export const ROAM = {
  init(): void {
    sizeStage();
    resizeCanvas();
    R.camY = clampCamY(0);
    const [minY, maxY] = getPlayableYBounds();
    R.p.y = clamp(R.p.y, minY, maxY);
    syncTerrain();
    updateCells();

    if (!roamInitialized) {
      roamInitialized = true;
      window.addEventListener('resize', () => {
        sizeStage();
        resizeCanvas();
      });
      window.addEventListener('keydown', (e) => {
        if (e.key === '`') {
          const tag = (document.activeElement as HTMLElement | null)?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA') return;
          R.dbg = !R.dbg;
        }
      });
      window.addEventListener('pagehide', bankPickups);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) bankPickups();
      });
    }

    registerCombatWorldBridge({
      isPlayerDead: () => R.deadT > 0,
      hasLiveTargets: () => {
        const range = clsRange() + 36;
        const r2 = range * range;
        return liveMobs().some((m) => dist2(R.p.x, R.p.y, m.x, m.y) <= r2);
      },
      beginSkillWindup: (opts) => {
        const pose = resolveHeroPose(gameState.classId, opts.skillId, opts.vfxType);
        const live = liveMobs();
        let target = findMobById(R.p.targetId);
        if (!target || target.state === 'dead') {
          const range = clsRange() + 36;
          const r2 = range * range;
          target =
            live
              .filter((m) => dist2(R.p.x, R.p.y, m.x, m.y) <= r2)
              .sort((a, b) => dist2(R.p.x, R.p.y, a.x, a.y) - dist2(R.p.x, R.p.y, b.x, b.y))[0] || null;
          if (target) R.p.targetId = target.id;
        }
        if (target) {
          R.p.face = target.x >= R.p.x ? 1 : -1;
        }
        R.p.poseKind = pose;
        R.p.atkT = 0;
        R.p.isSkillRelease = false;
        R.p.castReleaseColor = opts.color;
        R.p.castReleaseTier = opts.tier;
        R.skillTrail = null;

        const isAwk = opts.tier === 'awakening' || opts.twistKind === 'awakening';
        const isPrime = opts.twistKind === 'succession';
        const label = isAwk ? `★ ${opts.skillName}` : isPrime ? `◆ ${opts.skillName}` : opts.skillName;
        const textColor = isAwk ? '#fde047' : isPrime ? '#fef08a' : opts.tier === 'finisher' ? opts.color : '#f8fafc';
        const borderColor = isAwk ? '#f59e0b' : isPrime ? '#eab308' : opts.color;
        addCallout(R.p.x, R.p.y, label, textColor, borderColor, opts.tier);
        return pose;
      },
      cancelSkillWindup: () => {
        R.p.poseKind = 'idle';
        R.p.atkT = 0;
        R.p.isSkillRelease = false;
        R.p.castReleaseT = 0;
        R.skillTrail = null;
      },
      dealDamageToEnemies: (mult, critRoll, isAoe, opts) => dealDamage(mult, critRoll, isAoe, opts),
      triggerVfx: (typeOrCtx, color) => triggerSkillVfx(typeOrCtx, color),
      spawnFloatingText: (x, y, text, color, size) => addFloat(x, y, text, color, size),
      onPlayerLevelUp: () => addVfx('lvl', R.p.x, R.p.y, '#fbbf24', 1, 0.8),
      getPlayerScreenPos: () => ({ x: R.p.x, y: R.p.y }),
    });
  },

  resize: resizeCanvas,
  sizeStage,
  bankPickups,
  startBoss,

  onSpotChanged(): void {
    bankPickups();
    resetBiomeWeather();
    resetTerrainChunks();
    resetBiomeProps();
    R.cells.clear();
    markLiveMobsDirty();
    R.projectiles = [];
    R.vfxs = [];
    R.particles = [];
    R.dmgs = [];
    R.callouts = [];
    R.skillTrail = null;
    R.p.targetId = null;
    R.p.wp = null;
    R.p.poseKind = 'idle';
    R.p.atkT = 0;
    R.p.isSkillRelease = false;
    R.p.castReleaseT = 0;
    runtime.pendingCast = null;
    R.camY = clampCamY(0);
    const [minY, maxY] = getPlayableYBounds();
    R.p.y = clamp(0, minY, maxY);
    R.spotId = null;
    if (R.boss) {
      R.boss = null;
      runtime.isBossFight = false;
    }
    syncTerrain();
    updateCells();
  },

  step(dt: number): void {
    R.time += dt;
    syncTerrain();
    updateCells();
    markLiveMobsDirty();
    stepPlayer(dt);
    stepMobs(dt);
    stepPickups(dt);
    stepEffects(dt);
    const camLerp = Math.min(1, dt * 6);
    R.camX += (R.p.x - R.camX) * camLerp;
    R.camY = clampCamY(R.camY + (R.p.y - R.camY) * camLerp);
  },

  render,

  autoBossEnabled(): boolean {
    return R.autoBoss;
  },

  setAutoBoss(val: boolean): void {
    R.autoBoss = val;
    try {
      localStorage.setItem(AUTOBOSS_KEY, val ? '1' : '0');
    } catch {
      /* ignore */
    }
    EmberEvents.emit('ui:refresh', undefined);
  },

  isDebug(): boolean {
    return R.dbg;
  },

  setDebug(val: boolean): void {
    R.dbg = val;
  },

  toggleDebug(): boolean {
    R.dbg = !R.dbg;
    return R.dbg;
  },

  getTelemetry() {
    return {
      x: Math.round(R.p.x),
      y: Math.round(R.p.y),
      state: R.p.state,
      targetId: R.p.targetId,
      cells: R.cells.size,
      mobs: liveMobs().length,
      pickups: R.pickups.length,
      bossName: R.boss ? R.boss.mob.name : null,
      spotId: curSpotCfg().id,
      autoBoss: R.autoBoss,
      debugOverlay: R.dbg,
    };
  },
};
