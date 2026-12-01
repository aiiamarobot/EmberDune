import { EmberEvents } from '../core/events';
import { AUDIO_KEY } from '../core/utils';
import { gameState } from '../state/store';
import { getBgmStepDuration, playComposedBgmStep, resolveDesiredBgmTrack } from './bgm';
import { playBasicAttackSfx, playSkillSfx } from './skillSfx';

export interface AudioPrefs {
  music: boolean;
  sfx: boolean;
  vol: number;
}

const prefs: AudioPrefs = { music: true, sfx: true, vol: 0.7 };
try {
  const p = JSON.parse(localStorage.getItem(AUDIO_KEY) || '{}');
  if (typeof p.music === 'boolean') prefs.music = p.music;
  if (typeof p.sfx === 'boolean') prefs.sfx = p.sfx;
  if ([0.35, 0.7, 1].includes(p.vol)) prefs.vol = p.vol;
} catch {
  /* ignore */
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxG: GainNode | null = null;
let bgmG: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let trackName = '';
let trackSpotId = '';
let step = 0;
let nextT = 0;
let fadeTimer: ReturnType<typeof setTimeout> | null = null;
let tickInterval: ReturnType<typeof setInterval> | null = null;
let initializedListeners = false;
const lastPlayed: Record<string, number> = {};

function applyGains(): void {
  if (!ctx || !master || !sfxG || !bgmG) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(prefs.vol, t, 0.05);
  sfxG.gain.setTargetAtTime(prefs.sfx ? 0.9 : 0, t, 0.03);
  bgmG.gain.setTargetAtTime(prefs.music ? 0.32 : 0, t, 0.15);
}

function initCtx(): void {
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (ctx || !AC) return;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  master = ctx.createGain();
  sfxG = ctx.createGain();
  bgmG = ctx.createGain();
  sfxG.connect(master);
  bgmG.connect(master);
  master.connect(comp);
  comp.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyGains();
}

function tone(
  t: number,
  f: number,
  d: number,
  type: OscillatorType,
  v: number,
  g: GainNode,
  slide?: number,
): void {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const a = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(25, f * slide), t + d);
  a.gain.setValueAtTime(0.0001, t);
  a.gain.linearRampToValueAtTime(v, t + 0.006);
  a.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(a);
  a.connect(g);
  o.start(t);
  o.stop(t + d + 0.03);
}

function hiss(
  t: number,
  d: number,
  v: number,
  g: GainNode,
  f: number,
  type?: BiquadFilterType,
): void {
  if (!ctx || !noiseBuf) return;
  const s = ctx.createBufferSource();
  const fl = ctx.createBiquadFilter();
  const a = ctx.createGain();
  s.buffer = noiseBuf;
  fl.type = type || 'highpass';
  fl.frequency.value = f;
  a.gain.setValueAtTime(v, t);
  a.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(fl);
  fl.connect(a);
  a.connect(g);
  s.start(t, Math.random() * 0.5);
  s.stop(t + d + 0.02);
}

function arp(t: number, notes: number[], gap: number, type: OscillatorType, v: number, d: number): void {
  if (!sfxG) return;
  const g = sfxG;
  notes.forEach((n, i) => tone(t + i * gap, n, d, type, v, g));
}

