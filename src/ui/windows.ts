import { EmberEvents } from '../core/events';
import { SPOT_BOSS_KILLS, escapeHtml, formatNum } from '../core/utils';
import {
  CLASS_PASSIVES_CONFIG,
  CLASSES_CONFIG,
  FLOW_REQ_RANK,
  FLOW_SP_COST,
  SHARED_PASSIVES_CONFIG,
  SKILL_MAX_RANK,
  SKILL_RANK_ROMAN,
  getEffectiveSkill,
  getPassiveUpgradeCost,
  getSkillUpgradeCost,
} from '../data/classes';
import {
  ENHANCEMENT_LEVELS,
  GEAR_CATALOG,
  SLOT_LABELS,
  SLOTS_ORDER,
  WEAPON_SLOTS,
  getEnhanceLabel,
} from '../data/gear';
import {
  MAIN_QUESTLINE,
  SIDE_QUESTS,
  formatPermStatsList,
  formatRewardTokens,
  getEffectiveTrackedSideQuest,
  getSideQuestProgress,
  getSpotUnlockHint,
  getTerritoryUnlockHint,
  isSideQuestCompletedOnce,
  isSideQuestReady,
  isSideQuestUnlocked,
} from '../data/quests';
import { TERRITORIES_CONFIG } from '../data/world';
import { EmberAudio, updateSoundButtonLabel } from '../engine/audio';
import {
  claimCurrentQuest,
  claimSideQuest,
  executeEnhancement,
  resetClassSkillsFree,
} from '../engine/combat';
import {
  drawStickmanCharacter,
  pxClassPreview,
  pxIcon,
  pxSkillIcon,
  pxSpirit,
} from '../engine/pixelArt';
import { ROAM } from '../engine/roam';
import {
  clearBackupDirectory,
  decodeSaveBase64,
  downloadSaveJsonFile,
  encodeSaveBase64,
  importSaveJson,
  mergeLoadedState,
  pickBackupDirectory,
  saveGame,
  writeJsonSnapshotToFolder,
} from '../state/persistence';
import {
  calculatePlayerStats,
  clearedSpotCount,
  computeGearItemStats,
  curSpotCfg,
  curTerr,
  freshCombo,
  gameState,
  getAvailableSp,
  getBlackSpiritStageIndex,
  getBlackSpiritStageName,
  getSelectedEnhanceItem,
  getSkillExpForNextLevel,
  isSpotUnlocked,
  runtime,
  spotBossReady,
  syncAvailableSp,
  territoryBossUnlocked,
} from '../state/store';
import type {
  ClassId,
  GearInstance,
  GearSlot,
  GearStatsMap,
  LogFilter,
  PassiveConfig,
  QuestJournalTab,
  SkillFilter,
  SpecMode,
  TabId,
} from '../types/game';
import {
  renderAdventureLog,
  showSpiritBubble,
  showToast,
  updateHudAndArenaOverlay,
  updateVaultStatusUI,
} from './hud';

let worldMapSelectedTerrIdx: number | null = null;
let windowsBound = false;

function getBackdropEl(): HTMLElement | null {
  return document.getElementById('cmd-drawer-backdrop');
}

export const EmberWin = {
  wins(): NodeListOf<HTMLElement> {
    return document.querySelectorAll<HTMLElement>('.cmd-pane');
  },

  el(name: TabId): HTMLElement | null {
    return document.querySelector<HTMLElement>(`.cmd-pane[data-win="${name}"]`);
  },

  isOpen(name: TabId): boolean {
    const bd = getBackdropEl();
    const el = this.el(name);
    return !!bd && !bd.hidden && !!el && !el.hidden;
  },

  isAnyOpen(): boolean {
    const bd = getBackdropEl();
    return !!bd && !bd.hidden;
  },

  open(name: TabId): void {
    const bd = getBackdropEl();
    const target = this.el(name);
    if (!bd || !target) return;

    const switchedPane = runtime.activeTab !== name || bd.hidden;
    runtime.activeTab = name;

    this.wins().forEach((pane) => {
      pane.hidden = pane !== target;
    });
    bd.hidden = false;

    if (switchedPane) {
      const body = bd.querySelector<HTMLElement>('.cmd-body');
      if (body) body.scrollTop = 0;
    }

    syncNavActiveStates();
    renderWindowByName(name);
  },

  close(name: TabId): void {
    if (this.isOpen(name)) {
      this.closeAll();
    }
  },

  toggle(name: TabId): void {
    if (this.isOpen(name)) this.closeAll();
    else this.open(name);
  },

  closeAll(): void {
    const bd = getBackdropEl();
    if (bd) bd.hidden = true;
    this.wins().forEach((pane) => {
      pane.hidden = true;
    });
    syncNavActiveStates();
  },

  initDrag(): void {
    // Centered single-panel command drawer replaces legacy multi-window dragging.
  },
};

