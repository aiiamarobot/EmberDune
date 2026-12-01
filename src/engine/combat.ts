import { EmberEvents } from '../core/events';
import { SPOT_BOSS_KILLS, formatNum } from '../core/utils';
import {
  CLASSES_CONFIG,
  FLOW_COMBO_MULTS,
  getEffectiveSkill,
} from '../data/classes';
import {
  ENHANCEMENT_LEVELS,
  GEAR_CATALOG,
  WEAPON_SLOTS,
  getEnhanceLabel,
} from '../data/gear';
import {
  MAIN_QUESTLINE,
  SIDE_QUESTS,
  SIDE_QUEST_MAP,
  formatPermStatsList,
  isSideQuestCompletedOnce,
  isSideQuestReady,
  isSideQuestUnlocked,
} from '../data/quests';
import {
  TERRITORIES_CONFIG,
  terrById,
} from '../data/world';
import { saveGame } from '../state/persistence';
import {
  calculatePlayerStats,
  createGearInstance,
  curSpotCfg,
  curTerr,
  freshCombo,
  gameState,
  getExpForNextLevel,
  getSelectedEnhanceItem,
  getSkillExpForNextLevel,
  runtime,
  syncAvailableSp,
  territoryBossUnlocked,
} from '../state/store';
import type {
  CastTier,
  ClassConfig,
  EnemyEntity,
  HeroPoseKind,
  PlayerStats,
  QuestReward,
  RoamEnemy,
  SequenceKey,
  SideQuestObjectiveType,
  SkillConfig,
  TerritoryConfig,
  VfxCastContext,
  VfxCastTarget,
} from '../types/game';

export interface CombatDamageResult {
  primary: RoamEnemy | null;
  targets?: VfxCastTarget[];
  hadCrit: boolean;
  kills: number;
}

export interface CombatWorldBridge {
  isPlayerDead(): boolean;
  hasLiveTargets(): boolean;
  beginSkillWindup(opts: {
    skillId: string;
    skillName: string;
    vfxType: string;
    duration: number;
    tier: CastTier;
    twistKind?: 'awakening' | 'succession';
    color: string;
  }): HeroPoseKind;
  cancelSkillWindup(): void;
  dealDamageToEnemies(
    mult: number,
    isCritRoll: number,
    isAoe: boolean,
    opts?: {
      useAap?: boolean;
      dpShred?: number;
      dpShredDur?: number;
      vfxType?: string;
      skillId?: string;
      isSkill?: boolean;
    },
  ): CombatDamageResult;
  triggerVfx(typeOrCtx: string | VfxCastContext, color?: string): void;
  spawnFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    size?: number,
  ): void;
  onPlayerLevelUp(): void;
  getPlayerScreenPos(): { x: number; y: number };
}

let worldBridge: CombatWorldBridge = {
  isPlayerDead: () => false,
  hasLiveTargets: () => false,
  beginSkillWindup: () => 'cleave',
  cancelSkillWindup: () => {},
  dealDamageToEnemies: () => ({ primary: null, hadCrit: false, kills: 0 }),
  triggerVfx: () => {},
  spawnFloatingText: () => {},
  onPlayerLevelUp: () => {},
  getPlayerScreenPos: () => ({ x: 0, y: 0 }),
};

export function registerCombatWorldBridge(bridge: CombatWorldBridge): void {
  worldBridge = bridge;
}

export function recordSideQuestProgress(
  objectiveType: SideQuestObjectiveType,
  amount: number,
  targetId?: string,
): void {
  if (amount <= 0) return;
  for (const sq of SIDE_QUESTS) {
    if (sq.objectiveType !== objectiveType) continue;
    if (sq.objectiveTargetId && sq.objectiveTargetId !== targetId) continue;
    if (!isSideQuestUnlocked(sq) || isSideQuestCompletedOnce(sq)) continue;

    const prev = gameState.sideQuestProgress[sq.id] || 0;
    if (prev >= sq.target) continue;
    const next = Math.min(sq.target, prev + amount);
    gameState.sideQuestProgress[sq.id] = next;
    if (prev < sq.target && next >= sq.target) {
      EmberEvents.emit('toast:shown', {
        message: `Side Quest Ready: ${sq.title}! Open Quests (J) or click Claim.`,
        type: 'success',
      });
    }
  }
}

export function registerKills(n: number): void {
  const t = curTerr();
  const s = curSpotCfg();
  const prev = gameState.spotKills[s.id] || 0;
  gameState.regionKills[t.id] = (gameState.regionKills[t.id] || 0) + n;
  gameState.spotKills[s.id] = Math.min(SPOT_BOSS_KILLS, prev + n);
  gameState.spotTotalKills[s.id] = (gameState.spotTotalKills[s.id] || 0) + n;

  recordSideQuestProgress('kills_in_territory', n, t.id);
  recordSideQuestProgress('kills_in_spot', n, s.id);
  recordSideQuestProgress('total_kills', n);

  if (prev < SPOT_BOSS_KILLS && prev + n >= SPOT_BOSS_KILLS) {
    EmberEvents.emit('toast:shown', {
      message: `${s.name} Boss unlocked (${s.sb.name})! Open World Map or press the Boss button.`,
      type: 'boss',
    });
    EmberEvents.emit('log:added', {
      message: `${s.name} Boss unlocked: ${s.sb.name} (${SPOT_BOSS_KILLS}/${SPOT_BOSS_KILLS} kills).`,
      category: 'combat',
    });
  }
}

