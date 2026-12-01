import { SPOT_BOSS_KILLS } from '../core/utils';
import {
  CLASS_PASSIVES_CONFIG,
  CLASSES_CONFIG,
  FLOW_SP_COST,
  SHARED_PASSIVES_CONFIG,
  SKILL_MAX_RANK,
  getPassiveTotalSpent,
  getSkillTotalSpent,
} from '../data/classes';
import { GEAR_CATALOG } from '../data/gear';
import { TERRITORIES_CONFIG, terrById } from '../data/world';
import type {
  ClassId,
  ComboRuntime,
  GameState,
  GearInstance,
  GearStatsMap,
  PermanentBonuses,
  PlayerStats,
  RuntimeState,
  SequenceKey,
  SpotConfig,
  TerritoryConfig,
} from '../types/game';

export function createDefaultPermanentBonuses(): PermanentBonuses {
  return {
    ap: 0,
    aap: 0,
    dp: 0,
    hp: 0,
    acc: 0,
    eva: 0,
    crit: 0,
    spd: 0,
  };
}

export function generateUid(): string {
  return 'itm_' + Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
}

export function createGearInstance(templateId: string, enhanceLevel = 0): GearInstance {
  return { uid: generateUid(), templateId, enhanceLevel };
}

export function createDefaultState(): GameState {
  const skillLevels: Record<string, number> = {};
  const flowUnlocks: Record<string, boolean> = {};
  Object.values(CLASSES_CONFIG).forEach((cls) => {
    cls.skills.forEach((sk) => {
      skillLevels[sk.id] = sk.seqKey === 'A' && sk.step === 0 ? 1 : 0;
      flowUnlocks[sk.id] = false;
    });
  });

  return {
    hasChosenClass: false,
    classId: 'warrior',
    level: 1,
    exp: 0,
    skillLevel: 1,
    skillExp: 0,
    totalSp: 4,
    sp: 2,
    specMode: 'none',
    skillLevels,
    flowUnlocks,
    passives: {},
    questSchemaVersion: 2,
    questIndex: 0,
    unlockedSpots: { bal_1: true },
    sideQuestProgress: {},
    sideQuestCompletions: {},
    trackedSideQuestId: null,
    permanentBonuses: createDefaultPermanentBonuses(),
    currencies: {
      silver: 1200,
      blackStoneWeapon: 5,
      blackStoneArmor: 5,
      memoryFragments: 2,
      failstacks: 0,
    },
    trashLoot: {
      count: 0,
      value: 0,
    },
    autoSellTrash: true,
    equipped: {
      mainhand: createGearInstance('militia_main', 0),
      subhand: createGearInstance('bronze_sub', 0),
      awakening: null,
      helmet: createGearInstance('militia_helmet', 0),
      armor: createGearInstance('militia_armor', 0),
      gloves: createGearInstance('militia_gloves', 0),
      shoes: createGearInstance('militia_shoes', 0),
      ring: createGearInstance('bares_ring', 0),
      necklace: createGearInstance('bares_neck', 0),
    },
    inventory: [],
    enhanceSelection: { source: 'equipped', key: 'mainhand' },
    territoryIndex: 0,
    spotIndex: 0,
    unlockedTerritories: 1,
    regionKills: { balenos: 0, serendia: 0, calpheon: 0, mediah: 0, valencia: 0 },
    bossKills: { balenos: 0, serendia: 0, calpheon: 0, mediah: 0, valencia: 0 },
    spotKills: {},
    spotTotalKills: {},
    spotBossCleared: {},
    spotBossKills: {},
    bossDropStreak: {},
    stats: {
      totalKills: 0,
      totalBossKills: 0,
      totalEnhances: 0,
    },
    lastSaveTimestamp: Date.now(),
  };
}

export function freshCombo(lastCastSeq: SequenceKey = 'A'): ComboRuntime {
  return {
    seqKey: null,
    stepIndex: -1,
    chainCount: 0,
    lastCastSeq,
    lastCastStep: -1,
    lastCastTime: 0,
  };
}

export function createInitialRuntime(): RuntimeState {
  return {
    sessionStarted: false,
    simSpeed: 1.0,
    playerHp: 320,
    playerRes: 100,
    playerBuffs: { spdBonus: 0, spdTimer: 0 },
    skillCooldowns: {},
    combo: freshCombo(),
    playerAttackTimer: 0,
    pendingCast: null,
    playerAnim: {
      state: 'idle',
      timer: 0,
      hitFlash: 0,
      dodgeOffset: 0,
      echoTimer: 0,
      afterimages: [],
      hitStop: 0,
    },
    enemies: [],
    isBossFight: false,
    spawnDelay: 0,
    vfx: [],
    floatingTexts: [],
    screenShake: 0,
    activeTab: 'character',
    questJournalTab: 'main',
    questJournalZone: 'all',
    questRailCollapsed: false,
    skillFilter: 'all',
    logFilter: 'all',
    logExpanded: false,
    spiritBubbleTimer: null,
    logs: [],
  };
}