function syncNavActiveStates(): void {
  const open = EmberWin.isAnyOpen();
  document.querySelectorAll<HTMLElement>('[data-tab-btn]').forEach((btn) => {
    const t = btn.dataset.tabBtn as TabId | undefined;
    btn.classList.toggle('is-on', open && t === runtime.activeTab);
  });
  document.querySelectorAll<HTMLElement>('[data-drawer-tab]').forEach((btn) => {
    const t = btn.dataset.drawerTab as TabId | undefined;
    const active = open && t === runtime.activeTab;
    btn.classList.toggle('is-on', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function formatStatsLine(stats: GearStatsMap): string {
  const parts: string[] = [];
  if (stats.ap) parts.push(`AP +${stats.ap}`);
  if (stats.aap) parts.push(`AAP +${stats.aap}`);
  if (stats.dp) parts.push(`DP +${stats.dp}`);
  if (stats.hp) parts.push(`HP +${stats.hp}`);
  if (stats.acc) parts.push(`ACC +${stats.acc}`);
  if (stats.eva) parts.push(`EVA +${stats.eva}`);
  if (stats.crit) parts.push(`Crit +${(stats.crit * 100).toFixed(1)}%`);
  if (stats.spd) parts.push(`Spd +${(stats.spd * 100).toFixed(1)}%`);
  return parts.join(' · ') || 'No bonuses';
}

export function renderCharacterTab(): void {
  const cls = CLASSES_CONFIG[gameState.classId];
  const pStats = calculatePlayerStats();

  const heroCvs = document.getElementById('char-hero-canvas') as HTMLCanvasElement | null;
  if (heroCvs) {
    const ctx = heroCvs.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, heroCvs.width, heroCvs.height);
      drawStickmanCharacter(ctx, heroCvs.width * 0.5, heroCvs.height - 10, {
        isPlayer: true,
        classId: gameState.classId,
        isAwakened: gameState.level >= 56 && gameState.specMode === 'awakening',
        isSuccession: gameState.level >= 56 && gameState.specMode === 'succession',
        scale: 1.35,
        phase: 0.4,
        attackProgress: 0,
        hitFlash: 0,
      });
    }
  }

  const spPreview = document.getElementById('char-spirit-preview');
  if (spPreview) {
    spPreview.innerHTML = `<img src="${pxSpirit(getBlackSpiritStageIndex() + 1)}" alt="Black Spirit" />`;
  }

  const titleEl = document.getElementById('char-class-title');
  const stageEl = document.getElementById('char-spirit-stage');
  const rotEl = document.getElementById('char-rotation-summary');
  if (titleEl) titleEl.textContent = `${cls.name} — Lv. ${gameState.level} · ${cls.role}`;
  if (stageEl) stageEl.textContent = `Black Spirit: ${getBlackSpiritStageName()}`;
  if (rotEl) {
    rotEl.textContent =
      gameState.level >= 56 && gameState.specMode === 'awakening'
        ? `Awakening (${cls.awakeningWeaponName}) · Priority Awakening -> A -> B -> C`
        : gameState.level >= 56 && gameState.specMode === 'succession'
          ? 'Succession · Prime Sequence A -> B -> C (+12% AP, +15% Acc)'
          : 'Pre-56 Combat · Sequence A -> B -> C';
  }

  const statsGrid = document.getElementById('char-stats-grid');
  if (statsGrid) {
    statsGrid.innerHTML = `
      <div class="obs-stat-cell"><span>Gear Score</span><span class="obs-gold tabular-nums">${pStats.gs}</span></div>
      <div class="obs-stat-cell"><span>Main AP</span><span class="tabular-nums">${pStats.ap}</span></div>
      <div class="obs-stat-cell"><span>Awakening AP</span><span class="tabular-nums">${pStats.aap}</span></div>
      <div class="obs-stat-cell"><span>Total DP</span><span class="tabular-nums">${pStats.dp}</span></div>
      <div class="obs-stat-cell"><span>Max HP</span><span class="tabular-nums">${formatNum(pStats.hp)}</span></div>
      <div class="obs-stat-cell"><span>Accuracy</span><span class="tabular-nums">${pStats.acc}</span></div>
      <div class="obs-stat-cell"><span>Evasion</span><span class="tabular-nums">${pStats.eva}</span></div>
      <div class="obs-stat-cell"><span>Crit Rate</span><span class="tabular-nums">${(pStats.crit * 100).toFixed(1)}%</span></div>
      <div class="obs-stat-cell"><span>Atk / Cast Spd</span><span class="tabular-nums">+${(pStats.spd * 100).toFixed(1)}%</span></div>
      <div class="obs-stat-cell"><span>HP Regen</span><span class="tabular-nums">${(pStats.hpRegen * 100).toFixed(1)}%/s</span></div>
    `;
  }

  const specPanel = document.getElementById('char-spec-panel');
  if (specPanel) {
    const unlocked56 = gameState.level >= 56;
    specPanel.innerHTML = `
      <div class="obs-muted" style="margin-bottom:10px">
        ${
          unlocked56
            ? 'Switch freely between Awakening and Succession anytime at Lv. 56+.'
            : `Reach Character Lv. 56 (currently Lv. ${gameState.level}) to unlock Awakening &amp; Succession.`
        }
      </div>
      <div class="hx-spec-grid">
        <button id="btn-choose-awk" class="hx-spec-btn ${gameState.specMode === 'awakening' ? 'is-awk' : ''}" type="button" ${unlocked56 ? '' : 'disabled'}>
          <div class="hx-spec-title is-awk">Awakening</div>
          <div class="obs-muted" style="margin-top:4px">+12% AAP, unlocks ${escapeHtml(cls.awakeningWeaponName)} Sequence &amp; Step 2 Twist.</div>
        </button>
        <button id="btn-choose-suc" class="hx-spec-btn ${gameState.specMode === 'succession' ? 'is-suc' : ''}" type="button" ${unlocked56 ? '' : 'disabled'}>
          <div class="hx-spec-title is-suc">Succession</div>
          <div class="obs-muted" style="margin-top:4px">+12% AP, +15% Acc, empowers Seq A/B/C into Prime skills.</div>
        </button>
      </div>
    `;
  }

  const loadoutGrid = document.getElementById('char-loadout-grid');
  if (loadoutGrid) {
    loadoutGrid.innerHTML = SLOTS_ORDER.map((slot) => {
      const item = gameState.equipped[slot];
      const lockedAwk = slot === 'awakening' && gameState.level < 56;
      if (!item) {
        return `
          <div class="hx-loadout-item" data-char-slot="${slot}">
            <div>
              <div class="obs-muted" style="font-size:10.5px">${SLOT_LABELS[slot]}</div>
              <div class="obs-muted">${lockedAwk ? 'Lv. 56 Lock' : 'Empty'}</div>
            </div>
          </div>`;
      }
      const tpl = GEAR_CATALOG[item.templateId];
      const enh = getEnhanceLabel(item.enhanceLevel);
      return `
        <div class="hx-loadout-item hx-t-${tpl.tier}" data-char-slot="${slot}" title="${escapeHtml(tpl.name)}">
          <img src="${pxIcon(tpl.id, tpl.tier)}" alt="" />
          <div style="min-width:0">
            <div class="obs-muted" style="font-size:10.5px">${SLOT_LABELS[slot]}${enh ? ` · <span class="obs-gold">${enh}</span>` : ''}</div>
            <div class="hx-iname">${escapeHtml(tpl.name)}</div>
          </div>
        </div>`;
    }).join('');
  }

  const chronGrid = document.getElementById('char-chronicle-grid');
  if (chronGrid) {
    const t = curTerr();
    const st = gameState.bossDropStreak[t.id] || 0;
    const dropPct = Math.round(Math.min(1, 0.2 * (st + 1)) * 100);
    const pb = gameState.permanentBonuses;
    const sideDone = Object.values(gameState.sideQuestCompletions || {}).reduce((a, b) => a + b, 0);
    chronGrid.innerHTML = `
      <div class="obs-stat-cell"><span>Total Kills</span><span class="tabular-nums">${formatNum(gameState.stats.totalKills)}</span></div>
      <div class="obs-stat-cell"><span>Bosses Slain</span><span class="tabular-nums">${formatNum(gameState.stats.totalBossKills)}</span></div>
      <div class="obs-stat-cell"><span>Main Story</span><span class="tabular-nums">${Math.min(gameState.questIndex, MAIN_QUESTLINE.length)} / ${MAIN_QUESTLINE.length}</span></div>
      <div class="obs-stat-cell"><span>Side Quests</span><span class="tabular-nums">${sideDone}</span></div>
      <div class="obs-stat-cell"><span>Quest AP / DP</span><span class="obs-gold tabular-nums">+${pb.ap} / +${pb.dp}</span></div>
      <div class="obs-stat-cell"><span>${escapeHtml(t.name)} Drop</span><span class="obs-gold tabular-nums">${dropPct}%</span></div>
    `;
  }
}

export function renderEnhancementAnvil(): void {
  const fsBadge = document.getElementById('anvil-fs-badge');
  const targetBox = document.getElementById('enhance-target-box');
  const previewBox = document.getElementById('anvil-preview-box');
  const enhBtn = document.getElementById('btn-enhance-now') as HTMLButtonElement | null;
  const maxNotice = document.getElementById('anvil-max-notice');
  if (!targetBox || !previewBox || !enhBtn || !maxNotice) return;

  if (fsBadge) fsBadge.textContent = `FS +${gameState.currencies.failstacks}`;

  const item = getSelectedEnhanceItem();
  if (!item) {
    targetBox.innerHTML = '<div class="obs-muted">Select any equipped or bag gear piece to enhance.</div>';
    previewBox.innerHTML = '';
    enhBtn.classList.add('hidden');
    maxNotice.classList.add('hidden');
    return;
  }

  const tpl = GEAR_CATALOG[item.templateId];
  const curEnh = getEnhanceLabel(item.enhanceLevel);
  const curStats = computeGearItemStats(item);

  targetBox.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px">
      <img src="${pxIcon(tpl.id, tpl.tier)}" style="width:38px;height:38px;image-rendering:pixelated;flex:none" alt="" />
      <div style="min-width:0;flex:1">
        <div class="obs-muted" style="font-size:11px">
          ${SLOT_LABELS[tpl.slot]}${tpl.isBoss ? ' · <span class="obs-ember">Boss Gear</span>' : ''}
        </div>
        <div class="hx-tname">${curEnh ? `[${curEnh}] ` : ''}${escapeHtml(tpl.name)}</div>
        <div class="obs-muted" style="margin-top:2px;font-size:11.5px">${formatStatsLine(curStats)}</div>
      </div>
    </div>
  `;

  if (item.enhanceLevel >= 20) {
    previewBox.innerHTML = '';
    enhBtn.classList.add('hidden');
    maxNotice.classList.remove('hidden');
    return;
  }

  enhBtn.classList.remove('hidden');
  maxNotice.classList.add('hidden');

  const nextLv = item.enhanceLevel + 1;
  const lvCfg = ENHANCEMENT_LEVELS[nextLv];
  const nextStats = computeGearItemStats({ ...item, enhanceLevel: nextLv });
  const isWeapon = WEAPON_SLOTS.has(tpl.slot);
  const stoneKey = isWeapon ? 'blackStoneWeapon' : 'blackStoneArmor';
  const stoneName = isWeapon ? 'Weapon Black Stone' : 'Armor Black Stone';
  const chance = Math.min(0.95, lvCfg.baseChance + gameState.currencies.failstacks * 0.015);
  const hasStone = gameState.currencies[stoneKey] >= lvCfg.stones;
  const hasSilver = gameState.currencies.silver >= lvCfg.silver;
  const hasMem = gameState.currencies.memoryFragments >= lvCfg.mem;

  previewBox.innerHTML = `
    <div class="hx-chance">
      <span class="hx-big tabular-nums">${(chance * 100).toFixed(1)}%</span>
      <div>
        <div>Next Rank: <strong class="obs-gold">${getEnhanceLabel(nextLv)} (+${nextLv})</strong></div>
        <div class="obs-muted" style="font-size:11.5px">Base ${(lvCfg.baseChance * 100).toFixed(0)}% + ${(gameState.currencies.failstacks * 1.5).toFixed(1)}% Failstacks · +${lvCfg.fsGain} FS on fail</div>
      </div>
    </div>
    ${
      item.enhanceLevel >= 16
        ? '<div class="obs-ember" style="font-size:12px">Warning: Failing at +16 or higher downgrades 1 rank.</div>'
        : ''
    }
    <div class="hx-cost-list">
      <div class="hx-cost">
        <span>${stoneName}</span>
        <span class="tabular-nums ${hasStone ? '' : 'obs-ember'}">${formatNum(gameState.currencies[stoneKey])} / ${lvCfg.stones}</span>
      </div>
      <div class="hx-cost">
        <span>Silver</span>
        <span class="tabular-nums ${hasSilver ? '' : 'obs-ember'}">${formatNum(gameState.currencies.silver)} / ${formatNum(lvCfg.silver)}</span>
      </div>
      ${
        lvCfg.mem > 0
          ? `<div class="hx-cost"><span>Memory Fragments</span><span class="tabular-nums ${hasMem ? '' : 'obs-ember'}">${formatNum(gameState.currencies.memoryFragments)} / ${lvCfg.mem}</span></div>`
          : ''
      }
    </div>
    <div class="hx-next">Next Stats: <strong>${formatStatsLine(nextStats)}</strong></div>
  `;

  enhBtn.disabled = !(hasStone && hasSilver && hasMem);
  enhBtn.textContent = `Enhance to ${getEnhanceLabel(nextLv)}`;
}

export function renderInventoryTab(): void {
  const eqGrid = document.getElementById('equipped-gear-grid');
  const bagGrid = document.getElementById('inventory-bag-grid');
  const bagCount = document.getElementById('bag-count-label');
  const trashCount = document.getElementById('trash-count-text');
  const trashVal = document.getElementById('trash-val-text');
  const sellTrashBtn = document.getElementById('btn-sell-trash') as HTMLButtonElement | null;
  const autoSellChk = document.getElementById('chk-auto-sell') as HTMLInputElement | null;

  if (eqGrid) {
    eqGrid.innerHTML = SLOTS_ORDER.map((slot) => {
      const item = gameState.equipped[slot];
      const isSelected =
        gameState.enhanceSelection?.source === 'equipped' &&
        gameState.enhanceSelection?.key === slot;
      if (!item) {
        return `
          <div class="hx-card hx-empty-slot ${isSelected ? 'hx-sel' : ''}">
            <div class="obs-muted" style="font-size:10.5px">${SLOT_LABELS[slot]}</div>
            <div class="obs-muted" style="font-size:11.5px">${slot === 'awakening' && gameState.level < 56 ? 'Unlocks Lv.56' : 'Empty Slot'}</div>
          </div>`;
      }
      const tpl = GEAR_CATALOG[item.templateId];
      const stats = computeGearItemStats(item);
      const enh = getEnhanceLabel(item.enhanceLevel);
      return `
        <div class="hx-card hx-t-${tpl.tier} ${isSelected ? 'hx-sel' : ''}" data-select-equipped="${slot}">
          <div class="obs-row-between">
            <span class="obs-muted" style="font-size:10.5px">${SLOT_LABELS[slot]}</span>
            ${enh ? `<span class="hx-enh tabular-nums">${enh}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <img src="${pxIcon(tpl.id, tpl.tier)}" style="width:24px;height:24px;image-rendering:pixelated;flex:none" alt="" />
            <div class="hx-iname">${escapeHtml(tpl.name)}</div>
          </div>
          <div class="obs-muted hx-stats" style="font-size:11px">${formatStatsLine(stats)}</div>
        </div>`;
    }).join('');
  }

  if (bagCount) bagCount.textContent = `${gameState.inventory.length} / 60`;
  if (trashCount) trashCount.textContent = formatNum(gameState.trashLoot.count);
  if (trashVal) trashVal.textContent = formatNum(gameState.trashLoot.value);
  if (sellTrashBtn) sellTrashBtn.disabled = gameState.trashLoot.count <= 0;
  if (autoSellChk) autoSellChk.checked = gameState.autoSellTrash;

  if (bagGrid) {
    if (!gameState.inventory.length) {
      bagGrid.innerHTML = '<div class="hx-empty">Your inventory bag is empty. Slay monsters and bosses for new gear.</div>';
    } else {
      bagGrid.innerHTML = gameState.inventory
        .map((item) => {
          const tpl = GEAR_CATALOG[item.templateId];
          if (!tpl) return '';
          const stats = computeGearItemStats(item);
          const enh = getEnhanceLabel(item.enhanceLevel);
          const isSelected =
            gameState.enhanceSelection?.source === 'inventory' &&
            gameState.enhanceSelection?.key === item.uid;
          return `
            <div class="hx-card hx-bagitem hx-t-${tpl.tier} ${isSelected ? 'hx-sel' : ''}">
              <div class="obs-row-between">
                <span class="obs-muted" style="font-size:10.5px">${SLOT_LABELS[tpl.slot]}</span>
                ${enh ? `<span class="hx-enh tabular-nums">${enh}</span>` : ''}
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                <img src="${pxIcon(tpl.id, tpl.tier)}" style="width:24px;height:24px;image-rendering:pixelated;flex:none" alt="" />
                <div class="hx-iname">${escapeHtml(tpl.name)}</div>
              </div>
              <div class="obs-muted hx-stats" style="font-size:11px">${formatStatsLine(stats)}</div>
              <div class="hx-acts">
                <button class="hx-sbtn is-go" data-equip-uid="${item.uid}" type="button">Equip</button>
                <button class="hx-sbtn" data-anvil-uid="${item.uid}" type="button">Anvil</button>
                <button class="hx-sbtn is-no" data-sell-uid="${item.uid}" type="button">Sell ${formatNum(tpl.sell)}</button>
              </div>
            </div>`;
        })
        .join('');
    }
  }

  renderEnhancementAnvil();
}