export function spotBossRewards(enemy: EnemyEntity, territory: TerritoryConfig): void {
  const spotIdx = enemy.spotIdx ?? gameState.spotIndex;
  const spot = territory.spots[spotIdx];
  if (!spot) return;

  const firstClear = !gameState.spotBossCleared[spot.id];
  gameState.spotBossCleared[spot.id] = true;
  gameState.spotBossKills[spot.id] = (gameState.spotBossKills[spot.id] || 0) + 1;
  const sb = spot.sb;

  gameState.currencies.silver += sb.silver;
  gameState.currencies.blackStoneWeapon += sb.bs;
  gameState.currencies.blackStoneArmor += sb.bs;
  gameState.totalSp += sb.sp;
  syncAvailableSp();
  grantPlayerExp(sb.exp);
  grantSkillExp(Math.round(sb.exp * 0.9));
  gameState.stats.totalBossKills += 1;
  recordSideQuestProgress('spot_bosses', 1, territory.id);

  if (spot.drops.length && Math.random() < 0.45 && gameState.inventory.length < 60) {
    const tid = spot.drops[Math.floor(Math.random() * spot.drops.length)];
    if (GEAR_CATALOG[tid]) {
      gameState.inventory.push(createGearInstance(tid, 0));
      EmberEvents.emit('log:added', {
        message: `${enemy.name} dropped ${GEAR_CATALOG[tid].name}!`,
        category: 'loot',
      });
    }
  }

  EmberEvents.emit('toast:shown', {
    message: `${enemy.name} slain! +${formatNum(sb.silver)} Silver, +${sb.sp} SP, +${sb.bs} Black Stones`,
    type: 'boss',
  });
  EmberEvents.emit('log:added', {
    message: `Spot Boss defeated: ${enemy.name} (+${formatNum(sb.silver)} Silver, +${sb.sp} SP).`,
    category: 'combat',
  });

  if (firstClear && territoryBossUnlocked(territory.id)) {
    EmberEvents.emit('toast:shown', {
      message: `All 3 spots cleared in ${territory.name}! Territory Boss (${territory.boss.name}) unlocked!`,
      type: 'boss',
    });
    EmberEvents.emit('log:added', {
      message: `Territory Boss unlocked: ${territory.boss.name} in ${territory.name}.`,
      category: 'combat',
    });
  }
}

