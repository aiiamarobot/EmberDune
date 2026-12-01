export type ClassId = 'warrior' | 'wizard' | 'ninja' | 'striker' | 'archer';
export type SpecMode = 'none' | 'awakening' | 'succession';
export type SequenceKey = 'A' | 'B' | 'C' | 'awakening';
export type TabId = 'character' | 'inventory' | 'worldmap' | 'skills' | 'quests';
export type QuestJournalTab = 'main' | 'side' | 'bonuses';
export type SkillFilter = 'all' | 'awakening' | 'A' | 'B' | 'C' | 'passives';
export type LogCategory = 'combat' | 'loot' | 'enhance';
export type LogFilter = 'all' | LogCategory;
export type ToastKind = 'info' | 'success' | 'boss' | 'error';
export type EnemyRole = 'skirmisher' | 'bruiser' | 'charger' | 'archer' | 'caster';
export type EnemyProjKind = 'arrow' | 'bullet' | 'bolt' | 'cannon' | 'orb';
export type SideQuestKind = 'trial' | 'repeatable';
export type SideQuestObjectiveType =
  | 'kills_in_territory'
  | 'kills_in_spot'
  | 'spot_bosses'
  | 'terr_bosses'
  | 'enhances'
  | 'total_kills';

export type GearSlot =
  | 'mainhand'
  | 'subhand'
  | 'awakening'
  | 'helmet'
  | 'armor'
  | 'gloves'
  | 'shoes'
  | 'ring'
  | 'necklace';

export type GearTier = 'common' | 'green' | 'blue' | 'boss';

export type GearStatsMap = {
  ap?: number;
  aap?: number;
  dp?: number;
  hp?: number;
  acc?: number;
  eva?: number;
  crit?: number;
  spd?: number;
};

export interface GearTemplate {
  id: string;
  name: string;
  slot: GearSlot;
  tier: GearTier;
  isBoss: boolean;
  base: GearStatsMap;
  scale: GearStatsMap;
  sell: number;
}

export interface GearInstance {
  uid: string;
  templateId: string;
  enhanceLevel: number;
}

export interface EnhanceLevelConfig {
  lv: number;
  label: string;
  baseChance: number;
  fsGain: number;
  stones: number;
  silver: number;
  mem: number;
}

export interface SkillEffectExtras {
  bonusCrit?: number;
  healPct?: number;
  buffSpd?: number;
  buffSpdDur?: number;
  dpShred?: number;
  dpShredDur?: number;
}

export interface FlowConfig extends SkillEffectExtras {
  id: string;
  name: string;
  extraMult: number;
  aoe: boolean;
  desc: string;
}

export interface SkillConfig extends SkillEffectExtras {
  id: string;
  seqKey: SequenceKey;
  step: number;
  unlockLv: number;
  name: string;
  mult: number;
  cd: number;
  aoe: boolean;
  vfx: string;
  isAwakening: boolean;
  desc: string;
  flow: FlowConfig;
  useAap?: boolean;
  twistKind?: 'awakening' | 'succession';
}

export interface SequenceConfig {
  key: SequenceKey;
  name: string;
  subtitle: string;
  isAwakening: boolean;
  skills: SkillConfig[];
}

export interface ClassBaseStats {
  ap: number;
  aap: number;
  dp: number;
  hp: number;
  res: number;
  acc: number;
  eva: number;
  crit: number;
  spd: number;
}

export interface ClassGrowthStats {
  ap: number;
  aap: number;
  dp: number;
  hp: number;
  acc: number;
  eva: number;
}

export interface ClassConfig {
  id: ClassId;
  name: string;
  role: string;
  resourceName: string;
  awakeningWeaponName: string;
  color: string;
  accentHex: string;
  baseStats: ClassBaseStats;
  growth: ClassGrowthStats;
  description: string;
  sequences: Record<SequenceKey, SequenceConfig>;
  skills: SkillConfig[];
}

export interface PassiveConfig {
  id: string;
  name: string;
  maxRank: number;
  costBase: number;
  costStep: number;
  perRank: Record<string, number>;
  desc: string;
}