export function renderWorldMapTab(): void {
  const tabsRow = document.getElementById('territory-tabs-row');
  const terrHeader = document.getElementById('worldmap-terr-header');
  const riftBox = document.getElementById('worldmap-rift-box');
  const spotsGrid = document.getElementById('worldmap-spots-grid');
  if (!tabsRow || !terrHeader || !riftBox || !spotsGrid) return;

  if (worldMapSelectedTerrIdx === null || worldMapSelectedTerrIdx >= gameState.unlockedTerritories) {
    worldMapSelectedTerrIdx = gameState.territoryIndex;
  }

  const pStats = calculatePlayerStats();

  tabsRow.innerHTML = TERRITORIES_CONFIG.map((t, idx) => {
    const unlocked = idx < gameState.unlockedTerritories;
    const isSel = idx === worldMapSelectedTerrIdx;
    return `
      <button class="hx-terr-btn ${isSel ? 'is-on' : ''}" data-select-terr="${idx}" type="button" ${unlocked ? '' : 'disabled'}>
        <div class="hx-terr-name">${escapeHtml(t.name)}</div>
        <div class="obs-muted" style="font-size:11px;margin-top:2px">${unlocked ? `Rec GS ${t.recGS}` : escapeHtml(getTerritoryUnlockHint(idx))}</div>
      </button>`;
  }).join('');

  const t = TERRITORIES_CONFIG[worldMapSelectedTerrIdx] || curTerr();
  const st = gameState.bossDropStreak[t.id] || 0;
  const dropPct = Math.round(Math.min(1, 0.2 * (st + 1)) * 100);
  const clearedSpots = clearedSpotCount(t.id);
  const terrReady = territoryBossUnlocked(t.id);

  terrHeader.innerHTML = `
    <div class="obs-card-body">
      <div class="obs-row-between" style="flex-wrap:wrap;gap:8px">
        <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap">
          <strong class="obs-display" style="font-size:17px;color:var(--obs-gold-hi)">${escapeHtml(t.name)}</strong>
          <span class="obs-muted">Rec GS: <strong class="tabular-nums ${pStats.gs >= t.recGS ? 'obs-gold' : 'obs-ember'}">${t.recGS}</strong> (Yours: ${pStats.gs})</span>
        </div>
        <div class="obs-muted tabular-nums">Boss Kills: <strong style="color:var(--obs-ink)">${gameState.bossKills[t.id] || 0}</strong> · Boss Gear Drop: <strong class="obs-gold">${dropPct}%</strong></div>
      </div>
      <div class="obs-muted" style="margin-top:6px">${escapeHtml(t.desc)}</div>
    </div>
  `;

  const isHereTerr = gameState.territoryIndex === worldMapSelectedTerrIdx;
  const hasBoss = runtime.isBossFight || !!ROAM.getTelemetry().bossName;

  riftBox.innerHTML = `
    <div style="flex:1;min-width:0">
      <div class="obs-display" style="font-weight:700;font-size:13.5px;color:var(--obs-ember-hi)">Dark Rift Boss · ${escapeHtml(t.boss.name)}</div>
      <div class="obs-muted" style="margin-top:3px">Cleared Spot Bosses: <strong style="color:var(--obs-ink)" class="tabular-nums">${clearedSpots} / ${t.spots.length}</strong> · Drops: ${t.boss.drops.map((id) => escapeHtml(GEAR_CATALOG[id]?.name || id)).join(', ')}</div>
    </div>
    <button id="btn-summon-terr-boss-map" class="obs-boss is-inline" type="button" ${terrReady && !hasBoss ? '' : 'disabled'}>
      ${terrReady ? (isHereTerr ? `Summon ${escapeHtml(t.boss.name)}` : 'Travel & Summon') : `Clear ${t.spots.length - clearedSpots} More Spot(s)`}
    </button>
  `;

  spotsGrid.innerHTML = t.spots
    .map((sp, sIdx) => {
      const unlocked = isSpotUnlocked(sp.id, worldMapSelectedTerrIdx ?? 0, sIdx);
      const isActive = isHereTerr && gameState.spotIndex === sIdx;
      const kills = gameState.spotKills[sp.id] || 0;
      const ready = unlocked && kills >= SPOT_BOSS_KILLS;
      const cleared = !!gameState.spotBossCleared[sp.id];
      return `
        <div class="hx-spot-card ${isActive ? 'is-on' : ''} ${unlocked ? '' : 'is-locked'}">
          <div>
            <div class="obs-row-between" style="align-items:baseline">
              <strong class="obs-display" style="font-size:14.5px;color:var(--obs-gold-hi)">${escapeHtml(sp.name)}</strong>
              <span class="obs-muted tabular-nums" style="font-size:11.5px">Lv. ${sp.lv}</span>
            </div>
            ${
              unlocked
                ? `<div class="obs-muted tabular-nums" style="margin-top:5px;font-size:12px">HP ${formatNum(sp.hp)} · AP ${sp.ap} · DP ${sp.dp}</div>
                   <div class="obs-muted" style="margin-top:4px;font-size:11.5px">Drops: ${sp.drops.map((d) => escapeHtml(GEAR_CATALOG[d]?.name || d)).join(', ')}</div>`
                : `<div class="obs-ember" style="margin-top:6px;font-size:12px">${escapeHtml(getSpotUnlockHint(sp.id))}</div>
                   <div class="obs-muted" style="margin-top:4px;font-size:11.5px">Complete the Main Story chapter to open this hunting ground.</div>`
            }
          </div>

          <div class="hx-spot-boss">
            <div class="obs-row-between" style="font-size:12px">
              <span>Spot Boss: <strong>${escapeHtml(sp.sb.name)}</strong></span>
              <span class="tabular-nums">${unlocked ? `${Math.min(SPOT_BOSS_KILLS, kills)}/${SPOT_BOSS_KILLS}${cleared ? ' · <span class="obs-emerald">Cleared</span>' : ''}` : 'Locked'}</span>
            </div>
            <div class="obs-track"><div class="obs-fill" style="width:${unlocked ? Math.min(100, (kills / SPOT_BOSS_KILLS) * 100).toFixed(0) : 0}%"></div></div>
            <div style="display:flex;gap:8px;margin-top:4px">
              <button class="obs-btn is-sm" style="flex:1" data-travel-spot="${worldMapSelectedTerrIdx}:${sIdx}" type="button" ${!unlocked || isActive ? 'disabled' : ''}>
                ${!unlocked ? 'Locked' : isActive ? 'Farming Here' : 'Travel'}
              </button>
              <button class="obs-boss is-sm" style="flex:1" data-summon-spot="${worldMapSelectedTerrIdx}:${sIdx}" type="button" ${unlocked && ready && !hasBoss ? '' : 'disabled'}>
                ${!unlocked ? 'Locked' : ready ? 'Summon Boss' : `${SPOT_BOSS_KILLS - Math.min(SPOT_BOSS_KILLS, kills)} Left`}
              </button>
            </div>
          </div>
        </div>`;
    })
    .join('');
}