export function handleEnemyDefeated(enemy: EnemyEntity): void {
  const territory = enemy.tid ? terrById(enemy.tid) : curTerr();
  const tIdx = Math.max(0, TERRITORIES_CONFIG.indexOf(territory));

  if (enemy.isBoss && enemy.isSpotBoss) {
    spotBossRewards(enemy, territory);
    runtime.isBossFight = false;
    EmberEvents.emit('enemy:defeated', {
      enemy: enemy as RoamEnemy,
      silver: territory.spots[enemy.spotIdx ?? gameState.spotIndex]?.sb.silver || 0,
      exp: territory.spots[enemy.spotIdx ?? gameState.spotIndex]?.sb.exp || 0,
      isBoss: true,
    });
    EmberEvents.emit('ui:refresh', undefined);
    saveGame(true);
    return;
  }

  if (enemy.isBoss) {
    gameState.bossKills[territory.id] = (gameState.bossKills[territory.id] || 0) + 1;
    gameState.stats.totalBossKills += 1;
    const silverGain = territory.boss.silver;
    gameState.currencies.silver += silverGain;
    gameState.currencies.memoryFragments += 3;
    gameState.currencies.blackStoneWeapon += 2;
    gameState.currencies.blackStoneArmor += 2;
    gameState.totalSp += territory.boss.sp;
    syncAvailableSp();

    grantPlayerExp(territory.boss.exp);
    grantSkillExp(Math.round(territory.boss.exp * 0.9));

    const st = gameState.bossDropStreak[territory.id] || 0;
    const dropChance = Math.min(1, 0.2 * (st + 1));
    if (territory.boss.drops.length && Math.random() < dropChance && gameState.inventory.length < 60) {
      gameState.bossDropStreak[territory.id] = 0;
      const dropTplId = territory.boss.drops[Math.floor(Math.random() * territory.boss.drops.length)];
      if (GEAR_CATALOG[dropTplId]) {
        gameState.inventory.push(createGearInstance(dropTplId, 0));
        EmberEvents.emit('toast:shown', {
          message: `BOSS DROP! Obtained ${GEAR_CATALOG[dropTplId].name}!`,
          type: 'boss',
        });
        EmberEvents.emit('log:added', {
          message: `${territory.boss.name} dropped legendary Boss Gear: ${GEAR_CATALOG[dropTplId].name}!`,
          category: 'loot',
        });
      }
    } else {
      gameState.bossDropStreak[territory.id] = Math.min(4, st + 1);
      EmberEvents.emit('log:added', {
        message: `${territory.boss.name} did not drop Boss Gear (next chance: ${Math.round(Math.min(1, 0.2 * (gameState.bossDropStreak[territory.id] + 1)) * 100)}%).`,
        category: 'loot',
      });
    }

    recordSideQuestProgress('terr_bosses', 1, territory.id);

    const activeMq = MAIN_QUESTLINE[gameState.questIndex];
    if (
      activeMq &&
      activeMq.unlockTerritoryIdx === tIdx + 1 &&
      activeMq.progress() >= activeMq.target
    ) {
      EmberEvents.emit('toast:shown', {
        message: `Main Quest Ready: Claim "${activeMq.title}" to unlock ${TERRITORIES_CONFIG[tIdx + 1].name}!`,
        type: 'success',
      });
    }

    EmberEvents.emit('log:added', {
      message: `Slain Boss ${territory.boss.name}: +${formatNum(silverGain)} Silver, +3 Mem Frags, +${territory.boss.sp} SP.`,
      category: 'combat',
    });
    runtime.isBossFight = false;

    EmberEvents.emit('enemy:defeated', {
      enemy: enemy as RoamEnemy,
      silver: silverGain,
      exp: territory.boss.exp,
      isBoss: true,
    });
    EmberEvents.emit('ui:refresh', undefined);
    saveGame(true);
    return;
  }

  // Regular / Elite enemy
  const spot = curSpotCfg();
  const eliteMult = enemy.isElite ?? enemy.scale > 1.18 ? 1.8 : 1.0;

  registerKills(1);
  gameState.stats.totalKills += 1;

  const silverDrop = Math.round(spot.silver * eliteMult * (0.9 + Math.random() * 0.25));
  gameState.currencies.silver += silverDrop;

  const expDrop = Math.round(spot.exp * eliteMult);
  grantPlayerExp(expDrop);
  grantSkillExp(Math.round(expDrop * 0.85));

  if (gameState.autoSellTrash) {
    gameState.currencies.silver += Math.round(spot.trashVal * eliteMult);
  } else {
    gameState.trashLoot.count += 1;
    gameState.trashLoot.value += Math.round(spot.trashVal * eliteMult);
  }

  if (Math.random() < 0.08 * eliteMult) {
    gameState.currencies.blackStoneWeapon += 1;
  }
  if (Math.random() < 0.08 * eliteMult) {
    gameState.currencies.blackStoneArmor += 1;
  }
  if (Math.random() < 0.025 * eliteMult) {
    gameState.currencies.memoryFragments += 1;
  }

  if (Math.random() < 0.012 * eliteMult && gameState.inventory.length < 60 && spot.drops.length > 0) {
    const dropTplId = spot.drops[Math.floor(Math.random() * spot.drops.length)];
    if (GEAR_CATALOG[dropTplId]) {
      gameState.inventory.push(createGearInstance(dropTplId, 0));
      EmberEvents.emit('toast:shown', {
        message: `Looted ${GEAR_CATALOG[dropTplId].name}!`,
        type: 'success',
      });
      EmberEvents.emit('log:added', {
        message: `Dropped equipment: ${GEAR_CATALOG[dropTplId].name}.`,
        category: 'loot',
      });
    }
  }

  EmberEvents.emit('enemy:defeated', {
    enemy: enemy as RoamEnemy,
    silver: silverDrop,
    exp: expDrop,
    isBoss: false,
  });
}

export function grantPlayerExp(amount: number): void {
  gameState.exp += amount;
  let leveledUp = false;
  let levelsGained = 0;

  while (gameState.exp >= getExpForNextLevel(gameState.level)) {
    gameState.exp -= getExpForNextLevel(gameState.level);
    gameState.level += 1;
    gameState.totalSp += 1;
    leveledUp = true;
    levelsGained += 1;
  }

  if (leveledUp) {
    syncAvailableSp();
    const newStats = calculatePlayerStats();
    runtime.playerHp = newStats.hp;
    runtime.screenShake = Math.max(runtime.screenShake, 0.25);

    const pos = worldBridge.getPlayerScreenPos();
    worldBridge.spawnFloatingText(pos.x, pos.y - 24, `LEVEL ${gameState.level}!`, '#fbbf24', 18);
    worldBridge.onPlayerLevelUp();

    EmberEvents.emit('player:levelUp', { level: gameState.level });
    EmberEvents.emit('toast:shown', {
      message: `Level Up! Lv. ${gameState.level} (+${levelsGained} SP)`,
      type: 'success',
    });
    EmberEvents.emit('log:added', {
      message: `Reached Character Level ${gameState.level}! (+${levelsGained} SP)`,
      category: 'combat',
    });

    if (gameState.level >= 56 && gameState.specMode === 'none') {
      EmberEvents.emit('toast:shown', {
        message: 'Lv. 56 Reached! Choose Awakening or Succession in the Skills window!',
        type: 'boss',
      });
    }
    EmberEvents.emit('ui:refresh', undefined);
  }
}