export interface SpotBossConfig {
  name: string;
  hp: number;
  ap: number;
  dp: number;
  eva: number;
  acc: number;
  silver: number;
  exp: number;
  sp: number;
  bs: number;
}

export interface SpotEnemyDef {
  name: string;
  role: EnemyRole;
  arch: string;
  color?: string;
  accent?: string;
  projKind?: EnemyProjKind;
}

export interface SpotConfig {
  id: string;
  name: string;
  mobNames: string[];
  mobDefs: SpotEnemyDef[];
  lv: number;
  hp: number;
  ap: number;
  dp: number;
  eva: number;
  acc: number;
  silver: number;
  exp: number;
  trashName: string;
  trashVal: number;
  drops: string[];
  sb: SpotBossConfig;
}

export interface TerritoryBossConfig {
  name: string;
  hp: number;
  ap: number;
  dp: number;
  eva: number;
  acc: number;
  silver: number;
  exp: number;
  sp: number;
  bars: number;
  drops: string[];
}

export interface TerritoryConfig {
  id: string;
  name: string;
  theme: string;
  recGS: number;
  desc: string;
  boss: TerritoryBossConfig;
  spots: SpotConfig[];
}

export interface PermanentBonuses {
  ap: number;
  aap: number;
  dp: number;
  hp: number;
  acc: number;
  eva: number;
  crit: number;
  spd: number;
}

export interface QuestReward {
  silver: number;
  exp?: number;
  skillExp?: number;
  bsW?: number;
  bsA?: number;
  mem?: number;
  sp: number;
  failstacks?: number;
  gearId?: string;
  gearEnhance?: number;
  permStats?: Partial<PermanentBonuses>;
}

export interface QuestConfig {
  id: string;
  act: number;
  actTitle: string;
  territoryId: string;
  spotId?: string;
  lore?: string;
  title: string;
  desc: string;
  target: number;
  progress: () => number;
  reward: QuestReward;
  unlockSpotId?: string;
  unlockTerritoryIdx?: number;
}

export interface SideQuestConfig {
  id: string;
  territoryId: string;
  spotId?: string;
  kind: SideQuestKind;
  giver: string;
  title: string;
  desc: string;
  lore: string;
  objectiveType: SideQuestObjectiveType;
  objectiveTargetId?: string;
  target: number;
  unlockReq: {
    minTerritoryIdx?: number;
    spotId?: string;
    minQuestIndex?: number;
  };
  reward: QuestReward;
}

export interface PlayerStats {
  ap: number;
  aap: number;
  dp: number;
  hp: number;
  res: number;
  acc: number;
  eva: number;
  crit: number;
  spd: number;
  hpRegen: number;
  gs: number;
}

export interface CurrenciesState {
  silver: number;
  blackStoneWeapon: number;
  blackStoneArmor: number;
  memoryFragments: number;
  failstacks: number;
}

export interface TrashLootState {
  count: number;
  value: number;
}

export interface EnhanceSelection {
  source: 'equipped' | 'inventory';
  key: string;
}

export interface GameStats {
  totalKills: number;
  totalBossKills: number;
  totalEnhances: number;
}

export interface GameState {
  hasChosenClass: boolean;
  classId: ClassId;
  level: number;
  exp: number;
  skillLevel: number;
  skillExp: number;
  totalSp: number;
  sp: number;
  specMode: SpecMode;
  skillLevels: Record<string, number>;
  flowUnlocks: Record<string, boolean>;
  passives: Record<string, number>;
  questSchemaVersion?: number;
  questIndex: number;
  unlockedSpots: Record<string, boolean>;
  sideQuestProgress: Record<string, number>;
  sideQuestCompletions: Record<string, number>;
  trackedSideQuestId: string | null;
  permanentBonuses: PermanentBonuses;
  currencies: CurrenciesState;
  trashLoot: TrashLootState;
  autoSellTrash: boolean;
  equipped: Record<GearSlot, GearInstance | null>;
  inventory: GearInstance[];
  enhanceSelection: EnhanceSelection;
  territoryIndex: number;
  spotIndex: number;
  unlockedTerritories: number;
  regionKills: Record<string, number>;
  bossKills: Record<string, number>;
  spotKills: Record<string, number>;
  spotTotalKills: Record<string, number>;
  spotBossCleared: Record<string, boolean>;
  spotBossKills: Record<string, number>;
  bossDropStreak: Record<string, number>;
  stats: GameStats;
  lastSaveTimestamp: number;
}