export let gameState: GameState = createDefaultState();
export const runtime: RuntimeState = createInitialRuntime();

export function replaceGameState(next: GameState): void {
  gameState = next;
}

export function getSkillExpForNextLevel(skillLv: number): number {
  return Math.floor(125 * Math.pow(skillLv, 1.6) + skillLv * 45);
}

export function getExpForNextLevel(level: number): number {
  return Math.floor(135 * Math.pow(level, 1.72) + level * 60);
}

export function getClassSpentSp(classId: ClassId = gameState.classId): number {
  const cls = CLASSES_CONFIG[classId];
  if (!cls) return 0;
  let spent = 0;
  cls.skills.forEach((sk) => {
    const rank = Math.min(SKILL_MAX_RANK, Math.max(0, gameState.skillLevels[sk.id] || 0));
    spent += getSkillTotalSpent(rank);
    if (gameState.flowUnlocks && gameState.flowUnlocks[sk.id]) {
      spent += FLOW_SP_COST;
    }
  });
  const pMap = gameState.passives || {};
  SHARED_PASSIVES_CONFIG.forEach((p) => {
    const r = Math.min(p.maxRank, Math.max(0, pMap[p.id] || 0));
    spent += getPassiveTotalSpent(r, p);
  });
  (CLASS_PASSIVES_CONFIG[classId] || []).forEach((p) => {
    const r = Math.min(p.maxRank, Math.max(0, pMap[p.id] || 0));
    spent += getPassiveTotalSpent(r, p);
  });
  return spent;
}

export function getAvailableSp(classId: ClassId = gameState.classId): number {
  return Math.max(0, (gameState.totalSp || 0) - getClassSpentSp(classId));
}

export function syncAvailableSp(): number {
  gameState.sp = getAvailableSp();
  return gameState.sp;
}

export function computeGearItemStats(itemObj: GearInstance | null | undefined): GearStatsMap {
  if (!itemObj) return {};
  const tpl = GEAR_CATALOG[itemObj.templateId];
  if (!tpl) return {};
  const lv = itemObj.enhanceLevel || 0;
  const result: GearStatsMap = {};
  (Object.entries(tpl.base) as Array<[keyof GearStatsMap, number | undefined]>).forEach(([statKey, baseVal]) => {
    if (baseVal === undefined) return;
    const scaleVal = tpl.scale[statKey] || 0;
    result[statKey] = baseVal + scaleVal * lv;
  });
  return result;
}

let cachedStatsSig = '';
let cachedStats: PlayerStats | null = null;

function buildStatsSignature(): string {
  const spdBonus = runtime.playerBuffs.spdTimer > 0 ? runtime.playerBuffs.spdBonus : 0;
  let sig = `${gameState.classId}|${gameState.level}|${gameState.specMode}|${spdBonus}|`;
  const eq = gameState.equipped;
  for (const k of Object.keys(eq) as Array<keyof typeof eq>) {
    const it = eq[k];
    if (it) sig += `${k}:${it.templateId}:${it.enhanceLevel},`;
  }
  sig += '|';
  const pm = gameState.passives || {};
  for (const k of Object.keys(pm)) {
    const v = pm[k];
    if (v) sig += `${k}:${v},`;
  }
  const pb = gameState.permanentBonuses;
  if (pb) {
    sig += `|pb:${pb.ap},${pb.aap},${pb.dp},${pb.hp},${pb.acc},${pb.eva},${pb.crit},${pb.spd}`;
  }
  return sig;
}