export function grantSkillExp(amount: number): void {
  gameState.skillExp += amount;
  let gained = 0;
  while (gameState.skillExp >= getSkillExpForNextLevel(gameState.skillLevel)) {
    gameState.skillExp -= getSkillExpForNextLevel(gameState.skillLevel);
    gameState.skillLevel += 1;
    gameState.totalSp += 2;
    gained += 2;
  }
  if (gained > 0) {
    syncAvailableSp();
    EmberEvents.emit('log:added', {
      message: `Skill Mastery Lv. ${gameState.skillLevel}! (+${gained} SP)`,
      category: 'combat',
    });
  }
}

export function getCombatSequencePriority(): SequenceKey[] {
  const isAwk = gameState.level >= 56 && gameState.specMode === 'awakening';
  if (isAwk) return ['awakening', 'A', 'B', 'C'];
  return ['A', 'B', 'C'];
}

export function isSkillReadyToCast(sk: SkillConfig): boolean {
  if (!sk) return false;
  if (sk.isAwakening && (gameState.level < 56 || gameState.specMode !== 'awakening')) return false;
  if (gameState.level < sk.unlockLv) return false;
  if ((gameState.skillLevels[sk.id] || 0) <= 0) return false;
  return (runtime.skillCooldowns[sk.id] || 0) <= 0;
}

function resolveSkillWindup(
  effSk: SkillConfig,
  comboStep: number,
  spd: number,
): { duration: number; tier: CastTier } {
  let tier: CastTier = 'opener';
  let base = 0.25;
  if (effSk.isAwakening || effSk.twistKind === 'awakening') {
    tier = 'awakening';
    base = 0.56;
  } else if (comboStep >= 3 || effSk.twistKind === 'succession') {
    tier = 'finisher';
    base = 0.44;
  } else if (comboStep === 2 || effSk.aoe) {
    tier = 'combo';
    base = 0.34;
  }

  const minFloor =
    tier === 'awakening'
      ? 0.26
      : tier === 'finisher'
        ? 0.21
        : tier === 'combo'
          ? 0.17
          : 0.14;
  const duration = Math.max(minFloor, base / (1 + Math.max(0, spd) * 0.75));
  return { duration, tier };
}

export function executeSkillCast(
  sk: SkillConfig,
  comboStep: number,
  cls: ClassConfig,
  pStats: PlayerStats,
): void {
  const rank = gameState.skillLevels[sk.id] || 1;
  const effSk = getEffectiveSkill(sk, gameState.classId, gameState.specMode, gameState.level);
  const rankMult = 1 + (rank - 1) * 0.14;
  const hasFlow = !!gameState.flowUnlocks[sk.id];
  const chainBonus = FLOW_COMBO_MULTS[Math.min(3, comboStep)] || 1.0;

  const totalMult = (effSk.mult + (hasFlow ? sk.flow.extraMult : 0)) * rankMult * chainBonus;
  const baseCrit = pStats.crit + (effSk.bonusCrit || 0) + (hasFlow && sk.flow.bonusCrit ? sk.flow.bonusCrit : 0);
  const isAoe = !!(effSk.aoe || (hasFlow && sk.flow.aoe));
  const useAap = !!effSk.useAap || sk.isAwakening;
  const dpShred = effSk.dpShred || (hasFlow && sk.flow.dpShred ? sk.flow.dpShred : 0);
  const dpShredDur = effSk.dpShredDur || (hasFlow && sk.flow.dpShredDur ? sk.flow.dpShredDur : 0);
  const healPct = (effSk.healPct || 0) + (hasFlow && sk.flow.healPct ? sk.flow.healPct : 0);
  const buffSpd = Math.max(effSk.buffSpd || 0, hasFlow && sk.flow.buffSpd ? sk.flow.buffSpd : 0);
  const buffSpdDur = Math.max(effSk.buffSpdDur || 0, hasFlow && sk.flow.buffSpdDur ? sk.flow.buffSpdDur : 0);

  const { duration, tier } = resolveSkillWindup(effSk, comboStep, pStats.spd);
  const vfxType = effSk.vfx || 'slash';
  const vfxColor = effSk.useAap || effSk.isAwakening ? '#fbbf24' : cls.accentHex;
  const poseKind = worldBridge.beginSkillWindup({
    skillId: sk.id,
    skillName: effSk.name,
    vfxType,
    duration,
    tier,
    twistKind: effSk.twistKind,
    color: vfxColor,
  });

  runtime.skillCooldowns[sk.id] = sk.cd;
  runtime.combo.seqKey = sk.seqKey;
  runtime.combo.stepIndex = comboStep;
  runtime.combo.chainCount = comboStep + 1;
  runtime.combo.lastCastSeq = sk.seqKey;
  runtime.combo.lastCastStep = comboStep;
  runtime.combo.lastCastTime = Date.now();

  runtime.pendingCast = {
    skill: sk,
    effSkill: effSk,
    comboStep,
    classId: gameState.classId,
    poseKind,
    totalWindup: duration,
    remainingWindup: duration,
    tier,
    accentHex: vfxColor,
    hasFlow,
    useAap,
    isAoe,
    totalMult,
    baseCrit,
    dpShred,
    dpShredDur,
    healPct,
    buffSpd,
    buffSpdDur,
  };

  runtime.playerAnim.state = 'windup';
  runtime.playerAnim.timer = duration;

  EmberEvents.emit('skill:windup', {
    skill: effSk,
    classId: gameState.classId,
    poseKind,
    duration,
    tier,
    color: vfxColor,
  });
}