const FX: Record<string, (t: number) => void> = {
  click: (t) => sfxG && tone(t, 700, 0.05, 'square', 0.07, sfxG),
  tab: (t) => arp(t, [520, 780], 0.05, 'square', 0.08, 0.07),
  hit: (t) => {
    if (!sfxG) return;
    hiss(t, 0.055, 0.16, sfxG, 1100, 'bandpass');
    tone(t, 165 + Math.random() * 45, 0.065, 'triangle', 0.12, sfxG, 0.42);
  },
  crit: (t) => {
    if (!sfxG) return;
    const g = sfxG;
    tone(t + 0.045, 1175, 0.085, 'triangle', 0.075, g, 1.04);
    tone(t + 0.08, 1760, 0.11, 'sine', 0.065, g);
  },
  evade: (t) => {
    if (!sfxG) return;
    hiss(t, 0.085, 0.11, sfxG, 2400, 'bandpass');
    tone(t, 460, 0.08, 'sine', 0.055, sfxG, 1.75);
  },
  playerHit: (t) => {
    if (!sfxG) return;
    tone(t, 125, 0.1, 'triangle', 0.12, sfxG, 0.45);
    hiss(t, 0.045, 0.09, sfxG, 550, 'lowpass');
  },
  skill: (t) => {
    if (!sfxG) return;
    hiss(t, 0.22, 0.16, sfxG, 500, 'bandpass');
    tone(t, 300, 0.2, 'sawtooth', 0.07, sfxG, 2.2);
  },
  kill: (t) => {
    if (!sfxG) return;
    tone(t, 520, 0.12, 'triangle', 0.12, sfxG, 0.35);
    hiss(t, 0.05, 0.1, sfxG, 2500);
  },
  ok: (t) => arp(t, [660, 880], 0.07, 'triangle', 0.12, 0.14),
  err: (t) => sfxG && tone(t, 160, 0.14, 'square', 0.1, sfxG, 0.7),
  anvil: (t) => {
    if (!sfxG) return;
    hiss(t, 0.09, 0.3, sfxG, 1800);
    tone(t, 150, 0.12, 'square', 0.15, sfxG, 0.5);
    tone(t + 0.02, 1900, 0.1, 'triangle', 0.05, sfxG);
  },
  enhOk: (t) => arp(t + 0.05, [523, 659, 784, 1047, 1319, 1568], 0.07, 'square', 0.09, 0.2),
  enhFail: (t) => {
    if (!sfxG) return;
    tone(t + 0.05, 260, 0.45, 'sawtooth', 0.13, sfxG, 0.35);
    hiss(t + 0.05, 0.25, 0.12, sfxG, 400, 'lowpass');
  },
  level: (t) => arp(t, [523, 659, 784, 1047], 0.09, 'square', 0.1, 0.22),
  boss: (t) => {
    if (!sfxG) return;
    tone(t, 75, 0.9, 'sawtooth', 0.16, sfxG, 0.6);
    arp(t, [220, 165, 220, 165], 0.22, 'square', 0.08, 0.2);
  },
  bossDown: (t) => arp(t, [392, 523, 659, 784, 1047, 784, 1047, 1319], 0.1, 'square', 0.1, 0.24),
};

export function playSfx(name: string, gapMs = 0): void {
  if (!ctx || !prefs.sfx || ctx.state !== 'running') return;
  const fn = FX[name];
  if (!fn) return;
  const now = ctx.currentTime;
  if (gapMs && now - (lastPlayed[name] || 0) < gapMs / 1000) return;
  lastPlayed[name] = now;
  fn(now);
}

function tickAudio(): void {
  if (!ctx || !bgmG) return;
  if (!prefs.music || ctx.state !== 'running') return;
  const want = resolveDesiredBgmTrack();
  if (want.trackName !== trackName) {
    trackName = want.trackName;
    trackSpotId = want.spotId;
    step = 0;
    nextT = ctx.currentTime + 0.45;
    bgmG.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    if (fadeTimer) clearTimeout(fadeTimer);
    fadeTimer = setTimeout(applyGains, 400);
  } else if (want.spotId !== trackSpotId) {
    trackSpotId = want.spotId;
  }

  if (nextT < ctx.currentTime) nextT = ctx.currentTime + 0.05;
  const stepDur = getBgmStepDuration(trackName);
  while (trackName && nextT < ctx.currentTime + 0.22) {
    playComposedBgmStep(ctx, bgmG, noiseBuf, trackName, trackSpotId, step, nextT);
    nextT += stepDur;
    step++;
  }
}