export function calculatePlayerStats(): PlayerStats {
  const sig = buildStatsSignature();
  if (cachedStats && sig === cachedStatsSig) {
    return cachedStats;
  }

  const cls = CLASSES_CONFIG[gameState.classId];
  const lvOffset = Math.max(0, gameState.level - 1);
  const totals: PlayerStats = {
    ap: cls.baseStats.ap + cls.growth.ap * lvOffset,
    aap: cls.baseStats.aap + cls.growth.aap * lvOffset,
    dp: cls.baseStats.dp + cls.growth.dp * lvOffset,
    hp: cls.baseStats.hp + cls.growth.hp * lvOffset,
    res: cls.baseStats.res,
    acc: cls.baseStats.acc + cls.growth.acc * lvOffset,
    eva: cls.baseStats.eva + cls.growth.eva * lvOffset,
    crit: cls.baseStats.crit,
    spd: cls.baseStats.spd + (runtime.playerBuffs.spdTimer > 0 ? runtime.playerBuffs.spdBonus : 0),
    hpRegen: 0.03,
    gs: 0,
  };

  for (const [slot, itemObj] of Object.entries(gameState.equipped)) {
    if (!itemObj) continue;
    if (slot === 'awakening' && gameState.level < 56) continue;
    const gStats = computeGearItemStats(itemObj);
    for (const [k, v] of Object.entries(gStats)) {
      if (v === undefined) continue;
      if (k in totals) {
        (totals as unknown as Record<string, number>)[k] += v;
      }
    }
  }

  const pb = gameState.permanentBonuses;
  if (pb) {
    totals.ap += pb.ap || 0;
    totals.aap += pb.aap || 0;
    totals.dp += pb.dp || 0;
    totals.hp += pb.hp || 0;
    totals.acc += pb.acc || 0;
    totals.eva += pb.eva || 0;
    totals.crit += pb.crit || 0;
    totals.spd += pb.spd || 0;
  }

  const pMap = gameState.passives || {};
  let apPctBonus = 0;
  let aapPctBonus = 0;
  [...SHARED_PASSIVES_CONFIG, ...(CLASS_PASSIVES_CONFIG[gameState.classId] || [])].forEach((p) => {
    const r = Math.min(p.maxRank, Math.max(0, pMap[p.id] || 0));
    if (r <= 0) return;
    for (const [k, val] of Object.entries(p.perRank)) {
      if (k === 'apPct') apPctBonus += val * r;
      else if (k === 'aapPct') aapPctBonus += val * r;
      else if (k in totals) {
        (totals as unknown as Record<string, number>)[k] += val * r;
      }
    }
  });

  if (apPctBonus > 0) totals.ap *= 1 + apPctBonus;
  if (aapPctBonus > 0) totals.aap *= 1 + aapPctBonus;
  if (gameState.level >= 56 && gameState.specMode === 'succession') {
    totals.ap *= 1.12;
    totals.acc *= 1.15;
  }
  if (gameState.level >= 56 && gameState.specMode === 'awakening') {
    totals.aap *= 1.12;
  }

  totals.ap = Math.round(totals.ap);
  totals.aap = Math.round(totals.aap);
  totals.dp = Math.round(totals.dp);
  totals.hp = Math.round(totals.hp);
  totals.acc = Math.round(totals.acc);
  totals.eva = Math.round(totals.eva);
  totals.crit = Math.min(0.85, totals.crit);
  totals.spd = Math.min(1.5, totals.spd);
  totals.gs = Math.round((totals.ap + totals.aap) / 2 + totals.dp);

  cachedStatsSig = sig;
  cachedStats = totals;
  return totals;
}

export function curTerr(): TerritoryConfig {
  return TERRITORIES_CONFIG[gameState.territoryIndex] || TERRITORIES_CONFIG[0];
}

export function curSpotCfg(): SpotConfig {
  const t = curTerr();
  return t.spots[gameState.spotIndex] || t.spots[0];
}

export function spotBossReady(): boolean {
  return (gameState.spotKills[curSpotCfg().id] || 0) >= SPOT_BOSS_KILLS;
}

export function clearedSpotCount(tid: string): number {
  return terrById(tid).spots.filter((s) => gameState.spotBossCleared[s.id]).length;
}

export function territoryBossUnlocked(tid: string): boolean {
  return clearedSpotCount(tid) >= terrById(tid).spots.length;
}

export function isSpotUnlocked(spotId: string, tIdx?: number, sIdx?: number): boolean {
  let terrIndex = tIdx;
  let spotIndex = sIdx;
  if (terrIndex === undefined || spotIndex === undefined) {
    TERRITORIES_CONFIG.some((t, ti) => {
      const si = t.spots.findIndex((s) => s.id === spotId);
      if (si !== -1) {
        terrIndex = ti;
        spotIndex = si;
        return true;
      }
      return false;
    });
  }
  if (terrIndex === undefined || terrIndex < 0) return false;
  if (terrIndex >= gameState.unlockedTerritories) return false;
  if (spotIndex === 0) return true;
  return !!gameState.unlockedSpots[spotId];
}

export function getSelectedEnhanceItem(): GearInstance | null {
  const sel = gameState.enhanceSelection;
  if (!sel) return gameState.equipped.mainhand;
  if (sel.source === 'equipped') {
    const slotKey = sel.key as keyof GameState['equipped'];
    return gameState.equipped[slotKey] || gameState.equipped.mainhand;
  }
  return gameState.inventory.find((i) => i.uid === sel.key) || gameState.equipped.mainhand;
}

const SPIRIT_STAGE_NAMES = [
  'Stage I: Infant Shadow',
  'Stage II: Jagged Phantom',
  'Stage III: Horned Sovereign',
  'Stage IV: Awakened Monarch',
] as const;

export function getBlackSpiritStageIndex(): number {
  if (gameState.level >= 56 && gameState.specMode !== 'none') return 3;
  if (gameState.level >= 35 || gameState.unlockedTerritories >= 3) return 2;
  if (gameState.level >= 15 || gameState.unlockedTerritories >= 2) return 1;
  return 0;
}

export function getBlackSpiritStageName(): string {
  return SPIRIT_STAGE_NAMES[getBlackSpiritStageIndex()] || SPIRIT_STAGE_NAMES[0];
}