function commitPendingSkillCast(pStats: PlayerStats): void {
  const cast = runtime.pendingCast;
  if (!cast) return;
  runtime.pendingCast = null;

  const { skill: sk, effSkill: effSk, comboStep } = cast;

  if (cast.healPct > 0) {
    const healAmt = Math.round(pStats.hp * cast.healPct);
    runtime.playerHp = Math.min(pStats.hp, runtime.playerHp + healAmt);
    const pos = worldBridge.getPlayerScreenPos();
    worldBridge.spawnFloatingText(pos.x, pos.y - 10, `+${healAmt}`, '#34d399', 14);
  }

  if (cast.buffSpd > 0 && cast.buffSpdDur > 0) {
    runtime.playerBuffs.spdBonus = Math.max(runtime.playerBuffs.spdBonus, cast.buffSpd);
    runtime.playerBuffs.spdTimer = Math.max(runtime.playerBuffs.spdTimer, cast.buffSpdDur);
  }

  if (cast.classId === 'striker' && sk.seqKey === 'awakening') {
    runtime.playerAnim.echoTimer = Math.max(runtime.playerAnim.echoTimer, 2.2);
  }

  runtime.playerAnim.state = 'attack';
  runtime.playerAnim.timer =
    cast.tier === 'awakening'
      ? 0.56
      : cast.tier === 'finisher'
        ? 0.48
        : cast.tier === 'combo'
          ? 0.42
          : 0.36;

  const vfxType = effSk.vfx || 'slash';
  const vfxColor = cast.accentHex;

  const res = worldBridge.dealDamageToEnemies(cast.totalMult, cast.baseCrit, cast.isAoe, {
    useAap: cast.useAap,
    dpShred: cast.dpShred,
    dpShredDur: cast.dpShredDur,
    vfxType,
    skillId: sk.id,
    isSkill: true,
  });

  worldBridge.triggerVfx({
    type: vfxType,
    color: vfxColor,
    skillId: sk.id,
    skillName: effSk.name,
    castTier: cast.tier,
    classId: cast.classId,
    isAoe: cast.isAoe,
    useAap: cast.useAap,
    hasFlow: cast.hasFlow,
    twistKind: effSk.twistKind,
    chainCount: runtime.combo.chainCount,
    step: sk.step,
    hadCrit: res.hadCrit,
    targetX: res.primary ? res.primary.x : undefined,
    targetY: res.primary ? res.primary.y : undefined,
    targets: res.targets,
  });

  if (cast.tier === 'awakening') {
    runtime.playerAnim.hitStop = Math.max(runtime.playerAnim.hitStop, res.hadCrit ? 0.052 : 0.036);
    runtime.screenShake = Math.max(runtime.screenShake, res.hadCrit ? 0.42 : 0.28);
  } else if (cast.tier === 'finisher' || (res.hadCrit && comboStep >= 2)) {
    runtime.playerAnim.hitStop = Math.max(runtime.playerAnim.hitStop, res.hadCrit ? 0.044 : 0.026);
    runtime.screenShake = Math.max(runtime.screenShake, res.hadCrit ? 0.28 : 0.16);
  }

  EmberEvents.emit('skill:cast', {
    skill: effSk,
    hasFlow: cast.hasFlow,
    chainCount: runtime.combo.chainCount,
    classId: cast.classId,
  });

  EmberEvents.emit('combat:attack', {
    skill: effSk,
    isCrit: res.hadCrit,
    vfxType,
    primary: res.primary,
    hadCrit: res.hadCrit,
  });

  runtime.playerAttackTimer = Math.max(0.24, 0.44 / (1 + pStats.spd));
}

