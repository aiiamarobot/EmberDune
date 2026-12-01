import type {
  CastTier,
  ClassId,
  EnhanceLevelConfig,
  GearInstance,
  HeroPoseKind,
  LogCategory,
  OfflineReport,
  RoamEnemy,
  SkillConfig,
  TerritoryConfig,
  ToastKind,
} from '../types/game';

export interface EmberEventMap {
  'combat:attack': {
    skill: SkillConfig | null;
    isCrit: boolean;
    vfxType: string;
    primary?: RoamEnemy | null;
    hadCrit?: boolean;
  };
  'combat:tick': { dt: number };
  'skill:windup': {
    skill: SkillConfig;
    classId: ClassId;
    poseKind: HeroPoseKind;
    duration: number;
    tier: CastTier;
    color: string;
  };
  'skill:cast': {
    skill: SkillConfig;
    hasFlow: boolean;
    chainCount: number;
    classId: ClassId;
  };
  'vfx:spawned': {
    type: string;
    x: number;
    y: number;
    color: string;
  };
  'enemy:defeated': {
    enemy: RoamEnemy;
    silver?: number;
    exp?: number;
    isBoss?: boolean;
  };
  'enemy:attack': {
    enemy: RoamEnemy;
    damage: number;
    dodged: boolean;
  };
  'boss:spawned': {
    boss: { name: string };
    territory: TerritoryConfig;
    spotBoss?: boolean;
  };
  'player:levelUp': {
    level: number;
  };
  'enhance:result': {
    success: boolean;
    item: GearInstance;
    levelCfg: EnhanceLevelConfig;
  };
  'toast:shown': {
    message: string;
    type: ToastKind;
  };
  'log:added': {
    message: string;
    category: LogCategory;
  };
  'offline:report': OfflineReport;
  'ui:refresh': undefined;
  'save:vaultChanged': {
    reason: string;
  };
  'dev:workbenchToggle': {
    open?: boolean;
  };
}

type Listener<T> = (payload: T) => void;

class EventBus {
  private listeners = new Map<keyof EmberEventMap, Set<Listener<any>>>();

  on<K extends keyof EmberEventMap>(event: K, fn: Listener<EmberEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  emit<K extends keyof EmberEventMap>(event: K, payload: EmberEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`EmberEvents handler error for ${String(event)}:`, err);
      }
    }
  }
}

export const EmberEvents = new EventBus();