export interface ComboRuntime {
  seqKey: SequenceKey | null;
  stepIndex: number;
  chainCount: number;
  lastCastSeq: SequenceKey;
  lastCastStep: number;
  lastCastTime: number;
}

export interface EnemyEntity {
  id: string;
  name: string;
  isBoss: boolean;
  isElite?: boolean;
  maxHp: number;
  hp: number;
  ap: number;
  dp: number;
  eva: number;
  acc: number;
  x: number;
  y: number;
  attackTimer: number;
  attackInterval: number;
  hitFlash: number;
  animPhase: number;
  scale: number;
  color: string;
  dpShred?: number;
  dpShredTimer?: number;
  isSpotBoss?: boolean;
  bars?: number;
  barNow?: number;
  barMax?: number;
  rage?: boolean;
  spotIdx?: number;
  tid?: string;
}

export interface VfxItem {
  type: string;
  x: number;
  y: number;
  color: string;
  timer: number;
  duration: number;
  seed: number;
}

export interface FloatingTextItem {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

export interface LogEntry {
  time: string;
  message: string;
  category: LogCategory;
}

export type CastTier = 'opener' | 'combo' | 'finisher' | 'awakening';

export interface PendingSkillCast {
  skill: SkillConfig;
  effSkill: SkillConfig;
  comboStep: number;
  classId: ClassId;
  poseKind: HeroPoseKind;
  totalWindup: number;
  remainingWindup: number;
  tier: CastTier;
  accentHex: string;
  hasFlow: boolean;
  useAap: boolean;
  isAoe: boolean;
  totalMult: number;
  baseCrit: number;
  dpShred: number;
  dpShredDur: number;
  healPct: number;
  buffSpd: number;
  buffSpdDur: number;
}

export interface RuntimeState {
  sessionStarted: boolean;
  simSpeed: number;
  playerHp: number;
  playerRes: number;
  playerBuffs: { spdBonus: number; spdTimer: number };
  skillCooldowns: Record<string, number>;
  combo: ComboRuntime;
  playerAttackTimer: number;
  pendingCast: PendingSkillCast | null;
  playerAnim: {
    state: string;
    timer: number;
    hitFlash: number;
    dodgeOffset: number;
    echoTimer: number;
    afterimages: Array<{ dx: number; dy: number; alpha: number; ap: number }>;
    hitStop: number;
  };
  enemies: EnemyEntity[];
  isBossFight: boolean;
  spawnDelay: number;
  vfx: VfxItem[];
  floatingTexts: FloatingTextItem[];
  screenShake: number;
  activeTab: TabId;
  questJournalTab: QuestJournalTab;
  questJournalZone: string;
  questRailCollapsed: boolean;
  skillFilter: SkillFilter;
  logFilter: LogFilter;
  logExpanded: boolean;
  spiritBubbleTimer: number | null;
  logs: LogEntry[];
}

export interface OfflineReport {
  seconds: number;
  spotName: string;
  kills: number;
  earnedSilver: number;
  earnedExp: number;
  levelsGained: number;
  earnedSkillExp: number;
  skillLevelsGained: number;
  earnedSp: number;
  earnedBsW: number;
  earnedBsA: number;
  earnedMem: number;
  droppedItems: string[];
  extraDroppedCount: number;
}

export type HeroPoseKind =
  | 'idle'
  // Warrior
  | 'cleave'
  | 'cross'
  | 'shield_bash'
  | 'overhead_slam'
  | 'whirlwind'
  // Wizard
  | 'cast_bolt'
  | 'sky_call'
  | 'ground_eruption'
  | 'sanctuary'
  // Ninja
  | 'twin_slash'
  | 'throw'
  | 'vanish_drop'
  | 'iaijutsu_draw'
  // Striker
  | 'straight_punch'
  | 'uppercut_kick'
  | 'beast_lunge'
  | 'earth_breaker'
  // Archer
  | 'quick_shot'
  | 'evasive_fan'
  | 'sky_volley'
  | 'solar_full_draw';

export interface RoamPlayer {
  x: number;
  y: number;
  vx: number;
  vy: number;
  moveSpeed: number;
  face: 1 | -1;
  state: 'wander' | 'approach' | 'fight' | 'collect' | 'dead';
  targetId: string | null;
  pickTarget: RoamPickup | null;
  wp: { x: number; y: number } | null;
  wait: number;
  phase: number;
  atkCd: number;
  atkT: number;
  atkDur: number;
  poseKind: HeroPoseKind;
  isSkillRelease: boolean;
  castReleaseT: number;
  castReleaseDur: number;
  castReleaseColor: string;
  castReleaseTier: CastTier;
  dodgeT: number;
  recoilT: number;
  hitFlash: number;
  afterimages: Array<{
    x: number;
    y: number;
    face: 1 | -1;
    a: number;
    phase: number;
    color: string;
    poseKind?: HeroPoseKind;
    atkProgress?: number;
    isSkillRelease?: boolean;
  }>;
  stepPrev: number;
}

export interface RoamEnemy extends EnemyEntity {
  gid: number;
  homeX: number;
  homeY: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  state: 'idle' | 'aggro' | 'attack' | 'dead';
  deadT: number;
  phase: number;
  atkT: number;
  atkCd: number;
  atkInt: number;
  windup: number;
  tele: number;
  variant: number;
  bsv?: number;
  role?: EnemyRole;
  arch?: string;
  accentColor?: string;
  moveSpeed?: number;
  engageRange?: number;
  projKind?: EnemyProjKind;
}

export interface RoamGroup {
  id: number;
  x: number;
  y: number;
  r: number;
  mobs: RoamEnemy[];
  respawn: number;
}

export interface RoamPickup {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  age: number;
  kind: 'silver' | 'trash' | 'bsW' | 'bsA' | 'mem' | 'gear';
  amount: number;
  tplId?: string;
  magnet: number;
  bob: number;
  done: boolean;
}

export interface VfxCastTarget {
  x: number;
  y: number;
}

export interface VfxCastContext {
  type: string;
  color: string;
  skillId?: string;
  skillName?: string;
  castTier?: CastTier;
  classId?: ClassId;
  isAoe?: boolean;
  useAap?: boolean;
  hasFlow?: boolean;
  twistKind?: 'awakening' | 'succession';
  chainCount?: number;
  step?: number;
  hadCrit?: boolean;
  targetX?: number;
  targetY?: number;
  targets?: VfxCastTarget[];
}

export interface VfxParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  coreColor?: string;
  t: number;
  dur: number;
  gravity: number;
  kind: 'pixel' | 'ember' | 'shard' | 'smoke' | 'spark' | 'ring';
}

export interface RoamVfx {
  type: string;
  skillId?: string;
  skillName?: string;
  castTier?: CastTier;
  classId?: ClassId;
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  targets?: VfxCastTarget[];
  color: string;
  accentColor?: string;
  t: number;
  dur: number;
  seed: number;
  dir: number;
  fromX?: number;
  fromY?: number;
  isAoe?: boolean;
  useAap?: boolean;
  hasFlow?: boolean;
  twistKind?: 'awakening' | 'succession';
  chainCount?: number;
  step?: number;
  hadCrit?: boolean;
}

export interface RoamDmg {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  t: number;
  dur: number;
}

export interface RoamSkillCallout {
  x: number;
  y: number;
  text: string;
  color: string;
  borderColor: string;
  tier: CastTier;
  t: number;
  dur: number;
}

export interface RoamProj {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  crit?: boolean;
  color: string;
  t: number;
  dur: number;
  r: number;
  fromBoss?: boolean;
  kind?: EnemyProjKind;
}

export interface RoamBossState {
  kind: 'spot' | 'terr';
  mob: RoamEnemy;
  spotIdx: number;
  tid: string;
  riftT: number;
  introT: number;
}