export function runCombatStep(dt: number): void {
  const cls = CLASSES_CONFIG[gameState.classId];
  const pStats = calculatePlayerStats();

  if (runtime.playerBuffs.spdTimer > 0) {
    runtime.playerBuffs.spdTimer = Math.max(0, runtime.playerBuffs.spdTimer - dt);
    if (runtime.playerBuffs.spdTimer <= 0) {
      runtime.playerBuffs.spdBonus = 0;
    }
  }

  if (runtime.playerAnim.hitFlash > 0) {
    runtime.playerAnim.hitFlash = Math.max(0, runtime.playerAnim.hitFlash - dt);
  }
  if (runtime.playerAnim.timer > 0) {
    runtime.playerAnim.timer = Math.max(0, runtime.playerAnim.timer - dt);
    if (runtime.playerAnim.timer <= 0 && !runtime.pendingCast) {
      runtime.playerAnim.state = 'idle';
    }
  }
  if (runtime.playerAnim.echoTimer > 0) {
    runtime.playerAnim.echoTimer = Math.max(0, runtime.playerAnim.echoTimer - dt);
  }
  if (runtime.playerAnim.hitStop > 0) {
    runtime.playerAnim.hitStop = Math.max(0, runtime.playerAnim.hitStop - dt);
  }

  const cdRate = 1 + pStats.spd * 0.35;
  for (const skId of Object.keys(runtime.skillCooldowns)) {
    if (runtime.skillCooldowns[skId] > 0) {
      runtime.skillCooldowns[skId] = Math.max(0, runtime.skillCooldowns[skId] - dt * cdRate);
    }
  }

  if (worldBridge.isPlayerDead()) {
    if (runtime.pendingCast) {
      runtime.pendingCast = null;
      worldBridge.cancelSkillWindup();
    }
    return;
  }

  // Passive HP regen
  if (runtime.playerHp < pStats.hp) {
    runtime.playerHp = Math.min(pStats.hp, runtime.playerHp + pStats.hp * pStats.hpRegen * dt);
  }

  // Finish active skill wind-up before releasing damage & VFX
  if (runtime.pendingCast) {
    runtime.pendingCast.remainingWindup -= dt;
    if (runtime.pendingCast.remainingWindup <= 0) {
      commitPendingSkillCast(pStats);
    }
    return;
  }

  runtime.playerAttackTimer -= dt;
  if (runtime.playerAttackTimer > 0) return;

  if (!worldBridge.hasLiveTargets()) {
    runtime.playerAttackTimer = 0.15;
    return;
  }

  // Try continuing current combo sequence
  if (runtime.combo.seqKey) {
    const activeSeq = cls.sequences[runtime.combo.seqKey];
    const nextStep = runtime.combo.stepIndex + 1;
    if (activeSeq && nextStep < activeSeq.skills.length) {
      const nextSkill = activeSeq.skills[nextStep];
      if (isSkillReadyToCast(nextSkill)) {
        executeSkillCast(nextSkill, nextStep, cls, pStats);
        return;
      }
      const nextCd = runtime.skillCooldowns[nextSkill.id] || 0;
      const unlocked =
        (!nextSkill.isAwakening || (gameState.level >= 56 && gameState.specMode === 'awakening')) &&
        gameState.level >= nextSkill.unlockLv &&
        (gameState.skillLevels[nextSkill.id] || 0) > 0;
      if (unlocked && nextCd > 0 && nextCd <= 1.0) {
        // Brief hold to preserve 4-step chain
        runtime.playerAttackTimer = Math.min(0.22, nextCd);
        return;
      }
    }
    runtime.combo.seqKey = null;
    runtime.combo.stepIndex = -1;
    runtime.combo.chainCount = 0;
  }

  // Pick priority sequence opener
  const priority = getCombatSequencePriority();
  for (const seqKey of priority) {
    const seq = cls.sequences[seqKey];
    if (!seq) continue;
    const opener = seq.skills[0];
    if (opener && isSkillReadyToCast(opener)) {
      executeSkillCast(opener, 0, cls, pStats);
      return;
    }
  }

  // Basic attack fallback
  runtime.playerAnim.state = 'attack';
  runtime.playerAnim.timer = 0.22;
  const isWizard = gameState.classId === 'wizard';
  const vfxType = isWizard ? 'fireball' : 'slash';
  worldBridge.triggerVfx(vfxType, cls.accentHex);

  const res = worldBridge.dealDamageToEnemies(0.72, pStats.crit, isWizard, {
    useAap: false,
    vfxType,
  });

  EmberEvents.emit('combat:attack', {
    skill: null,
    isCrit: res.hadCrit,
    vfxType,
    primary: res.primary,
    hadCrit: res.hadCrit,
  });

  runtime.playerAttackTimer = Math.max(0.32, 0.72 / (1 + pStats.spd));
}

