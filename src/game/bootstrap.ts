import { MAX_OFFLINE_SECONDS, STORAGE_KEY } from '../core/utils';
import { EmberAudio, initAudioSystem } from '../engine/audio';
import { runCombatStep } from '../engine/combat';
import { ROAM } from '../engine/roam';
import {
  loadGameAndProcessOffline,
  processOfflineProgress,
  saveGame,
} from '../state/persistence';
import {
  calculatePlayerStats,
  createDefaultState,
  freshCombo,
  gameState,
  replaceGameState,
  runtime,
} from '../state/store';
import { initDevWorkbench } from '../ui/devWorkbench';
import {
  addLog,
  initHudListeners,
  renderAdventureLog,
  showSpiritBubble,
  showToast,
  updateHudAndArenaOverlay,
} from '../ui/hud';
import { EmberMenu } from '../ui/menu';
import { mountGameShell } from '../ui/shell';
import {
  EmberWin,
  bindGameUIEvents,
  openClassSelectionModal,
  refreshFullUI,
} from '../ui/windows';

let mounted = false;
let loopRunning = false;
let rafId: number | null = null;
let autosaveId: number | null = null;
let lastFrameTime = performance.now();
let uiSyncAccum = 0;

function startMainLoop(): void {
  if (loopRunning) return;
  loopRunning = true;
  lastFrameTime = performance.now();

  const tick = (now: number) => {
    if (!loopRunning) return;

    const realDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;

    if (runtime.sessionStarted) {
      if (realDt >= 30) {
        processOfflineProgress(Math.min(Math.floor(realDt), MAX_OFFLINE_SECONDS));
      } else if (realDt > 2) {
        let rem = Math.min(realDt, 30) * runtime.simSpeed;
        while (rem > 0) {
          const slice = Math.min(0.1, rem);
          runCombatStep(slice);
          ROAM.step(slice);
          rem -= slice;
        }
      } else {
        const dt = Math.min(0.1, Math.max(0.001, realDt)) * runtime.simSpeed;
        runCombatStep(dt);
        ROAM.step(dt);
      }

      ROAM.render();

      uiSyncAccum += Math.min(0.1, realDt);
      if (uiSyncAccum >= 0.1) {
        uiSyncAccum = 0;
        updateHudAndArenaOverlay();
      }
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
}

function startSession(isNewGame: boolean): void {
  runtime.sessionStarted = true;
  const pStats = calculatePlayerStats();
  runtime.playerHp = pStats.hp;
  runtime.playerRes = pStats.res;
  runtime.combo = freshCombo(
    gameState.level >= 56 && gameState.specMode === 'awakening' ? 'awakening' : 'A',
  );

  if (runtime.logs.length === 0) {
    addLog('Adventure begun in Emberdune Chronicles!', 'combat');
  } else {
    renderAdventureLog();
  }

  EmberMenu.close();
  ROAM.init();
  ROAM.onSpotChanged();
  EmberAudio.sync();
  refreshFullUI();
  startMainLoop();

  if (isNewGame && !gameState.hasChosenClass) {
    openClassSelectionModal();
    showSpiritBubble('Pick your Hero Class to begin your chronicle!');
  }
}

function continueSavedGame(): void {
  const loaded = loadGameAndProcessOffline();
  if (!loaded) {
    startNewGame();
    return;
  }
  startSession(false);
}

function startNewGame(): void {
  replaceGameState(createDefaultState());
  runtime.logs = [];
  runtime.skillCooldowns = {};
  runtime.pendingCast = null;
  runtime.playerBuffs = { spdBonus: 0, spdTimer: 0 };
  saveGame(true);
  EmberWin.closeAll();
  startSession(true);
}

function performHardReset(): void {
  localStorage.removeItem(STORAGE_KEY);
  replaceGameState(createDefaultState());
  runtime.logs = [];
  runtime.skillCooldowns = {};
  runtime.pendingCast = null;
  runtime.playerBuffs = { spdBonus: 0, spdTimer: 0 };
  EmberWin.closeAll();
  startSession(true);
  showToast('Progress reset to Lv. 1.', 'info');
}

export function mountEmberdune(root: HTMLElement): void {
  if (mounted) return;
  mounted = true;

  mountGameShell(root);
  initAudioSystem();
  initHudListeners();
  initDevWorkbench();

  EmberMenu.configure({
    onContinue: continueSavedGame,
    onStartNew: startNewGame,
  });

  bindGameUIEvents(() => EmberMenu.open(), performHardReset);

  if (autosaveId === null) {
    autosaveId = window.setInterval(() => {
      if (runtime.sessionStarted) {
        saveGame(true);
      }
    }, 10000);
  }

  window.addEventListener('pagehide', () => {
    if (runtime.sessionStarted) {
      ROAM.bankPickups();
      saveGame(true);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && runtime.sessionStarted) {
      ROAM.bankPickups();
      saveGame(true);
    }
  });

  EmberMenu.open();
}

export function unmountEmberdune(): void {
  // Intentionally kept safe; Vite HMR is disabled in this environment.
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  loopRunning = false;
}