export function renderSkillsTab(): void {
  const cls = CLASSES_CONFIG[gameState.classId];
  const spAvail = getAvailableSp();
  const isAwkUnlocked = gameState.level >= 56 && gameState.specMode === 'awakening';

  const spHeader = document.getElementById('skills-sp-header');
  if (spHeader) {
    const specLabel =
      gameState.level >= 56
        ? gameState.specMode === 'none'
          ? 'Unchosen (Open Char)'
          : gameState.specMode === 'awakening'
            ? 'Awakening'
            : 'Succession'
        : 'Pre-56';
    spHeader.innerHTML = `
      <div class="st-sp-meta tabular-nums">
        <span>Available SP <strong class="obs-steel">${spAvail}</strong></span>
        <span class="hx-meta-dot">&middot;</span>
        <span>Total SP <strong>${gameState.totalSp}</strong></span>
        <span class="hx-meta-dot">&middot;</span>
        <span>Spec <strong class="obs-gold">${specLabel}</strong></span>
      </div>
      <button id="btn-reset-skills" class="obs-btn is-sm is-danger" type="button">Reset All SP (Free)</button>
    `;
  }

  const expCard = document.getElementById('skills-exp-card');
  if (expCard) {
    const nextSk = getSkillExpForNextLevel(gameState.skillLevel);
    const pct = Math.min(100, (gameState.skillExp / nextSk) * 100);
    expCard.innerHTML = `
      <strong style="font-size:13px">Skill Mastery Lv.${gameState.skillLevel}</strong>
      <div class="obs-track" style="flex:1 1 180px;height:6px"><div class="obs-fill is-steel" style="width:${pct.toFixed(1)}%"></div></div>
      <span class="obs-muted tabular-nums">${formatNum(gameState.skillExp)} / ${formatNum(nextSk)} (+2 SP/Lv)</span>
      <span class="obs-muted">Priority: <strong style="color:var(--obs-gold-hi)">${isAwkUnlocked ? 'Awk -> A -> B -> C' : 'A -> B -> C'}</strong></span>
    `;
  }

  const filterBar = document.getElementById('skills-filter-bar');
  if (filterBar) {
    const tabs: Array<{ key: SkillFilter; label: string; awk?: boolean }> = [
      { key: 'all', label: 'All Trees' },
      ...(isAwkUnlocked ? [{ key: 'awakening' as SkillFilter, label: 'Awakening', awk: true }] : []),
      { key: 'A', label: 'Sequence A' },
      { key: 'B', label: 'Sequence B' },
      { key: 'C', label: 'Sequence C' },
      { key: 'passives', label: 'Passives' },
    ];
    filterBar.innerHTML = tabs
      .map(
        (t) =>
          `<button class="obs-seg-btn ${t.awk ? 'is-awk' : ''} ${runtime.skillFilter === t.key ? 'is-on' : ''}" data-skill-filter="${t.key}" type="button">${t.label}</button>`,
      )
      .join('');
  }

  const container = document.getElementById('skills-sequences-container');
  if (!container) return;

  const seqKeys: Array<'awakening' | 'A' | 'B' | 'C'> = [];
  if (runtime.skillFilter === 'all') {
    if (isAwkUnlocked) seqKeys.push('awakening');
    seqKeys.push('A', 'B', 'C');
  } else if (
    runtime.skillFilter === 'awakening' ||
    runtime.skillFilter === 'A' ||
    runtime.skillFilter === 'B' ||
    runtime.skillFilter === 'C'
  ) {
    if (runtime.skillFilter !== 'awakening' || isAwkUnlocked) {
      seqKeys.push(runtime.skillFilter);
    }
  }

  let html = seqKeys
    .map((seqKey) => {
      const seq = cls.sequences[seqKey];
      if (!seq) return '';
      const prioLabel = seq.isAwakening ? 'Priority #1' : seqKey === 'A' ? 'Primary' : seqKey === 'B' ? 'Secondary' : 'Tertiary';
      return `
        <div class="st-seq ${seq.isAwakening ? 'is-awk' : ''}">
          <div class="st-seq-head">
            <div class="st-seq-title">
              <span class="st-tag">${seq.isAwakening ? 'Awakening' : `Seq ${seq.key}`}</span>
              <span>${escapeHtml(seq.name)}</span>
              <span class="obs-muted" style="font-family:var(--obs-body);font-weight:400;font-size:12px">${escapeHtml(seq.subtitle)}</span>
            </div>
            <div class="obs-muted" style="font-size:11.5px">${prioLabel}</div>
          </div>
          <div class="st-chain">
            ${seq.skills
              .map((rawSk, idx) => {
                const eff = getEffectiveSkill(rawSk, gameState.classId, gameState.specMode, gameState.level);
                const rank = gameState.skillLevels[rawSk.id] || 0;
                const learned = rank > 0;
                const lvOk = gameState.level >= rawSk.unlockLv && (!rawSk.isAwakening || isAwkUnlocked);
                const prevLearned = idx === 0 || (gameState.skillLevels[seq.skills[idx - 1].id] || 0) > 0;
                const cost = getSkillUpgradeCost(rank);
                const canUpgrade = lvOk && prevLearned && rank < SKILL_MAX_RANK && spAvail >= cost;
                const flowUnlocked = !!gameState.flowUnlocks[rawSk.id];
                const flowReady = rank >= FLOW_REQ_RANK;
                const canUnlockFlow = !flowUnlocked && flowReady && spAvail >= FLOW_SP_COST;
                const twistBadge = eff.twistKind
                  ? ` <span class="st-twist-txt ${eff.twistKind === 'awakening' ? 'obs-ember' : 'obs-steel'}">${eff.twistKind === 'awakening' ? 'AWK' : 'PRIME'}</span>`
                  : '';

                return `
                  <div class="st-col ${learned ? '' : 'is-locked-col'}">
                    <div class="st-node ${learned ? 'is-learned' : ''} ${lvOk ? '' : 'is-lvlocked'}">
                      <div class="st-node-top">
                        <span class="obs-muted" style="font-size:10.5px">Step ${idx + 1}</span>
                        <span class="tabular-nums ${lvOk ? 'obs-steel' : 'obs-ember'}" style="font-size:10.5px;font-weight:600">Lv.${rawSk.unlockLv}</span>
                      </div>
                      <div class="st-node-id">
                        <img src="${pxSkillIcon(rawSk.id, cls.accentHex)}" alt="" />
                        <div style="min-width:0">
                          <div class="st-node-name">${escapeHtml(eff.name)}${twistBadge}</div>
                          <div class="st-node-rank tabular-nums">Rank ${SKILL_RANK_ROMAN[rank] || 'Locked'} (${rank}/${SKILL_MAX_RANK})</div>
                        </div>
                      </div>
                      <div class="st-node-stats tabular-nums">${(eff.mult * 100).toFixed(0)}% DMG · CD ${eff.cd}s · ${eff.aoe ? 'AoE' : 'Single'}</div>
                      <div class="st-node-desc">${escapeHtml(eff.desc)}</div>
                      <button class="st-btn ${rank >= SKILL_MAX_RANK ? 'is-max' : ''}" data-upgrade-skill="${rawSk.id}" type="button" ${canUpgrade ? '' : 'disabled'}>
                        ${
                          rank >= SKILL_MAX_RANK
                            ? 'Max Rank'
                            : !lvOk
                              ? `Need Lv.${rawSk.unlockLv}`
                              : !prevLearned
                                ? `Need Step ${idx}`
                                : `${learned ? 'Rank Up' : 'Learn'} (${cost} SP)`
                        }
                      </button>
                    </div>
                    <div class="st-stem ${flowReady ? 'is-ready' : ''}"></div>
                    <div class="st-flow ${flowUnlocked ? 'is-open' : ''}">
                      <div class="st-flow-title">
                        <span>${escapeHtml(rawSk.flow.name)}</span>
                        <span>${flowUnlocked ? 'Active' : `R${FLOW_REQ_RANK}+`}</span>
                      </div>
                      <div class="st-flow-desc">${escapeHtml(rawSk.flow.desc)}</div>
                      <button class="st-f-btn ${flowUnlocked ? 'is-active' : ''}" data-unlock-flow="${rawSk.id}" type="button" ${canUnlockFlow ? '' : 'disabled'}>
                        ${flowUnlocked ? 'Flow Active' : `Unlock Flow (${FLOW_SP_COST} SP)`}
                      </button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>`;
    })
    .join('');

  if (runtime.skillFilter === 'all' || runtime.skillFilter === 'passives') {
    const classPassives = CLASS_PASSIVES_CONFIG[gameState.classId] || [];
    const renderPassives = (list: PassiveConfig[], isClass: boolean) =>
      list
        .map((p) => {
          const rank = gameState.passives[p.id] || 0;
          const cost = getPassiveUpgradeCost(rank, p);
          const isMax = rank >= p.maxRank;
          const canBuy = !isMax && spAvail >= cost;
          return `
            <div class="st-pass-card ${isClass ? 'is-class' : ''} ${rank > 0 ? 'is-learned' : ''}">
              <div>
                <div class="obs-row-between" style="align-items:baseline">
                  <strong style="font-size:13px;color:var(--obs-gold-hi)">${escapeHtml(p.name)}</strong>
                  <span class="st-node-rank tabular-nums">${rank}/${p.maxRank}</span>
                </div>
                <div class="obs-muted" style="margin-top:4px;font-size:11.5px;line-height:1.4">${escapeHtml(p.desc)}</div>
              </div>
              <button class="st-btn ${isMax ? 'is-max' : ''}" data-upgrade-passive="${p.id}" type="button" ${canBuy ? '' : 'disabled'}>
                ${isMax ? 'Max Rank' : `${rank > 0 ? 'Upgrade' : 'Learn'} (${cost} SP)`}
              </button>
            </div>`;
        })
        .join('');

    html += `
      <div class="st-seq">
        <div class="st-seq-head">
          <div class="st-seq-title">
            <span class="st-tag">Passives</span>
            <span>${escapeHtml(cls.name)} Mastery &amp; Combat Conditioning</span>
          </div>
        </div>
        <div class="st-pass-grid">
          ${renderPassives(classPassives, true)}
          ${renderPassives(SHARED_PASSIVES_CONFIG, false)}
        </div>
      </div>`;
  }

  container.innerHTML = html;
}

export function renderQuestsTab(): void {
  const container = document.getElementById('quests-window-body');
  if (!container) return;

  const curSpot = curSpotCfg();
  const activeMq = MAIN_QUESTLINE[gameState.questIndex];
  const readySideCount = SIDE_QUESTS.filter((s) => isSideQuestReady(s)).length;
  const totalSideDone = Object.values(gameState.sideQuestCompletions || {}).reduce((a, b) => a + b, 0);
  const pb = gameState.permanentBonuses;

  const tabsHtml = `
    <div class="qj-top-row">
      <div class="qj-tabs">
        <button class="obs-seg-btn ${runtime.questJournalTab === 'main' ? 'is-on' : ''}" data-quest-tab="main" type="button">
          Main Story (${Math.min(gameState.questIndex, MAIN_QUESTLINE.length)}/${MAIN_QUESTLINE.length})
        </button>
        <button class="obs-seg-btn ${runtime.questJournalTab === 'side' ? 'is-on' : ''}" data-quest-tab="side" type="button">
          Zone Side Quests${readySideCount > 0 ? ` (${readySideCount} Ready)` : ''}
        </button>
        <button class="obs-seg-btn ${runtime.questJournalTab === 'bonuses' ? 'is-on' : ''}" data-quest-tab="bonuses" type="button">
          Permanent Blessings (+${pb.ap} AP / +${pb.dp} DP)
        </button>
      </div>
      <div class="obs-muted tabular-nums" style="font-size:12px">Trials &amp; Bounties Cleared: <strong style="color:var(--obs-ink)">${totalSideDone}</strong></div>
    </div>
  `;

  let bodyHtml = '';

  if (runtime.questJournalTab === 'main') {
    const activeProg = activeMq ? Math.min(activeMq.target, Math.floor(activeMq.progress())) : 0;
    const activeReady = activeMq ? activeProg >= activeMq.target : false;
    const canGoActive =
      !!activeMq?.spotId &&
      activeMq.spotId !== curSpot.id &&
      isSpotUnlocked(activeMq.spotId) &&
      !activeReady;

    const unlockLabel = activeMq
      ? activeMq.unlockTerritoryIdx !== undefined
        ? `Unlocks Territory: ${TERRITORIES_CONFIG[activeMq.unlockTerritoryIdx]?.name || 'Next Territory'}`
        : activeMq.unlockSpotId
          ? `Unlocks Spot: ${TERRITORIES_CONFIG.flatMap((t) => t.spots).find((s) => s.id === activeMq.unlockSpotId)?.name || activeMq.unlockSpotId}`
          : ''
      : '';

    const activeSpotlight = activeMq
      ? `
      <div class="qj-hero ${activeReady ? 'is-ready' : ''}">
        <div class="obs-row-between" style="align-items:flex-start;flex-wrap:wrap;gap:10px">
          <div>
            <div class="qj-kicker">${escapeHtml(activeMq.actTitle)} · Chapter ${gameState.questIndex + 1} of ${MAIN_QUESTLINE.length}</div>
            <h3 class="qj-title">${escapeHtml(activeMq.title)}</h3>
          </div>
          <div class="qj-prog-num tabular-nums">${formatNum(activeProg)} / ${formatNum(activeMq.target)}</div>
        </div>
        ${activeMq.lore ? `<p class="qj-lore">${escapeHtml(activeMq.lore)}</p>` : ''}
        <div class="qj-obj">${escapeHtml(activeMq.desc)}</div>
        <div class="obs-track" style="height:8px"><div class="obs-fill" style="width:${Math.min(100, (activeProg / activeMq.target) * 100).toFixed(1)}%"></div></div>
        <div class="qj-meta-row">
          <div class="qj-rewards">
            ${unlockLabel ? `<span class="qj-unlock-note">${escapeHtml(unlockLabel)}</span>` : ''}
            <span>${formatRewardTokens(activeMq.reward).map(escapeHtml).join(' · ')}</span>
          </div>
          <div class="qj-actions">
            ${
              canGoActive && activeMq.spotId
                ? `<button class="obs-btn" data-quest-spot="${activeMq.spotId}" type="button">Travel to Spot</button>`
                : ''
            }
            <button class="obs-cta qj-claim-cta" data-claim-main-quest="1" type="button" ${activeReady ? '' : 'disabled'}>
              ${activeReady ? 'Claim Reward' : 'In Progress'}
            </button>
          </div>
        </div>
      </div>`
      : `
      <div class="qj-hero">
        <div class="qj-kicker">Main Campaign Complete</div>
        <h3 class="qj-title">Sovereign of the Emberdune</h3>
        <p class="qj-lore">All 30 chapters across Balenos, Serendia, Calpheon, Mediah, and Valencia are complete. Continue conquering Dark Rifts and repeatable Zone Bounties.</p>
      </div>`;

    const acts = [1, 2, 3, 4, 5];
    const timelineHtml = acts
      .map((actNum) => {
        const chapters = MAIN_QUESTLINE.filter((q) => q.act === actNum);
        const first = chapters[0];
        const doneCount = chapters.filter((q) => MAIN_QUESTLINE.indexOf(q) < gameState.questIndex).length;
        return `
          <div class="qj-act-block">
            <div class="qj-act-head">
              <strong>${escapeHtml(first?.actTitle || `Act ${actNum}`)}</strong>
              <span class="obs-muted tabular-nums" style="font-size:12px">${doneCount} / ${chapters.length} Chapters</span>
            </div>
            <div class="qj-list">
              ${chapters
                .map((q) => {
                  const idx = MAIN_QUESTLINE.indexOf(q);
                  const isDone = idx < gameState.questIndex;
                  const isCur = idx === gameState.questIndex;
                  const curVal = isDone ? q.target : isCur ? Math.min(q.target, Math.floor(q.progress())) : 0;
                  const isReady = isCur && curVal >= q.target;
                  const stateLabel = isDone ? 'Completed' : isReady ? 'Ready' : isCur ? 'Active' : 'Locked';
                  const unlockTag =
                    q.unlockTerritoryIdx !== undefined
                      ? `Unlocks ${TERRITORIES_CONFIG[q.unlockTerritoryIdx]?.name}`
                      : q.unlockSpotId
                        ? `Unlocks ${TERRITORIES_CONFIG.flatMap((t) => t.spots).find((s) => s.id === q.unlockSpotId)?.name}`
                        : '';
                  return `
                    <div class="qj-row ${isDone ? 'is-done' : ''} ${isCur ? 'is-active' : ''} ${isReady ? 'is-ready' : ''}">
                      <div class="qj-row-main">
                        <div class="qj-row-head">
                          <span class="qj-ch-num tabular-nums">${idx + 1}.</span>
                          <span class="qj-row-title">${escapeHtml(q.title)}</span>
                          <span class="qj-state-txt">${stateLabel}</span>
                          ${unlockTag ? `<span class="qj-unlock-txt">· ${escapeHtml(unlockTag)}</span>` : ''}
                        </div>
                        <div class="obs-muted" style="font-size:12px">${escapeHtml(q.desc)} — ${formatRewardTokens(q.reward, true).slice(0, 4).map(escapeHtml).join(' · ')}</div>
                      </div>
                      <div class="qj-row-right tabular-nums">
                        ${
                          isReady
                            ? `<button class="obs-btn is-sm is-gold" data-claim-main-quest="1" type="button">Claim</button>`
                            : isCur
                              ? `${formatNum(curVal)} / ${formatNum(q.target)}`
                              : isDone
                                ? 'Done'
                                : 'Locked'
                        }
                      </div>
                    </div>`;
                })
                .join('')}
            </div>
          </div>`;
      })
      .join('');

    bodyHtml = activeSpotlight + timelineHtml;
  } else if (runtime.questJournalTab === 'side') {
    const tracked = getEffectiveTrackedSideQuest();
    const zoneButtons = [
      { id: 'all', label: 'All Zones' },
      ...TERRITORIES_CONFIG.map((t) => ({ id: t.id, label: t.name })),
    ];

    const zoneBar = `
      <div class="qj-zone-bar">
        ${zoneButtons
          .map(
            (z) =>
              `<button class="obs-seg-btn ${runtime.questJournalZone === z.id ? 'is-on' : ''}" data-quest-zone="${z.id}" type="button">${escapeHtml(z.label)}</button>`,
          )
          .join('')}
      </div>
    `;

    const filtered = SIDE_QUESTS.filter(
      (sq) => runtime.questJournalZone === 'all' || sq.territoryId === runtime.questJournalZone,
    ).sort((a, b) => {
      const score = (sq: typeof a) => {
        if (isSideQuestReady(sq)) return 0;
        if (isSideQuestUnlocked(sq) && !isSideQuestCompletedOnce(sq)) return sq.kind === 'trial' ? 1 : 2;
        if (isSideQuestCompletedOnce(sq)) return 4;
        return 3;
      };
      return score(a) - score(b);
    });

    const cardsHtml = filtered
      .map((sq) => {
        const unlocked = isSideQuestUnlocked(sq);
        const completedOnce = isSideQuestCompletedOnce(sq);
        const ready = isSideQuestReady(sq);
        const cur = getSideQuestProgress(sq);
        const completions = gameState.sideQuestCompletions[sq.id] || 0;
        const isTracked = tracked?.id === sq.id;
        const terrName = TERRITORIES_CONFIG.find((t) => t.id === sq.territoryId)?.name || sq.territoryId;
        const canGo = unlocked && !completedOnce && !!sq.spotId && sq.spotId !== curSpot.id && isSpotUnlocked(sq.spotId);

        const kindMeta =
          sq.kind === 'trial'
            ? completedOnce
              ? 'Power Trial · Completed'
              : 'Power Trial · Permanent Stats'
            : `Repeatable Bounty · Cleared ${completions}x`;

        const lockHint = !unlocked
          ? sq.unlockReq.spotId
            ? getSpotUnlockHint(sq.unlockReq.spotId)
            : getTerritoryUnlockHint(sq.unlockReq.minTerritoryIdx || 0)
          : '';

        return `
          <div class="qj-side-card ${ready ? 'is-ready' : ''} ${completedOnce ? 'is-done' : ''} ${unlocked ? '' : 'is-locked'}">
            <div class="qj-side-top">
              <div>
                <div class="obs-muted" style="font-size:11.5px">${escapeHtml(terrName)} · ${escapeHtml(sq.giver)} · ${escapeHtml(kindMeta)}</div>
                <div class="qj-side-title">${escapeHtml(sq.title)}</div>
              </div>
              <div class="qj-prog-num tabular-nums">${unlocked ? `${formatNum(cur)} / ${formatNum(sq.target)}` : 'Locked'}</div>
            </div>
            <div class="obs-muted" style="font-size:12px">${escapeHtml(sq.lore)}</div>
            <div class="qj-obj">${unlocked ? escapeHtml(sq.desc) : `Unlock: ${escapeHtml(lockHint)}`}</div>
            <div class="obs-track"><div class="obs-fill" style="width:${unlocked ? Math.min(100, (cur / sq.target) * 100).toFixed(1) : 0}%"></div></div>
            <div class="qj-meta-row">
              <div class="qj-rewards">${formatRewardTokens(sq.reward).map(escapeHtml).join(' · ')}</div>
              <div class="qj-actions">
                ${
                  unlocked && !completedOnce
                    ? `<button class="obs-btn is-sm" data-track-side-quest="${sq.id}" type="button" ${isTracked ? 'disabled' : ''}>${isTracked ? 'Tracked' : 'Track'}</button>`
                    : ''
                }
                ${
                  canGo && sq.spotId
                    ? `<button class="obs-btn is-sm" data-quest-spot="${sq.spotId}" type="button">Travel</button>`
                    : ''
                }
                <button class="obs-btn is-sm ${ready ? 'is-gold' : ''}" data-claim-side-quest="${sq.id}" type="button" ${ready ? '' : 'disabled'}>
                  ${completedOnce ? 'Done' : ready ? 'Claim Reward' : 'In Progress'}
                </button>
              </div>
            </div>
          </div>`;
      })
      .join('');

    bodyHtml = `${zoneBar}<div class="qj-side-grid">${cardsHtml}</div>`;
  } else {
    const statRows = [
      { label: 'Bonus Main AP', val: `+${pb.ap}` },
      { label: 'Bonus Awakening AP', val: `+${pb.aap}` },
      { label: 'Bonus Total DP', val: `+${pb.dp}` },
      { label: 'Bonus Max HP', val: `+${formatNum(pb.hp)}` },
      { label: 'Bonus Accuracy', val: `+${pb.acc}` },
      { label: 'Bonus Evasion', val: `+${pb.eva}` },
      { label: 'Bonus Crit Rate', val: `+${(pb.crit * 100).toFixed(1)}%` },
      { label: 'Bonus Atk / Cast Spd', val: `+${(pb.spd * 100).toFixed(1)}%` },
    ];

    const sources = [
      ...MAIN_QUESTLINE.filter((q) => q.reward.permStats).map((q) => {
        const idx = MAIN_QUESTLINE.indexOf(q);
        return {
          title: `Main Ch. ${idx + 1}: ${q.title}`,
          earned: idx < gameState.questIndex,
          stats: formatPermStatsList(q.reward.permStats).join(' · '),
        };
      }),
      ...SIDE_QUESTS.filter((sq) => sq.reward.permStats).map((sq) => ({
        title: `Trial: ${sq.title}`,
        earned: isSideQuestCompletedOnce(sq),
        stats: formatPermStatsList(sq.reward.permStats).join(' · '),
      })),
    ];

    bodyHtml = `
      <div class="qj-hero">
        <div class="qj-kicker">Permanent Character Strength</div>
        <h3 class="qj-title">Earned Quest Blessings</h3>
        <p class="qj-lore">Permanent stat blessings from Main Story finales and Zone Power Trials apply across all classes and stack directly with your gear and passives.</p>
        <div class="hx-stat-grid" style="margin-top:8px">
          ${statRows
            .map(
              (r) =>
                `<div class="obs-stat-cell"><span>${r.label}</span><span class="obs-gold tabular-nums">${r.val}</span></div>`,
            )
            .join('')}
        </div>
      </div>
      <div class="qj-act-block">
        <div class="qj-list">
          ${sources
            .map(
              (s) => `
            <div class="qj-row ${s.earned ? 'is-done' : ''}">
              <div class="qj-row-main">
                <div class="qj-row-head">
                  <span class="qj-row-title">${escapeHtml(s.title)}</span>
                  <span class="qj-state-txt">${s.earned ? 'Earned' : 'Available / Locked'}</span>
                </div>
                <div class="obs-gold" style="font-size:12px">${escapeHtml(s.stats)}</div>
              </div>
            </div>`,
            )
            .join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = tabsHtml + bodyHtml;
}

function renderWindowByName(name: TabId): void {
  if (name === 'character') renderCharacterTab();
  else if (name === 'inventory') renderInventoryTab();
  else if (name === 'worldmap') renderWorldMapTab();
  else if (name === 'skills') renderSkillsTab();
  else if (name === 'quests') renderQuestsTab();
}

export function switchToTab(name: TabId): void {
  EmberWin.open(name);
}

export function openClassSelectionModal(): void {
  const modal = document.getElementById('modal-class-select');
  const grid = document.getElementById('class-select-grid');
  if (!modal || !grid) return;

  grid.innerHTML = (Object.keys(CLASSES_CONFIG) as ClassId[])
    .map((cid) => {
      const cls = CLASSES_CONFIG[cid];
      const active = gameState.classId === cid;
      return `
        <div class="hx-class-card ${active ? 'is-on' : ''}">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
              <img src="${pxClassPreview(cid, active && gameState.level >= 56 && gameState.specMode === 'awakening' ? 1 : 0).toDataURL()}" style="width:42px;height:48px;image-rendering:pixelated" alt="" />
              <div>
                <div class="obs-display" style="font-weight:700;font-size:15px;color:var(--obs-gold-hi)">${escapeHtml(cls.name)}</div>
                <div class="obs-muted" style="font-size:12px">${escapeHtml(cls.role)} · ${escapeHtml(cls.awakeningWeaponName)}</div>
              </div>
            </div>
            <div class="obs-muted" style="font-size:12px;line-height:1.45">${escapeHtml(cls.description)}</div>
          </div>
          <button class="obs-btn is-wide ${active ? 'is-gold' : ''}" data-pick-class="${cid}" type="button">
            ${active ? 'Current Class' : `Select ${escapeHtml(cls.name)}`}
          </button>
        </div>`;
    })
    .join('');

  modal.classList.remove('hidden');
}

export function refreshFullUI(): void {
  updateHudAndArenaOverlay();
  if (EmberWin.isOpen('character')) renderCharacterTab();
  if (EmberWin.isOpen('inventory')) renderInventoryTab();
  if (EmberWin.isOpen('worldmap')) renderWorldMapTab();
  if (EmberWin.isOpen('skills')) renderSkillsTab();
  if (EmberWin.isOpen('quests')) renderQuestsTab();

  const speedBtn = document.getElementById('btn-speed-toggle');
  if (speedBtn) speedBtn.textContent = `${runtime.simSpeed}x`;
  updateSoundButtonLabel();
  updateVaultStatusUI();
}

function setSpecMode(mode: SpecMode): void {
  if (gameState.level < 56) return;
  gameState.specMode = mode;
  const cls = CLASSES_CONFIG[gameState.classId];
  if (mode === 'awakening' && !gameState.equipped.awakening) {
    gameState.equipped.awakening = {
      uid: 'itm_awk_' + Date.now().toString(36),
      templateId: 'sura_awk',
      enhanceLevel: 0,
    };
  }
  if (mode === 'awakening') {
    const firstAwk = cls.sequences.awakening.skills[0];
    if (firstAwk && (gameState.skillLevels[firstAwk.id] || 0) <= 0) {
      gameState.skillLevels[firstAwk.id] = 1;
    }
  }
  runtime.combo = freshCombo(mode === 'awakening' ? 'awakening' : 'A');
  showToast(
    mode === 'awakening'
      ? `Awakening active! Wielding ${cls.awakeningWeaponName}.`
      : 'Succession active! Prime skill enhancements enabled.',
    'boss',
  );
  saveGame(true);
  refreshFullUI();
}

export function bindGameUIEvents(
  openMenuFn: () => void,
  onHardResetFn: () => void,
): void {
  if (windowsBound) return;
  windowsBound = true;

  // Command drawer close + backdrop click + drawer internal tabs
  document.getElementById('btn-close-cmd-drawer')?.addEventListener('click', () => {
    EmberWin.closeAll();
  });
  document.getElementById('cmd-drawer-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      EmberWin.closeAll();
    }
  });

  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;

    const drawerTabBtn = t.closest<HTMLElement>('[data-drawer-tab]');
    if (drawerTabBtn?.dataset.drawerTab) {
      EmberWin.open(drawerTabBtn.dataset.drawerTab as TabId);
      return;
    }

    const tabBtn = t.closest<HTMLElement>('[data-tab-btn]');
    if (tabBtn?.dataset.tabBtn) {
      EmberWin.toggle(tabBtn.dataset.tabBtn as TabId);
      return;
    }

    // Character slot click -> jump to Gear & Anvil
    const charSlot = t.closest<HTMLElement>('[data-char-slot]');
    if (charSlot?.dataset.charSlot) {
      const slot = charSlot.dataset.charSlot as GearSlot;
      if (gameState.equipped[slot]) {
        gameState.enhanceSelection = { source: 'equipped', key: slot };
      }
      EmberWin.open('inventory');
      return;
    }

    // Inventory select equipped
    const eqCard = t.closest<HTMLElement>('[data-select-equipped]');
    if (eqCard?.dataset.selectEquipped) {
      const slot = eqCard.dataset.selectEquipped as GearSlot;
      if (gameState.equipped[slot]) {
        gameState.enhanceSelection = { source: 'equipped', key: slot };
        renderInventoryTab();
      }
      return;
    }

    // Bag actions
    const equipBtn = t.closest<HTMLElement>('[data-equip-uid]');
    if (equipBtn?.dataset.equipUid) {
      const uid = equipBtn.dataset.equipUid;
      const idx = gameState.inventory.findIndex((i) => i.uid === uid);
      if (idx !== -1) {
        const item = gameState.inventory[idx];
        const tpl = GEAR_CATALOG[item.templateId];
        if (tpl.slot === 'awakening' && gameState.level < 56) {
          showToast('Awakening Weapon unlocks at Character Lv. 56.', 'error');
          return;
        }
        const prev = gameState.equipped[tpl.slot];
        gameState.equipped[tpl.slot] = item;
        gameState.inventory.splice(idx, 1);
        if (prev) gameState.inventory.push(prev);
        gameState.enhanceSelection = { source: 'equipped', key: tpl.slot };
        showToast(`Equipped ${tpl.name}!`, 'success');
        saveGame(true);
        refreshFullUI();
      }
      return;
    }

    const anvilBtn = t.closest<HTMLElement>('[data-anvil-uid]');
    if (anvilBtn?.dataset.anvilUid) {
      gameState.enhanceSelection = { source: 'inventory', key: anvilBtn.dataset.anvilUid };
      renderInventoryTab();
      return;
    }

    const sellBtn = t.closest<HTMLElement>('[data-sell-uid]');
    if (sellBtn?.dataset.sellUid) {
      const uid = sellBtn.dataset.sellUid;
      const idx = gameState.inventory.findIndex((i) => i.uid === uid);
      if (idx !== -1) {
        const item = gameState.inventory[idx];
        const tpl = GEAR_CATALOG[item.templateId];
        const val = (tpl?.sell || 400) + item.enhanceLevel * 250;
        gameState.currencies.silver += val;
        gameState.inventory.splice(idx, 1);
        if (
          gameState.enhanceSelection?.source === 'inventory' &&
          gameState.enhanceSelection?.key === uid
        ) {
          gameState.enhanceSelection = { source: 'equipped', key: 'mainhand' };
        }
        showToast(`Sold ${tpl?.name || 'item'} for ${formatNum(val)} Silver.`, 'info');
        saveGame(true);
        refreshFullUI();
      }
      return;
    }

    // World Map territory select
    const terrTab = t.closest<HTMLElement>('[data-select-terr]');
    if (terrTab?.dataset.selectTerr !== undefined) {
      const idx = Number(terrTab.dataset.selectTerr);
      if (idx >= 0 && idx < gameState.unlockedTerritories) {
        worldMapSelectedTerrIdx = idx;
        renderWorldMapTab();
      }
      return;
    }

    // World Map travel
    const travelBtn = t.closest<HTMLElement>('[data-travel-spot]');
    if (travelBtn?.dataset.travelSpot) {
      const [tIdx, sIdx] = travelBtn.dataset.travelSpot.split(':').map(Number);
      const targetSpot = TERRITORIES_CONFIG[tIdx]?.spots[sIdx];
      if (!targetSpot || !isSpotUnlocked(targetSpot.id, tIdx, sIdx)) {
        showToast(targetSpot ? getSpotUnlockHint(targetSpot.id) : 'Spot locked.', 'error');
        return;
      }
      gameState.territoryIndex = tIdx;
      gameState.spotIndex = sIdx;
      ROAM.onSpotChanged();
      EmberAudio.sync();
      showToast(`Traveled to ${curTerr().name} — ${curSpotCfg().name}.`, 'info');
      saveGame(true);
      refreshFullUI();
      return;
    }

    // World Map summon spot boss
    const spotBossMapBtn = t.closest<HTMLElement>('[data-summon-spot]');
    if (spotBossMapBtn?.dataset.summonSpot) {
      const [tIdx, sIdx] = spotBossMapBtn.dataset.summonSpot.split(':').map(Number);
      const targetSpot = TERRITORIES_CONFIG[tIdx]?.spots[sIdx];
      if (!targetSpot || !isSpotUnlocked(targetSpot.id, tIdx, sIdx)) {
        showToast('Spot is locked.', 'error');
        return;
      }
      if (gameState.territoryIndex !== tIdx || gameState.spotIndex !== sIdx) {
        gameState.territoryIndex = tIdx;
        gameState.spotIndex = sIdx;
        ROAM.onSpotChanged();
      }
      if (ROAM.startBoss('spot')) {
        EmberWin.closeAll();
        EmberAudio.sync();
      }
      return;
    }

    // Quest HUD / Journal spot quick travel
    const qSpotBtn = t.closest<HTMLElement>('[data-quest-spot]');
    if (qSpotBtn?.dataset.questSpot) {
      const spotId = qSpotBtn.dataset.questSpot;
      let foundT = -1;
      let foundS = -1;
      TERRITORIES_CONFIG.forEach((terr, ti) => {
        const si = terr.spots.findIndex((s) => s.id === spotId);
        if (si !== -1) {
          foundT = ti;
          foundS = si;
        }
      });
      if (foundT !== -1 && foundS !== -1 && isSpotUnlocked(spotId, foundT, foundS)) {
        gameState.territoryIndex = foundT;
        gameState.spotIndex = foundS;
        ROAM.onSpotChanged();
        EmberAudio.sync();
        showToast(`Traveled to ${curTerr().name} — ${curSpotCfg().name}.`, 'info');
        saveGame(true);
        refreshFullUI();
      } else {
        showToast(getSpotUnlockHint(spotId), 'error');
      }
      return;
    }

    // Quest Journal interactions
    const qTabBtn = t.closest<HTMLElement>('[data-quest-tab]');
    if (qTabBtn?.dataset.questTab) {
      runtime.questJournalTab = qTabBtn.dataset.questTab as QuestJournalTab;
      renderQuestsTab();
      return;
    }

    const qZoneBtn = t.closest<HTMLElement>('[data-quest-zone]');
    if (qZoneBtn?.dataset.questZone) {
      runtime.questJournalZone = qZoneBtn.dataset.questZone;
      renderQuestsTab();
      return;
    }

    if (t.closest('[data-claim-main-quest]')) {
      claimCurrentQuest();
      return;
    }

    const claimSideBtn = t.closest<HTMLElement>('[data-claim-side-quest]');
    if (claimSideBtn?.dataset.claimSideQuest) {
      claimSideQuest(claimSideBtn.dataset.claimSideQuest);
      return;
    }

    const trackSideBtn = t.closest<HTMLElement>('[data-track-side-quest]');
    if (trackSideBtn?.dataset.trackSideQuest) {
      gameState.trackedSideQuestId = trackSideBtn.dataset.trackSideQuest;
      saveGame(true);
      refreshFullUI();
      return;
    }

    // Skill Filter
    const skFBtn = t.closest<HTMLElement>('[data-skill-filter]');
    if (skFBtn?.dataset.skillFilter) {
      runtime.skillFilter = skFBtn.dataset.skillFilter as SkillFilter;
      renderSkillsTab();
      return;
    }

    // Upgrade Skill
    const upgSk = t.closest<HTMLElement>('[data-upgrade-skill]');
    if (upgSk?.dataset.upgradeSkill) {
      const skId = upgSk.dataset.upgradeSkill;
      const curRank = gameState.skillLevels[skId] || 0;
      const cost = getSkillUpgradeCost(curRank);
      if (curRank < SKILL_MAX_RANK && getAvailableSp() >= cost) {
        gameState.skillLevels[skId] = curRank + 1;
        syncAvailableSp();
        saveGame(true);
        refreshFullUI();
      }
      return;
    }

    // Unlock Flow
    const flowBtn = t.closest<HTMLElement>('[data-unlock-flow]');
    if (flowBtn?.dataset.unlockFlow) {
      const skId = flowBtn.dataset.unlockFlow;
      if (!gameState.flowUnlocks[skId] && (gameState.skillLevels[skId] || 0) >= FLOW_REQ_RANK && getAvailableSp() >= FLOW_SP_COST) {
        gameState.flowUnlocks[skId] = true;
        syncAvailableSp();
        showToast('Flow extension unlocked!', 'success');
        saveGame(true);
        refreshFullUI();
      }
      return;
    }

    // Upgrade Passive
    const passBtn = t.closest<HTMLElement>('[data-upgrade-passive]');
    if (passBtn?.dataset.upgradePassive) {
      const pid = passBtn.dataset.upgradePassive;
      const all = [...SHARED_PASSIVES_CONFIG, ...(CLASS_PASSIVES_CONFIG[gameState.classId] || [])];
      const pCfg = all.find((x) => x.id === pid);
      if (!pCfg) return;
      const curRank = gameState.passives[pid] || 0;
      const cost = getPassiveUpgradeCost(curRank, pCfg);
      if (curRank < pCfg.maxRank && getAvailableSp() >= cost) {
        gameState.passives[pid] = curRank + 1;
        syncAvailableSp();
        saveGame(true);
        refreshFullUI();
      }
      return;
    }

    // Class pick
    const pickCls = t.closest<HTMLElement>('[data-pick-class]');
    if (pickCls?.dataset.pickClass) {
      const cid = pickCls.dataset.pickClass as ClassId;
      gameState.classId = cid;
      gameState.hasChosenClass = true;
      const cls = CLASSES_CONFIG[cid];
      const opener = cls.sequences.A.skills[0];
      if (opener && (gameState.skillLevels[opener.id] || 0) <= 0) {
        gameState.skillLevels[opener.id] = 1;
      }
      syncAvailableSp();
      runtime.pendingCast = null;
      runtime.combo = freshCombo();
      runtime.playerHp = calculatePlayerStats().hp;
      document.getElementById('modal-class-select')?.classList.add('hidden');
      showToast(`Class changed to ${cls.name}!`, 'success');
      saveGame(true);
      refreshFullUI();
      return;
    }

    // Speed buttons in Settings
    const spdBtn = t.closest<HTMLElement>('[data-set-speed]');
    if (spdBtn?.dataset.setSpeed) {
      runtime.simSpeed = Number(spdBtn.dataset.setSpeed) || 1;
      refreshFullUI();
      return;
    }

    // Spec buttons in Character
    if (t.closest('#btn-choose-awk')) {
      setSpecMode('awakening');
      return;
    }
    if (t.closest('#btn-choose-suc')) {
      setSpecMode('succession');
      return;
    }
    if (t.closest('#btn-reset-skills')) {
      resetClassSkillsFree();
      return;
    }
    if (t.closest('#btn-summon-terr-boss-map')) {
      const idx = worldMapSelectedTerrIdx ?? gameState.territoryIndex;
      if (gameState.territoryIndex !== idx) {
        gameState.territoryIndex = idx;
        gameState.spotIndex = 0;
        ROAM.onSpotChanged();
      }
      if (ROAM.startBoss('terr')) {
        EmberWin.closeAll();
        EmberAudio.sync();
      }
      return;
    }
  });

  // Top HUD controls
  document.getElementById('arena-sp-pill')?.addEventListener('click', () => EmberWin.open('skills'));
  document.getElementById('btn-claim-quest')?.addEventListener('click', claimCurrentQuest);
  document.getElementById('btn-open-quests-hud')?.addEventListener('click', () => EmberWin.open('quests'));
  document.getElementById('btn-toggle-quest-rail')?.addEventListener('click', () => {
    runtime.questRailCollapsed = !runtime.questRailCollapsed;
    updateHudAndArenaOverlay();
  });
  document.getElementById('btn-claim-side-quest')?.addEventListener('click', () => {
    const btn = document.getElementById('btn-claim-side-quest') as HTMLButtonElement | null;
    if (btn?.dataset.sideQuestId) {
      claimSideQuest(btn.dataset.sideQuestId);
    } else {
      runtime.questJournalTab = 'side';
      EmberWin.open('quests');
    }
  });
  document.getElementById('btn-speed-toggle')?.addEventListener('click', () => {
    const speeds = [1, 2, 4, 8];
    const nextIdx = (speeds.indexOf(runtime.simSpeed) + 1) % speeds.length;
    runtime.simSpeed = speeds[nextIdx];
    refreshFullUI();
  });
  document.getElementById('btn-sound-toggle')?.addEventListener('click', () => {
    EmberAudio.unlock();
    const cur = EmberAudio.get();
    if (cur.music || cur.sfx) {
      EmberAudio.set({ music: false, sfx: false });
    } else {
      EmberAudio.set({ music: true, sfx: true });
    }
    updateSoundButtonLabel();
  });

  document.getElementById('btn-dev-workbench')?.addEventListener('click', () => {
    EmberEvents.emit('dev:workbenchToggle', {});
  });
  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    updateVaultStatusUI();
    document.getElementById('modal-settings')?.classList.remove('hidden');
  });
  document.getElementById('btn-open-menu')?.addEventListener('click', () => {
    saveGame(true);
    openMenuFn();
  });

  // Stage buttons
  document.getElementById('arena-summon-boss-btn')?.addEventListener('click', () => {
    if (ROAM.startBoss('spot')) EmberAudio.sync();
  });
  document.getElementById('arena-summon-terr-btn')?.addEventListener('click', () => {
    if (ROAM.startBoss('terr')) EmberAudio.sync();
  });
  document.getElementById('btn-spirit-talk')?.addEventListener('click', () => {
    showSpiritBubble();
  });

  // Adventure Log toggle & filters
  document.getElementById('arena-log-widget')?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const fBtn = target.closest<HTMLElement>('[data-log-filter]');
    if (fBtn?.dataset.logFilter) {
      e.stopPropagation();
      runtime.logFilter = fBtn.dataset.logFilter as LogFilter;
      document.querySelectorAll<HTMLElement>('[data-log-filter]').forEach((b) => {
        b.classList.toggle('is-on', b.dataset.logFilter === runtime.logFilter);
      });
      renderAdventureLog();
      return;
    }
    if (target.closest('#btn-clear-log')) {
      e.stopPropagation();
      runtime.logs = [];
      renderAdventureLog();
      return;
    }
    if (!target.closest('.hx-log-list')) {
      runtime.logExpanded = !runtime.logExpanded;
      renderAdventureLog();
    }
  });

  // Character & Inventory controls
  document.getElementById('btn-open-class-modal')?.addEventListener('click', openClassSelectionModal);
  document.getElementById('btn-close-class-modal')?.addEventListener('click', () => {
    document.getElementById('modal-class-select')?.classList.add('hidden');
  });
  document.getElementById('btn-enhance-now')?.addEventListener('click', executeEnhancement);
  document.getElementById('btn-sell-trash')?.addEventListener('click', () => {
    if (gameState.trashLoot.count <= 0) return;
    const earned = gameState.trashLoot.value;
    gameState.currencies.silver += earned;
    gameState.trashLoot.count = 0;
    gameState.trashLoot.value = 0;
    showToast(`Sold all trash loot for ${formatNum(earned)} Silver!`, 'success');
    saveGame(true);
    refreshFullUI();
  });
  document.getElementById('chk-auto-sell')?.addEventListener('change', (e) => {
    gameState.autoSellTrash = (e.target as HTMLInputElement).checked;
    saveGame(true);
  });

  // Offline modal
  document.getElementById('btn-claim-offline')?.addEventListener('click', () => {
    document.getElementById('modal-offline')?.classList.add('hidden');
    refreshFullUI();
  });

  // Settings modal & Save Vault
  document.getElementById('btn-close-settings')?.addEventListener('click', () => {
    document.getElementById('modal-settings')?.classList.add('hidden');
  });
  const autoBossChk = document.getElementById('chk-auto-spot-boss') as HTMLInputElement | null;
  if (autoBossChk) {
    autoBossChk.checked = ROAM.autoBossEnabled();
    autoBossChk.addEventListener('change', () => {
      ROAM.setAutoBoss(autoBossChk.checked);
    });
  }
  const musicBtn = document.getElementById('btn-set-music');
  const sfxBtn = document.getElementById('btn-set-sfx');
  const syncAudioModalBtns = () => {
    const a = EmberAudio.get();
    if (musicBtn) musicBtn.textContent = `Music: ${a.music ? 'On' : 'Off'}`;
    if (sfxBtn) sfxBtn.textContent = `SFX: ${a.sfx ? 'On' : 'Off'}`;
  };
  syncAudioModalBtns();
  musicBtn?.addEventListener('click', () => {
    EmberAudio.unlock();
    EmberAudio.set({ music: !EmberAudio.get().music });
    syncAudioModalBtns();
    updateSoundButtonLabel();
  });
  sfxBtn?.addEventListener('click', () => {
    EmberAudio.unlock();
    EmberAudio.set({ sfx: !EmberAudio.get().sfx });
    syncAudioModalBtns();
    updateSoundButtonLabel();
  });

  document.getElementById('btn-open-dev-from-settings')?.addEventListener('click', () => {
    document.getElementById('modal-settings')?.classList.add('hidden');
    EmberEvents.emit('dev:workbenchToggle', { open: true });
  });

  document.getElementById('btn-save-now')?.addEventListener('click', () => saveGame(false));
  document.getElementById('btn-download-json')?.addEventListener('click', () => {
    downloadSaveJsonFile();
    showToast('Downloaded JSON save snapshot!', 'success');
  });

  const jsonInput = document.getElementById('input-import-json') as HTMLInputElement | null;
  document.getElementById('btn-import-json-trigger')?.addEventListener('click', () => {
    jsonInput?.click();
  });
  jsonInput?.addEventListener('change', async () => {
    const file = jsonInput.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = importSaveJson(txt);
      mergeLoadedState(parsed);
      runtime.playerHp = calculatePlayerStats().hp;
      ROAM.onSpotChanged();
      saveGame(true);
      refreshFullUI();
      showToast(`Imported save file: ${file.name}`, 'success');
    } catch {
      showToast('Invalid JSON or Base64 save file.', 'error');
    } finally {
      jsonInput.value = '';
    }
  });

  document.getElementById('btn-pick-backup-folder')?.addEventListener('click', async () => {
    try {
      const name = await pickBackupDirectory();
      showToast(`Auto-backup connected to folder: ${name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Folder backup cancelled.', 'info');
    }
  });
  document.getElementById('btn-write-backup-now')?.addEventListener('click', async () => {
    try {
      await writeJsonSnapshotToFolder();
      showToast('Wrote emberdune-latest.json to backup folder.', 'success');
    } catch {
      showToast('Failed to write backup snapshot.', 'error');
    }
  });
  document.getElementById('btn-disconnect-backup')?.addEventListener('click', () => {
    clearBackupDirectory();
    showToast('Backup folder disconnected.', 'info');
  });

  const saveTa = document.getElementById('settings-save-textarea') as HTMLTextAreaElement | null;
  document.getElementById('btn-export-save')?.addEventListener('click', async () => {
    if (!saveTa) return;
    const b64 = encodeSaveBase64();
    saveTa.value = b64;
    saveTa.select();
    try {
      await navigator.clipboard.writeText(b64);
      showToast('Save string exported & copied to clipboard!', 'success');
    } catch {
      showToast('Save string exported below — copy manually.', 'info');
    }
  });
  document.getElementById('btn-import-save')?.addEventListener('click', () => {
    if (!saveTa) return;
    try {
      const parsed = saveTa.value.trim().startsWith('{')
        ? importSaveJson(saveTa.value)
        : decodeSaveBase64(saveTa.value);
      mergeLoadedState(parsed);
      runtime.playerHp = calculatePlayerStats().hp;
      ROAM.onSpotChanged();
      saveGame(true);
      refreshFullUI();
      showToast('Save loaded successfully!', 'success');
    } catch {
      showToast('Could not parse save text.', 'error');
    }
  });

  // Inline 2-step Hard Reset
  const resetConfirmRow = document.getElementById('hard-reset-confirm-row');
  document.getElementById('btn-hard-reset-init')?.addEventListener('click', () => {
    resetConfirmRow?.classList.remove('hidden');
  });
  document.getElementById('btn-hard-reset-cancel')?.addEventListener('click', () => {
    resetConfirmRow?.classList.add('hidden');
  });
  document.getElementById('btn-hard-reset-confirm')?.addEventListener('click', () => {
    resetConfirmRow?.classList.add('hidden');
    document.getElementById('modal-settings')?.classList.add('hidden');
    onHardResetFn();
  });

  // Global keyboard shortcuts (C, I, M, K, J, Esc)
  window.addEventListener('keydown', (e) => {
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
      return;
    }
    const menuEl = document.getElementById('em-menu');
    if (menuEl && !menuEl.hidden) return;

    const k = e.key.toLowerCase();
    if (k === 'c') EmberWin.toggle('character');
    else if (k === 'i') EmberWin.toggle('inventory');
    else if (k === 'm') EmberWin.toggle('worldmap');
    else if (k === 'k') EmberWin.toggle('skills');
    else if (k === 'j') EmberWin.toggle('quests');
    else if (e.key === 'Escape') {
      const openModals = ['modal-settings', 'modal-class-select', 'modal-offline'];
      let closedModal = false;
      for (const id of openModals) {
        const m = document.getElementById(id);
        if (m && !m.classList.contains('hidden')) {
          m.classList.add('hidden');
          closedModal = true;
        }
      }
      if (!closedModal) EmberWin.closeAll();
    }
  });

  // Event bus listeners
  EmberEvents.on('ui:refresh', refreshFullUI);
  EmberEvents.on('enhance:result', ({ success }) => {
    const anvilCard = document.getElementById('anvil-card');
    if (!anvilCard) return;
    anvilCard.classList.remove('fx-enhance-success', 'fx-enhance-fail');
    void anvilCard.offsetWidth;
    anvilCard.classList.add(success ? 'fx-enhance-success' : 'fx-enhance-fail');
  });
}