export function executeEnhancement(): void {
  const item = getSelectedEnhanceItem();
  if (!item) return;
  const tpl = GEAR_CATALOG[item.templateId];
  if (!tpl) return;

  if (item.enhanceLevel >= 20) {
    EmberEvents.emit('toast:shown', {
      message: 'This item is already at maximum +20 PEN!',
      type: 'info',
    });
    return;
  }

  const nextLv = item.enhanceLevel + 1;
  const lvCfg = ENHANCEMENT_LEVELS[nextLv];
  const isWeapon = WEAPON_SLOTS.has(tpl.slot);
  const stoneKey = isWeapon ? 'blackStoneWeapon' : 'blackStoneArmor';
  const stoneLabel = isWeapon ? 'Weapon Black Stone' : 'Armor Black Stone';

  if (gameState.currencies[stoneKey] < lvCfg.stones) {
    EmberEvents.emit('toast:shown', {
      message: `Need ${lvCfg.stones} ${stoneLabel}(s).`,
      type: 'error',
    });
    return;
  }
  if (gameState.currencies.silver < lvCfg.silver) {
    EmberEvents.emit('toast:shown', {
      message: `Need ${formatNum(lvCfg.silver)} Silver.`,
      type: 'error',
    });
    return;
  }
  if (gameState.currencies.memoryFragments < lvCfg.mem) {
    EmberEvents.emit('toast:shown', {
      message: `Need ${lvCfg.mem} Memory Fragment(s).`,
      type: 'error',
    });
    return;
  }

  gameState.currencies[stoneKey] -= lvCfg.stones;
  gameState.currencies.silver -= lvCfg.silver;
  gameState.currencies.memoryFragments -= lvCfg.mem;
  gameState.stats.totalEnhances += 1;
  recordSideQuestProgress('enhances', 1);

  const chance = Math.min(0.95, lvCfg.baseChance + gameState.currencies.failstacks * 0.015);
  const roll = Math.random();
  const success = roll < chance;

  if (success) {
    item.enhanceLevel = nextLv;
    gameState.currencies.failstacks = 0;
    EmberEvents.emit('toast:shown', {
      message: `SUCCESS! ${tpl.name} enhanced to ${getEnhanceLabel(nextLv)}!`,
      type: 'success',
    });
    EmberEvents.emit('log:added', {
      message: `Enhancement Succeeded: ${tpl.name} -> ${getEnhanceLabel(nextLv)}!`,
      category: 'enhance',
    });
  } else {
    gameState.currencies.failstacks += lvCfg.fsGain;
    let downgraded = false;
    if (item.enhanceLevel >= 16) {
      item.enhanceLevel = Math.max(15, item.enhanceLevel - 1);
      downgraded = true;
    }
    EmberEvents.emit('toast:shown', {
      message: `FAILED! +${lvCfg.fsGain} Failstacks.${downgraded ? ` Dropped to ${getEnhanceLabel(item.enhanceLevel)}.` : ''}`,
      type: 'error',
    });
    EmberEvents.emit('log:added', {
      message: `Enhancement Failed on ${tpl.name} (+${lvCfg.fsGain} FS).${downgraded ? ` Downgraded to ${getEnhanceLabel(item.enhanceLevel)}.` : ''}`,
      category: 'enhance',
    });
  }

  EmberEvents.emit('enhance:result', { success, item, levelCfg: lvCfg });
  EmberEvents.emit('ui:refresh', undefined);
  saveGame(true);
}

export function resetClassSkillsFree(): void {
  const cls = CLASSES_CONFIG[gameState.classId];
  cls.skills.forEach((sk) => {
    gameState.skillLevels[sk.id] = sk.seqKey === 'A' && sk.step === 0 ? 1 : 0;
    gameState.flowUnlocks[sk.id] = false;
    runtime.skillCooldowns[sk.id] = 0;
  });
  Object.keys(gameState.passives || {}).forEach((pid) => {
    gameState.passives[pid] = 0;
  });
  runtime.pendingCast = null;
  worldBridge.cancelSkillWindup();
  runtime.combo = freshCombo();
  syncAvailableSp();
  saveGame(true);
  EmberEvents.emit('ui:refresh', undefined);
  EmberEvents.emit('toast:shown', {
    message: `All ${cls.name} skills, flows, and passives refunded cleanly!`,
    type: 'info',
  });
}

function applyQuestRewardBundle(rw: QuestReward): string[] {
  const highlights: string[] = [];

  gameState.currencies.silver += rw.silver;
  if (rw.silver > 0) highlights.push(`+${formatNum(rw.silver)} Silver`);

  gameState.currencies.blackStoneWeapon += rw.bsW || 0;
  gameState.currencies.blackStoneArmor += rw.bsA || 0;
  gameState.currencies.memoryFragments += rw.mem || 0;
  gameState.currencies.failstacks += rw.failstacks || 0;
  if (rw.failstacks) highlights.push(`+${rw.failstacks} FS`);

  if (rw.sp > 0) {
    gameState.totalSp += rw.sp;
    syncAvailableSp();
    highlights.push(`+${rw.sp} SP`);
  }

  if (rw.exp && rw.exp > 0) {
    grantPlayerExp(rw.exp);
    highlights.push(`+${formatNum(rw.exp)} EXP`);
  }
  if (rw.skillExp && rw.skillExp > 0) {
    grantSkillExp(rw.skillExp);
  }

  if (rw.gearId && GEAR_CATALOG[rw.gearId]) {
    const item = createGearInstance(rw.gearId, rw.gearEnhance || 0);
    gameState.inventory.push(item);
    const enhLbl = rw.gearEnhance ? `${getEnhanceLabel(rw.gearEnhance)} ` : '';
    highlights.push(`${enhLbl}${GEAR_CATALOG[rw.gearId].name}`);
    EmberEvents.emit('log:added', {
      message: `Quest Gear Obtained: ${enhLbl}${GEAR_CATALOG[rw.gearId].name} (added to Bag).`,
      category: 'loot',
    });
  }

  if (rw.permStats) {
    const pb = gameState.permanentBonuses;
    if (rw.permStats.ap) pb.ap += rw.permStats.ap;
    if (rw.permStats.aap) pb.aap += rw.permStats.aap;
    if (rw.permStats.dp) pb.dp += rw.permStats.dp;
    if (rw.permStats.hp) pb.hp += rw.permStats.hp;
    if (rw.permStats.acc) pb.acc += rw.permStats.acc;
    if (rw.permStats.eva) pb.eva += rw.permStats.eva;
    if (rw.permStats.crit) pb.crit += rw.permStats.crit;
    if (rw.permStats.spd) pb.spd += rw.permStats.spd;

    const newStats = calculatePlayerStats();
    runtime.playerHp = Math.min(newStats.hp, runtime.playerHp + (rw.permStats.hp || 0));
    const permDesc = formatPermStatsList(rw.permStats);
    if (permDesc.length) {
      highlights.push(`Permanent ${permDesc.join(', ')}`);
    }
  }

  return highlights;
}