export function updateSoundButtonLabel(): void {
  const b = document.getElementById('btn-sound-toggle');
  if (b) b.textContent = prefs.music || prefs.sfx ? 'Audio On' : 'Audio Off';
}

export const EmberAudio = {
  prefs,
  get(): AudioPrefs {
    return { ...prefs };
  },
  unlock(): void {
    initCtx();
    if (ctx && ctx.state === 'suspended' && !document.hidden) {
      void ctx.resume().then(applyGains);
    }
  },
  sfx(name: string, gapMs = 0): void {
    playSfx(name, gapMs);
  },
  menu(_open: boolean): void {
    tickAudio();
  },
  sync(): void {
    tickAudio();
  },
  set(o: Partial<AudioPrefs>): void {
    Object.assign(prefs, o);
    try {
      localStorage.setItem(AUDIO_KEY, JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
    applyGains();
    updateSoundButtonLabel();
  },
};

export function initAudioSystem(): void {
  updateSoundButtonLabel();
  if (initializedListeners) return;
  initializedListeners = true;

  if (!tickInterval) {
    tickInterval = setInterval(tickAudio, 50);
  }

  const wake = () => {
    initCtx();
    if (ctx && ctx.state === 'suspended' && !document.hidden) {
      void ctx.resume().then(applyGains);
    }
  };

  document.addEventListener('keydown', wake, true);
  document.addEventListener(
    'click',
    (e) => {
      wake();
      const target = e.target as HTMLElement | null;
      const b = target?.closest?.('button,.hx-card,label') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      playSfx(b.matches('.obs-cta') ? 'anvil' : b.matches('.hx-tab,.cmd-nav-btn,.em-btn') ? 'tab' : 'click', 40);
    },
    true,
  );

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend();
    else void ctx.resume().then(applyGains);
  });

  EmberEvents.on('skill:windup', ({ duration, tier }) => {
    if (!ctx || !sfxG || !prefs.sfx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const dur = Math.max(0.1, Math.min(0.55, duration * 0.85));
    const baseF = tier === 'awakening' ? 280 : tier === 'finisher' ? 320 : 380;
    const endSlide = tier === 'awakening' ? 2.1 : 1.75;
    const gain = tier === 'awakening' ? 0.055 : 0.036;
    tone(t, baseF, dur, 'sine', gain, sfxG, endSlide);
    hiss(t, dur * 0.7, gain * 0.9, sfxG, 1400, 'bandpass');
  });
  EmberEvents.on('skill:cast', ({ skill, hasFlow, chainCount, classId }) => {
    if (!ctx || !sfxG || !prefs.sfx || ctx.state !== 'running') return;
    playSkillSfx({ ctx, out: sfxG, noiseBuf }, skill, { hasFlow, chainCount, classId });
  });
  EmberEvents.on('enhance:result', ({ success }) => playSfx(success ? 'enhOk' : 'enhFail'));
  EmberEvents.on('toast:shown', ({ message, type }) => {
    if (/Enhancement (Succeeded|Failed)/.test(String(message))) return;
    if (type === 'error') playSfx('err');
    else if (type === 'success' || type === 'boss') playSfx('ok');
  });
  EmberEvents.on('combat:attack', ({ skill, hadCrit, isCrit }) => {
    if (!skill && ctx && sfxG && prefs.sfx && ctx.state === 'running') {
      playBasicAttackSfx({ ctx, out: sfxG, noiseBuf }, gameState.classId);
    }
    if (hadCrit || isCrit) playSfx('crit', 95);
  });
  EmberEvents.on('enemy:attack', ({ dodged, damage }) => {
    if (dodged) playSfx('evade', 140);
    else if (damage > 0) playSfx('playerHit', 180);
  });
  EmberEvents.on('enemy:defeated', ({ enemy }) => playSfx(enemy && enemy.isBoss ? 'bossDown' : 'kill', 50));
  EmberEvents.on('player:levelUp', () => playSfx('level'));
  EmberEvents.on('boss:spawned', () => playSfx('boss'));
}