export function claimCurrentQuest(): void {
  const q = MAIN_QUESTLINE[gameState.questIndex];
  if (!q) return;
  if (q.progress() < q.target) {
    EmberEvents.emit('toast:shown', {
      message: 'Main Quest objective is not complete yet.',
      type: 'error',
    });
    return;
  }

  const highlights = applyQuestRewardBundle(q.reward);
  gameState.questIndex += 1;

  if (q.unlockSpotId) {
    gameState.unlockedSpots[q.unlockSpotId] = true;
    const unlockedSpot = TERRITORIES_CONFIG.flatMap((t) => t.spots).find((s) => s.id === q.unlockSpotId);
    if (unlockedSpot) {
      EmberEvents.emit('toast:shown', {
        message: `New Hunting Spot Unlocked: ${unlockedSpot.name}!`,
        type: 'boss',
      });
      EmberEvents.emit('log:added', {
        message: `Unlocked Hunting Spot: ${unlockedSpot.name}.`,
        category: 'combat',
      });
    }
  }

  if (q.unlockTerritoryIdx !== undefined) {
    const nextTerr = TERRITORIES_CONFIG[q.unlockTerritoryIdx];
    if (nextTerr) {
      gameState.unlockedTerritories = Math.max(
        gameState.unlockedTerritories,
        Math.min(TERRITORIES_CONFIG.length, q.unlockTerritoryIdx + 1),
      );
      if (nextTerr.spots[0]) {
        gameState.unlockedSpots[nextTerr.spots[0].id] = true;
      }
      EmberEvents.emit('toast:shown', {
        message: `New Territory Unlocked: ${nextTerr.name}!`,
        type: 'boss',
      });
      EmberEvents.emit('log:added', {
        message: `Unlocked Territory: ${nextTerr.name} (${nextTerr.spots[0]?.name || 'Base'}).`,
        category: 'combat',
      });
    }
  }

  EmberEvents.emit('toast:shown', {
    message: `Main Quest Claimed: ${q.title} (${highlights.slice(0, 3).join(' · ')})`,
    type: 'success',
  });
  EmberEvents.emit('log:added', {
    message: `Completed Main Quest: ${q.title} — ${highlights.join(', ')}.`,
    category: 'combat',
  });
  saveGame(true);
  EmberEvents.emit('ui:refresh', undefined);
}

export function claimSideQuest(sqId: string): void {
  const sq = SIDE_QUEST_MAP[sqId];
  if (!sq) return;
  if (!isSideQuestUnlocked(sq)) {
    EmberEvents.emit('toast:shown', {
      message: 'This Side Quest is still locked.',
      type: 'error',
    });
    return;
  }
  if (isSideQuestCompletedOnce(sq)) {
    EmberEvents.emit('toast:shown', {
      message: 'This Trial has already been completed.',
      type: 'info',
    });
    return;
  }
  if (!isSideQuestReady(sq)) {
    EmberEvents.emit('toast:shown', {
      message: 'Side Quest objective is not complete yet.',
      type: 'error',
    });
    return;
  }

  const highlights = applyQuestRewardBundle(sq.reward);
  gameState.sideQuestCompletions[sq.id] = (gameState.sideQuestCompletions[sq.id] || 0) + 1;

  if (sq.kind === 'repeatable') {
    gameState.sideQuestProgress[sq.id] = 0;
  } else {
    gameState.sideQuestProgress[sq.id] = sq.target;
    if (gameState.trackedSideQuestId === sq.id) {
      gameState.trackedSideQuestId = null;
    }
  }

  EmberEvents.emit('toast:shown', {
    message: `Side Quest Claimed: ${sq.title} (${highlights.slice(0, 3).join(' · ')})`,
    type: 'success',
  });
  EmberEvents.emit('log:added', {
    message: `Completed Side Quest: ${sq.title} — ${highlights.join(', ')}.`,
    category: 'combat',
  });
  saveGame(true);
  EmberEvents.emit('ui:refresh', undefined);
}
