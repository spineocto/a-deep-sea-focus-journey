// focus-core 主入口
import { applyInk } from './ink.js';
import { AppState } from './state-machine.js';
import { createAppController } from './app-controller.js';
import { timer } from './timer.js';
import { demoMode } from './demo-mode.js';
import { storage } from './storage.js';
import { CREATURE_CARDS } from './codex-manager.js';
import { createDepthCalculator } from './depth-calculator.js';
import { createAudioController } from './audio.js';
import { createAmbientLayer, zoneIndexForDepth } from './ambient.js';
import { Config } from './config.js';
import {
  getDepthOverride,
  setDepthOverride,
  startPreview,
  applyUrlOverrides,
  initDebugControls,
  updateZoneTitle,
  buildDepthTicks,
  updateDepthTicks,
} from './preview.js';
import { CREATURE_ART } from './creature-art.js';
import paperUrl from '../art/out/paper.webp';
import { renderPageHtml, sampleDiveLogPage, exportPagePng, escapeHtml } from './dive-log-render.js';
import { shouldShowCover, COVER_TIMELINE, COVER_SESSION_KEY, BACK_COVER_TIMELINE } from './cover.js';
import { wrapText } from './dive-log.js';
import { formatLogDate, logFilename, type DiveLogPage } from './dive-log.js';
import { eyeCaption } from './session.js';
import eyeUrl from '../art/out/eye.webp';
import bellNormalUrl from '../art/out/bell-normal.webp';
import bellAlertUrl from '../art/out/bell-alert.webp';
import bellSleepingUrl from '../art/out/bell-sleeping.webp';

// 應用程式控制器實例
const appController = createAppController();
const depthCalculator = createDepthCalculator();
// 動效層：背景 crossfade + 雪 / 氣泡 / 光柱 / 呼吸光 / 聲納
// （背景 PNG 本身不動，動的是蓋在上面的透明層）
const ambient = createAmbientLayer();
const audio = createAudioController();

// 選定的時長（分鐘）
let selectedDuration: number | null = null;

// 追蹤上一次的狀態用於偵測卡片揭露
let previousState: AppState | null = null;
/** True from a round's end until its card and log page are closed. */
let breakClockHeld = false;
/** Debug: pin the eye level (?eye=1|2|3) regardless of real distractions. */
let eyeLevelOverride: number | null = null;
/**
 * Debug: show the ENDING screen (signal caption, CONTINUE / DIVE AGAIN) over
 * a real IDLE state. View only: its buttons just end the preview, they never
 * call the controller, so real depth and codex are untouched.
 */
let endingPreview = false;

/**
 * 更新按鈕顯示/隱藏狀態
 * 
 * 根據當前應用程式狀態決定哪些按鈕應該顯示
 * 
 * @param currentState - 當前的應用程式狀態
 * @param endingSeen - 是否已經看過 ENDING 狀態（用於顯示低調的 Dive Again 按鈕）
 */
export function updateButtonVisibility(currentState: AppState, endingSeen: boolean, atSurface = false): void {
  // 取得 DOM 元素參照
  const durationSelection = document.getElementById('duration-selection');
  const startButton = document.getElementById('start-button');
  const abandonButton = document.getElementById('abandon-button');
  const skipBreakButton = document.getElementById('skip-break-button');
  const endingConfirmButton = document.getElementById('ending-confirm-button');
  const diveAgainButton = document.getElementById('dive-again-button');
  const diveAgainSubtleButton = document.getElementById('dive-again-subtle-button');
  const testDistractionButton = document.getElementById('test-distraction-button') as HTMLButtonElement | null;
  const demoModeToggle = document.getElementById('demo-mode-toggle') as HTMLButtonElement | null;
  const clearDataButton = document.getElementById('clear-data-button') as HTMLButtonElement | null;

  // 隱藏所有按鈕（預設）
  durationSelection?.classList.add('hidden');
  startButton?.classList.add('hidden');
  abandonButton?.classList.add('hidden');
  skipBreakButton?.classList.add('hidden');
  endingConfirmButton?.classList.add('hidden');
  diveAgainButton?.classList.add('hidden');
  diveAgainSubtleButton?.classList.add('hidden');

  // 根據狀態顯示對應的按鈕
  switch (currentState) {
    case AppState.IDLE:
      // IDLE: 顯示時長選擇、START 按鈕、測試/清除按鈕
      durationSelection?.classList.remove('hidden');
      startButton?.classList.remove('hidden');
      
      // 如果已經看過 ENDING，顯示低調的 Dive Again 按鈕（已回到海面時不顯示）
      if (endingSeen && !atSurface) {
        diveAgainSubtleButton?.classList.remove('hidden');
      }
      break;

    case AppState.FOCUSING:
      // FOCUSING: 顯示 ABANDON 按鈕
      abandonButton?.classList.remove('hidden');
      break;

    case AppState.DISTRACTED:
      // DISTRACTED: 可以放棄
      abandonButton?.classList.remove('hidden');
      break;

    case AppState.SHORT_BREAK:
    case AppState.LONG_BREAK:
      // 休息狀態: 顯示 SKIP BREAK 按鈕
      skipBreakButton?.classList.remove('hidden');
      break;

    case AppState.ENDING:
      // ENDING: 顯示 CONFIRM 和主要的 DIVE AGAIN 按鈕
      endingConfirmButton?.classList.remove('hidden');
      diveAgainButton?.classList.remove('hidden');
      break;
  }

  // Demo Mode 切換和清除資料按鈕只在 IDLE 狀態可用
  if (demoModeToggle) {
    if (currentState === AppState.IDLE) {
      demoModeToggle.disabled = false;
    } else {
      demoModeToggle.disabled = true;
    }
  }

  // 測試分心按鈕只在 FOCUSING 狀態可用
  if (testDistractionButton) {
    if (currentState === AppState.FOCUSING) {
      testDistractionButton.disabled = false;
    } else {
      testDistractionButton.disabled = true;
    }
  }

  // 清除資料按鈕只在 IDLE 狀態可用
  if (clearDataButton) {
    if (currentState === AppState.IDLE) {
      clearDataButton.disabled = false;
    } else {
      clearDataButton.disabled = true;
    }
  }
  
  // START stays enabled even with no duration selected, so the click can
  // show a gentle hint (pulse the duration row) rather than doing nothing.
  if (startButton) {
    (startButton as HTMLButtonElement).disabled = false;
  }
}

const OXYGEN_DRAIN = 0.65; // oxygen never drops below 35% during a round

/**
 * The round number shown to the player (1-based). Before and during a dive it
 * is the round being dived (completed + 1), so the first dive reads ROUND 1,
 * not ROUND 0. During a break or the ending it is the round just finished.
 */
export function roundNumberFor(currentState: AppState, completedRounds: number): number {
  const justFinished =
    currentState === AppState.SHORT_BREAK ||
    currentState === AppState.LONG_BREAK ||
    currentState === AppState.ENDING;
  return justFinished ? Math.max(1, completedRounds) : completedRounds + 1;
}
let lastOxygen = 1;
// Render caches. Start (and reset) at a value no real list produces: '' is
// the key of an empty list, so starting there skipped the first render and
// a brand-new player saw an empty codex with no locked silhouettes.
let codexKey = '__stale__';
/** When true, updateUI leaves the codex drawer alone (debug showcase). */
let codexShowcaseLock = false;
let firstPaint = true;
let prevDepthForRate = 0;
let prevRateTime = 0;

const CAPTIONS: Record<AppState, string> = {
  [AppState.IDLE]: 'READY',
  [AppState.FOCUSING]: 'DESCENDING',
  [AppState.DISTRACTED]: 'WARNING: SOMETHING IS WATCHING YOU',
  [AppState.SHORT_BREAK]: 'OXYGEN REFILLING',
  [AppState.LONG_BREAK]: 'DOCKED BESIDE THE WRECK',
  [AppState.ENDING]: 'SIGNAL DETECTED BELOW THE KNOWN DEPTH.',
};

function setText(id: string, text: string): void {
  const el = document.getElementById(id);
  if (el && el.textContent !== text) el.textContent = text;
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function renderCodex(unlocked: { cardId: string; obtainedCount: number }[]): void {
  const key = unlocked.map(u => `${u.cardId}:${u.obtainedCount}`).join('|');
  if (key === codexKey) return;
  codexKey = key;
  // Count only ids this build knows: an old save may carry ids from an
  // earlier card list, and those must not inflate the count.
  const known = CREATURE_CARDS.filter(c => unlocked.some(u => u.cardId === c.id)).length;
  setText('codex-count', `${known}/${CREATURE_CARDS.length}`);
  const list = document.getElementById('codex-display');
  if (!list) return;
  list.innerHTML = CREATURE_CARDS.map(card => {
    const hit = unlocked.find(u => u.cardId === card.id);
    const art = CREATURE_ART[card.id] ?? '';
    if (!hit) {
      return `<div class="codex-item locked"><div class="codex-art"><img src="${art}" alt="" /><span class="codex-q">?</span></div><span class="codex-item-name">Unknown</span><span class="codex-item-sub">${card.zone}</span></div>`;
    }
    return `<div class="codex-item"><div class="codex-art lit"><img src="${art}" alt="${card.commonNameEn}" /></div><span class="codex-item-name" title="${card.commonNameEn}">${card.commonNameEn}</span><span class="codex-item-sub">${card.zone} <span class="num">x${hit.obtainedCount}</span></span></div>`;
  }).join('');
}

/**
 * Debug-only codex showcase. Renders a synthetic unlocked list into the
 * drawer and opens it, WITHOUT touching real storage. 'all' unlocks every
 * card; 'mixed' unlocks the first four and leaves the rest as silhouettes.
 */
export function showcaseCodex(mode: 'all' | 'mixed', open: (v: boolean) => void): void {
  const cards = mode === 'all' ? CREATURE_CARDS : CREATURE_CARDS.slice(0, 4);
  codexShowcaseLock = true;
  codexKey = '__showcase__' + mode; // bypass the real-state cache
  renderCodex(cards.map(c => ({ cardId: c.id, obtainedCount: 1 })));
  open(true);
}

/**
 * 更新 UI 顯示
 */
function updateUI(): void {
  const state = appController.getState();
  const realState = state.stateMachine.getState();
  // The debug ending preview only dresses up IDLE (see endingPreview).
  if (endingPreview && realState !== AppState.IDLE) endingPreview = false;
  const currentState = endingPreview ? AppState.ENDING : realState;
  const timerState = state.timerState;
  const depthState = state.depthState;
  
  // A finished round shows the card it drew: a new species, or a duplicate
  // record when every reached zone is already logged.
  if (previousState === AppState.FOCUSING &&
      (currentState === AppState.SHORT_BREAK ||
       currentState === AppState.LONG_BREAK ||
       currentState === AppState.ENDING)) {
    const drawn = appController.consumeLastRoundCard();
    if (drawn) {
      // Reading the card and the log page should not use up the break.
      breakClockHeld = currentState !== AppState.ENDING;
      if (breakClockHeld) appController.holdBreakClock();
      showCardReveal(drawn.cardId, drawn.isDuplicate);
    }
  }

  // Coming back after a distraction: the ink recedes and the companion peeks out.
  if (previousState === AppState.DISTRACTED && currentState === AppState.FOCUSING) {
    playReturn();
  }

  // 更新前一次狀態
  previousState = currentState;
  
  const now = Date.now();
  const scene = document.getElementById('app');
  const realDepth = depthCalculator.getCurrentTotalDepth(depthState);
  // In debug/preview a depth override drives the whole scene without
  // touching game state; otherwise the scene follows the real depth.
  const override = getDepthOverride();
  const currentDepth = override ?? realDepth;
  const zoneIdx = zoneIndexForDepth(currentDepth);
  const breakInfo = appController.getBreakProgress();

  // 1. Caption under the timer. The two English system lines are fixed
  //    (never reworded), see .kiro/steering/product.md.
  setText(
    'state-display',
    currentState === AppState.DISTRACTED
      ? eyeCaption(eyeLevelOverride ?? state.session.eyeLevel)
      : CAPTIONS[currentState],
  );

  // 2. Timer: remaining focus time, remaining break time, or the chosen length.
  let timeText = '--:--';
  let remainingMs: number | null = null;
  if (timerState && (currentState === AppState.FOCUSING || currentState === AppState.DISTRACTED)) {
    remainingMs = timer.getRemainingTime(timerState, now);
  } else if (breakInfo) {
    remainingMs = breakInfo.remainingMs;
  } else if (currentState === AppState.IDLE && selectedDuration !== null) {
    remainingMs = selectedDuration * 60 * 1000;
  }
  if (remainingMs !== null) {
    timeText = formatClock(remainingMs);
  }
  setText('time-display', timeText);

  // 3. Oxygen ring: drains slowly while focusing (never below 35%, never
  //    forces a stop), refills during a break.
  let oxygen = 1;
  if (timerState && (currentState === AppState.FOCUSING || currentState === AppState.DISTRACTED)) {
    const total = timerState.selectedDurationMs;
    const progress = total > 0 ? 1 - Math.max(0, remainingMs ?? 0) / total : 0;
    oxygen = 1 - OXYGEN_DRAIN * Math.min(1, Math.max(0, progress));
    lastOxygen = oxygen;
  } else if (breakInfo && breakInfo.durationMs > 0) {
    const refill = 1 - breakInfo.remainingMs / breakInfo.durationMs;
    oxygen = lastOxygen + (1 - lastOxygen) * Math.min(1, Math.max(0, refill));
  } else {
    lastOxygen = 1;
  }
  scene?.style.setProperty('--oxygen', oxygen.toFixed(4));

  // 4. Depth readouts + the hairline marker on the left edge.
  setText('total-depth-display', `${Math.floor(currentDepth).toLocaleString('en-US')} m`);
  const netDescent = Math.max(0, depthState.roundDescentDepth - depthState.roundRisePenalty);
  setText('descent-depth-display', `${Math.floor(netDescent)} m`);
  document.getElementById('descent-wrap')?.classList.toggle(
    'hidden',
    !(currentState === AppState.FOCUSING || currentState === AppState.DISTRACTED),
  );
  setText('zone-display', depthCalculator.getZone(currentDepth));
  setText('rounds-display', roundNumberFor(currentState, state.completedRounds).toString());
  const pct = Math.min(100, (currentDepth / Config.targetDepth) * 100);
  scene?.style.setProperty('--depth-pct', pct.toFixed(3));

  // Continuous depth grading (0..1): the scene darkens, the light cone
  // narrows and the vignette tightens smoothly instead of in zone steps.
  const depthNorm = Math.min(1, currentDepth / Config.targetDepth);
  scene?.style.setProperty('--depth', depthNorm.toFixed(4));
  // Cable pays out as the bell sinks (scrolls the cable texture upward).
  document.documentElement.style.setProperty('--descend-px', `${(currentDepth % 1000).toFixed(1)}`);
  // Depth tick marks scroll upward behind the scene.
  updateDepthTicks(currentDepth);

  // 5. Scene attributes: CSS reads these for mood, zone and state.
  if (scene) {
    scene.setAttribute('data-state', currentState);
    scene.setAttribute('data-zone', String(zoneIdx));
    const mood =
      currentState === AppState.DISTRACTED
        ? 'alert'
        : currentState === AppState.SHORT_BREAK || currentState === AppState.LONG_BREAK
          ? 'sleeping'
          : 'normal';
    scene.setAttribute('data-mood', mood);
    // Escalating eye: how close the watcher is (0..3), driven by the session.
    // A debug override (?eye=1|2|3) pins it for screenshots.
    const eyeLevel = eyeLevelOverride ?? state.session.eyeLevel;
    scene.setAttribute('data-eye', String(eyeLevel));
    scene.classList.toggle('eye-demo', eyeLevelOverride !== null);
  }

  // Quiet zone title on zone entry.
  updateZoneTitle(zoneIdx, firstPaint);
  firstPaint = false;

  // Ambience plays while actively focusing, or while a debug/preview depth
  // override is set (so each zone can be auditioned). Its character follows
  // the zone.
  audio.setZone(zoneIdx);
  if (
    currentState === AppState.FOCUSING ||
    currentState === AppState.DISTRACTED ||
    override !== null
  ) {
    audio.startAmbience();
  } else {
    audio.stopAmbience();
  }

  // 6. Codex list (only re-rendered when it changes; skipped while the
  //    debug codex showcase has taken over the drawer).
  if (!codexShowcaseLock) renderCodex(state.codexState.unlockedCards);

  // 7. Demo mode indicator.
  document.getElementById('demo-indicator')?.classList.toggle('active', state.isDemoMode);

  // 8. Document title doubles as a quiet timer.
  document.title =
    remainingMs !== null && currentState !== AppState.IDLE
      ? `${timeText} - Deep Sea Focus Journey`
      : 'Deep Sea Focus Journey';

  // 9. 更新動效層：用當前顯示深度（含 debug/preview override），
  // 這樣專注進行中或預覽時背景就會慢慢下沉、慢慢變暗。
  // Descent rate (m/s) drives the upward drift speed of marine snow.
  let descentRate = 0;
  if (prevRateTime > 0) {
    const dt = (now - prevRateTime) / 1000;
    if (dt > 0) descentRate = (currentDepth - prevDepthForRate) / dt;
  }
  prevDepthForRate = currentDepth;
  prevRateTime = now;
  ambient.update(currentDepth, currentState, now, descentRate);

  // 10. 更新按鈕可見性
  updateButtonVisibility(currentState, state.endingSeen, depthState.totalDepth <= 0);

  // 11. Focus-goal slip: editable before the dive, pinned faintly during it.
  const goal = state.session.focusGoal;
  document.getElementById('goal-slip')?.classList.toggle('hidden', currentState !== AppState.IDLE);
  const diving = currentState === AppState.FOCUSING || currentState === AppState.DISTRACTED;
  const pin = document.getElementById('goal-pin');
  if (pin) {
    pin.classList.toggle('show', diving && goal.length > 0);
    renderGoalPin(goal);
  }
  // 12. Dive log: the Log tab follows real state; a fresh page opens after the card.
  if (!logShowcaseLock) renderLogList(state.diveLog);
  showPendingDiveLog();
  const goalInput = document.getElementById('goal-input') as HTMLTextAreaElement | null;
  if (goalInput && document.activeElement !== goalInput && goalInput.value !== goal) {
    goalInput.value = goal;
    goalInput.dispatchEvent(new Event('focus')); // re-fit the slip to the restored text
  }
}

/**
 * 顯示卡片揭露模態框
 */
let glanceTimer: number | null = null;
/** Slow turn-and-glance of the companion; CSS does the motion via .glance. */
function glanceCompanion(): void {
  const scene = document.getElementById('app');
  if (!scene) return;
  scene.classList.remove('glance');
  void scene.offsetWidth;
  scene.classList.add('glance');
  if (glanceTimer !== null) clearTimeout(glanceTimer);
  glanceTimer = window.setTimeout(() => scene.classList.remove('glance'), 6500);
}

function showCardReveal(cardId: string, isDuplicate: boolean, instant = false): void {
  const card = CREATURE_CARDS.find(c => c.id === cardId);
  if (!card) return;

  // The companion turns to look when a new creature is logged.
  glanceCompanion();

  const modal = document.getElementById('card-reveal');
  const cardName = document.getElementById('card-name');
  const cardScientificName = document.getElementById('card-scientific-name');
  const cardZone = document.getElementById('card-zone');
  const cardDepthRange = document.getElementById('card-depth-range');
  const cardFacts = document.getElementById('card-facts');
  
  if (!modal || !cardName || !cardScientificName || !cardZone || !cardDepthRange || !cardFacts) {
    return;
  }
  
  // 設定卡片內容
  setText('card-kicker', isDuplicate ? 'FIELD LOG / DUPLICATE RECORD' : 'FIELD LOG / NEW SPECIES');
  cardName.textContent = card.commonNameEn;
  setText('card-zh', card.commonNameZh);
  cardScientificName.textContent = card.scientificName;
  cardZone.textContent = card.zone;
  cardDepthRange.textContent = card.depthRange;
  cardFacts.textContent = card.facts;

  // Searchlight reveal: new species get the sweep, duplicates show lit at once.
  const art = CREATURE_ART[card.id] ?? '';
  const stage = document.getElementById('card-art');
  (document.getElementById('card-art-sil') as HTMLImageElement | null)?.setAttribute('src', art);
  (document.getElementById('card-art-ink') as HTMLImageElement | null)?.setAttribute('src', art);
  (document.getElementById('card-art-lit') as HTMLImageElement | null)?.setAttribute('src', art);
  if (stage) {
    stage.classList.remove('reveal-run', 'reveal-done');
    void stage.offsetWidth; // restart the CSS animation
    stage.classList.add(isDuplicate || instant ? 'reveal-done' : 'reveal-run');
  }
  // The ending card is followed by the final fixed line.
  const signal = document.getElementById('card-signal');
  signal?.classList.toggle('hidden', !card.isEndingCard);

  // 顯示模態框
  audio.ping();
  modal.classList.add('active');
}

/**
 * 隱藏卡片揭露模態框
 */
function hideCardReveal(): void {
  const modal = document.getElementById('card-reveal');
  if (modal) {
    modal.classList.remove('active');
  }
  showPendingDiveLog();
  releaseBreakClock();
}

/** Once nothing from the finished round is on screen, the break starts counting. */
function releaseBreakClock(): void {
  if (!breakClockHeld) return;
  if (document.getElementById('card-reveal')?.classList.contains('active')) return;
  if (document.getElementById('dive-log')?.classList.contains('active')) return;
  breakClockHeld = false;
  appController.restartBreakClock();
}

// ---- Storybook cover -------------------------------------------------------

let coverTimers: number[] = [];

/** Run the cover: hold closed, open onto Chapter I, fade out. Click or any key skips. */
function playCover(): void {
  const cover = document.getElementById('cover');
  if (!cover) return;
  coverTimers.forEach(clearTimeout);
  cover.classList.remove('opening', 'leaving');
  cover.classList.add('active');
  const finish = (): void => {
    coverTimers.forEach(clearTimeout);
    coverTimers = [];
    cover.classList.remove('active', 'opening', 'leaving');
    window.removeEventListener('keydown', skip, true);
    cover.removeEventListener('click', skip);
  };
  const skip = (): void => {
    if (cover.classList.contains('leaving')) return;
    cover.classList.add('opening', 'leaving');
    coverTimers.forEach(clearTimeout);
    coverTimers = [window.setTimeout(finish, 900)];
  };
  window.addEventListener('keydown', skip, true);
  cover.addEventListener('click', skip);
  coverTimers = [
    window.setTimeout(() => cover.classList.add('opening'), COVER_TIMELINE.openAt),
    window.setTimeout(() => cover.classList.add('leaving'), COVER_TIMELINE.fadeAt),
    window.setTimeout(finish, COVER_TIMELINE.doneAt),
  ];
  try { sessionStorage.setItem(COVER_SESSION_KEY, '1'); } catch { /* private mode */ }
}

let backCoverTimers: number[] = [];
let backCoverPlaying = false;

/**
 * The ending's closing beat: show the last page, swing the board shut onto
 * the back cover, wait for a key or click ("surface"), fade, then onDone.
 * A key or click before the board has closed just finishes the close.
 */
function playBackCover(onDone: () => void = () => {}): void {
  const el = document.getElementById('back-cover');
  if (!el || backCoverPlaying) return;
  backCoverPlaying = true;
  backCoverTimers.forEach(clearTimeout);
  el.classList.remove('closing', 'closed', 'leaving');
  el.classList.add('active');
  const startedAt = Date.now();
  const finish = (): void => {
    backCoverTimers.forEach(clearTimeout);
    backCoverTimers = [];
    el.classList.remove('active', 'closing', 'closed', 'leaving');
    window.removeEventListener('keydown', onInput, true);
    el.removeEventListener('click', onInput);
    backCoverPlaying = false;
    onDone();
  };
  const onInput = (e: Event): void => {
    e.stopPropagation(); // keys here belong to the book (not Esc / Shift+D)
    if (Date.now() - startedAt < BACK_COVER_TIMELINE.inputAfter) return;
    if (el.classList.contains('leaving')) return;
    if (!el.classList.contains('closed')) {
      backCoverTimers.forEach(clearTimeout);
      backCoverTimers = [];
      el.classList.add('closing', 'closed');
      return;
    }
    el.classList.add('leaving');
    backCoverTimers = [window.setTimeout(finish, BACK_COVER_TIMELINE.leaveMs)];
  };
  window.addEventListener('keydown', onInput, true);
  el.addEventListener('click', onInput);
  backCoverTimers = [
    window.setTimeout(() => el.classList.add('closing'), BACK_COVER_TIMELINE.closeAt),
    window.setTimeout(() => el.classList.add('closed'), BACK_COVER_TIMELINE.closedAt),
  ];
}

// ---- Return reaction -------------------------------------------------------

let returnTimer: number | null = null;
const RETURN_MS = 8000;

/**
 * The reaction when the user comes back after looking away: ink recedes slowly,
 * the octopus peeks out, the cable creaks (sound only if on) and a handwritten
 * line appears. Pure presentation: it never touches the timer or state.
 */
function playReturn(): void {
  const scene = document.getElementById('app');
  if (!scene) return;
  scene.classList.remove('returning');
  void scene.offsetWidth; // restart the CSS animations
  scene.classList.add('returning');
  audio.creak();
  if (returnTimer !== null) clearTimeout(returnTimer);
  returnTimer = window.setTimeout(() => scene.classList.remove('returning'), RETURN_MS);
}

// ---- Pinned goal slip ----------------------------------------------------

const GOAL_PIN_FONT = "500 17px Caveat, 'Jason Handwriting 7', 'Bradley Hand', cursive";
const GOAL_PIN_TEXT_WIDTH = 224; // pin max-width minus its horizontal padding
let goalPinKey = '';
let goalPinCtx: CanvasRenderingContext2D | null = null;

/**
 * Show the goal on the pinned slip as at most two lines, wrapped at word
 * boundaries with an ellipsis on line 2 if it is still too long. Measured
 * with the same font the slip uses, so the lines match what is drawn.
 */
function renderGoalPin(goal: string): void {
  if (goal === goalPinKey) return;
  goalPinKey = goal;
  const host = document.getElementById('goal-pin-text');
  if (!host) return;
  goalPinCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = goalPinCtx;
  let lines: string[] = [goal];
  if (ctx) {
    ctx.font = GOAL_PIN_FONT;
    lines = wrapText((t) => ctx.measureText(t).width, goal, GOAL_PIN_TEXT_WIDTH, 2);
  }
  host.replaceChildren(
    ...lines.map((line) => {
      const el = document.createElement('span');
      el.className = 'goal-pin-line';
      el.textContent = line;
      return el;
    }),
  );
}
// Re-measure once the handwriting font has loaded.
if (typeof document !== 'undefined' && document.fonts) {
  void document.fonts.ready.then(() => { goalPinKey = ''; });
}

// ---- Dive log -------------------------------------------------------------

let pendingLogPage: DiveLogPage | null = null;
let shownLogPage: DiveLogPage | null = null;
let logKey = '__stale__';
let logShowcaseLock = false;

function showDiveLog(page: DiveLogPage): void {
  const host = document.getElementById('dive-log-page');
  const overlay = document.getElementById('dive-log');
  if (!host || !overlay) return;
  shownLogPage = page;
  host.innerHTML = renderPageHtml(page, CREATURE_ART[page.sketchCardId]);
  overlay.classList.add('active');
}

/** Runs once when the open log page is closed (the ending closes the book next). */
let afterLogClose: (() => void) | null = null;

function hideDiveLog(): void {
  document.getElementById('dive-log')?.classList.remove('active');
  shownLogPage = null;
  releaseBreakClock();
  const next = afterLogClose;
  afterLogClose = null;
  next?.();
}

/** Show the page written at the end of a round, once no card is on screen. */
function showPendingDiveLog(): void {
  if (!pendingLogPage) return;
  if (document.getElementById('card-reveal')?.classList.contains('active')) return;
  // The ending's back cover and CONTINUE / DIVE AGAIN come first; the page waits.
  if (appController.getState().stateMachine.getState() === AppState.ENDING) return;
  const page = pendingLogPage;
  pendingLogPage = null;
  showDiveLog(page);
}

async function saveDiveLogPage(): Promise<void> {
  const page = shownLogPage;
  if (!page) return;
  const blob = await exportPagePng(page, CREATURE_ART[page.sketchCardId], paperUrl);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = logFilename(page);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function renderLogList(pages: readonly DiveLogPage[]): void {
  const key = pages.map(p => p.id).join('|');
  if (key === logKey) return;
  logKey = key;
  const list = document.getElementById('log-display');
  if (!list) return;
  if (pages.length === 0) {
    list.innerHTML = '<p class="log-empty">No pages yet. Each finished dive writes one.</p>';
    return;
  }
  list.innerHTML = pages.map(p =>
    `<button class="log-entry" data-log-id="${p.id}">` +
    `<span class="log-entry-date">${escapeHtml(formatLogDate(p.at))}</span>` +
    `<span class="log-entry-goal">${escapeHtml(p.goal !== '' ? p.goal : 'no goal written')}</span>` +
    `<span class="log-entry-meta"><span class="num">${p.depth.toLocaleString('en-US')}</span> m, ${escapeHtml(p.zone)}</span>` +
    `</button>`
  ).join('');
}

/** Debug: fill the Log tab with sample pages without touching storage. */
function sampleLogPages(): DiveLogPage[] {
  const base = sampleDiveLogPage();
  const day = 86_400_000;
  return [
    base,
    { ...base, id: 2, at: base.at - day, goal: 'Reply to every open email', depth: 620, zone: 'Twilight', chapter: 2, creatures: ['Moon Jellyfish'], distractions: 0, eyePeak: 0, sketchCardId: 'moon-jellyfish' },
    { ...base, id: 3, at: base.at - 2 * day, goal: '', depth: 310, zone: 'Sunlit', chapter: 1, creatures: [], distractions: 1, eyePeak: 1, sketchCardId: '' },
  ];
}

/**
 * 手動觸發分心測試
 * 
 * 模擬隱藏 6 秒（超過 5 秒閾值）的分心事件。
 * 只在 FOCUSING 狀態可用。
 */
function handleTestDistraction(): void {
  // Goes through the controller so it changes the real state, exactly like a
  // hidden tab. (Mutating the getState() snapshot here used to leave the
  // timer marked "hidden" forever, freezing the round at its full length.)
  if (!appController.triggerTestDistraction()) {
    console.warn('Test distraction only available in FOCUSING state');
  }
}

/**
 * RAF 循環
 */
function rafLoop(): void {
  // 更新應用程式控制器
  appController.update();
  
  // 更新 UI
  updateUI();
  
  // 繼續循環
  requestAnimationFrame(rafLoop);
}

/**
 * 初始化應用程式
 */
function initApp(): void {
  // 00. Hand-drawn line work for the companion (static, once).
  applyInk(document);

  // 00. Bell sprites
  const sprites: Array<[string, string]> = [
    ['bell-normal', bellNormalUrl],
    ['bell-alert', bellAlertUrl],
    ['bell-sleeping', bellSleepingUrl],
    ['eye-far', eyeUrl],
    ['eye-giant', eyeUrl],
  ];
  for (const [id, url] of sprites) {
    const img = document.getElementById(id) as HTMLImageElement | null;
    if (img) img.src = url;
  }

  // 00b. Debug panel: hidden unless ?debug=1 or Shift+D. Codex drawer toggle.
  const urlParams = new URLSearchParams(window.location.search);
  const debugPanel = document.getElementById('debug-panel');
  const debugOn = urlParams.get('debug') === '1';
  if (debugOn) {
    debugPanel?.classList.remove('hidden');
  }
  initDebugControls();
  buildDepthTicks();
  // URL entry points for jumping straight to a depth/zone/ending.
  applyUrlOverrides(urlParams);
  // ?preview=1 auto-animates the whole descent in ~60 s.
  if (urlParams.get('preview') === '1') {
    debugPanel?.classList.remove('hidden');
    startPreview();
  }
  window.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey) {
      debugPanel?.classList.toggle('hidden');
    }
    if (e.key === 'Escape') resetDebugView();
  });
  const codexToggle = document.getElementById('codex-toggle');
  const codexPanel = document.getElementById('codex-panel');
  const setCodexOpen = (open: boolean): void => {
    if (!codexPanel) return;
    codexPanel.hidden = !open;
    codexToggle?.setAttribute('aria-expanded', String(open));
    // Phones: the drawer covers the header, so its buttons step aside (hud.css).
    document.getElementById('app')?.classList.toggle('codex-open', open);
  };
  codexToggle?.addEventListener('click', () => setCodexOpen(codexPanel?.hidden ?? false));
  document.getElementById('codex-close')?.addEventListener('click', () => setCodexOpen(false));

  // Codex drawer tabs: creatures / dive log.
  const setCodexTab = (tab: 'creatures' | 'log'): void => {
    const isLog = tab === 'log';
    document.getElementById('codex-display')?.toggleAttribute('hidden', isLog);
    document.getElementById('log-display')?.toggleAttribute('hidden', !isLog);
    const tc = document.getElementById('tab-creatures');
    const tl = document.getElementById('tab-log');
    tc?.setAttribute('aria-selected', String(!isLog));
    tl?.setAttribute('aria-selected', String(isLog));
    tc?.classList.toggle('faint', isLog);
    tl?.classList.toggle('faint', !isLog);
  };
  document.getElementById('tab-creatures')?.addEventListener('click', () => setCodexTab('creatures'));
  document.getElementById('tab-log')?.addEventListener('click', () => setCodexTab('log'));
  document.getElementById('log-display')?.addEventListener('click', (e) => {
    const entry = (e.target as HTMLElement).closest<HTMLElement>('[data-log-id]');
    if (!entry) return;
    const id = Number(entry.dataset['logId']);
    const pages = logShowcaseLock ? sampleLogPages() : appController.getState().diveLog;
    const page = pages.find(p => p.id === id);
    if (page) showDiveLog(page);
  });

  // Cover: once per session; ?debug=1&cover=1 always (and the debug button replays it).
  let coverSeen = false;
  try { coverSeen = sessionStorage.getItem(COVER_SESSION_KEY) === '1'; } catch { /* private mode */ }
  document.getElementById('debug-cover')?.addEventListener('click', playCover);
  if (shouldShowCover({
    debug: debugOn,
    forced: urlParams.get('cover') === '1',
    seenThisSession: coverSeen,
    idle: appController.getState().stateMachine.getState() === AppState.IDLE,
  })) {
    playCover();
  }

  // Debug: ?debug=1&return=1 holds the ink in, then plays the return reaction.
  let returnDemoTimer: number | null = null;
  const playReturnDemo = (): void => {
    clearSceneDemos();
    const scene = document.getElementById('app');
    scene?.classList.add('ink-demo');
    returnDemoTimer = window.setTimeout(() => {
      returnDemoTimer = null;
      scene?.classList.remove('ink-demo');
      playReturn();
    }, 1800);
  };
  document.getElementById('debug-return')?.addEventListener('click', playReturnDemo);
  if (debugOn && urlParams.get('return') === '1') window.setTimeout(playReturnDemo, 500);

  // Dive-log overlay buttons; a new page from a finished round waits for the card.
  document.getElementById('dive-log-close')?.addEventListener('click', hideDiveLog);
  document.getElementById('dive-log-save')?.addEventListener('click', () => { void saveDiveLogPage(); });
  appController.onDiveLogPage((page) => { pendingLogPage = page; });

  // Debug: ?debug=1&log=1 shows a sample page; ?log=tab fills the Log tab with samples.
  const showSampleLog = (): void => showDiveLog(sampleDiveLogPage());
  const showSampleLogTab = (): void => {
    logShowcaseLock = true;
    logKey = '';
    renderLogList(sampleLogPages());
    setCodexTab('log');
    setCodexOpen(true);
  };
  document.getElementById('debug-log')?.addEventListener('click', showSampleLog);
  const logParam = urlParams.get('log');
  if (debugOn && logParam === '1') window.setTimeout(showSampleLog, 400);
  if (debugOn && logParam === 'tab') window.setTimeout(showSampleLogTab, 400);

  // Debug codex showcase: open the drawer with a synthetic unlocked list,
  // via the debug buttons or ?codex=all / ?codex=mixed. Closing releases it.
  // Reset the caches to a value no real list can produce ('' is the real
  // key for an empty list, so it would leave the showcase on screen).
  const releaseAndClose = (): void => {
    codexShowcaseLock = false;
    codexKey = '__stale__';
    logShowcaseLock = false;
    logKey = '__stale__';
    setCodexOpen(false);
  };
  document.getElementById('codex-close')?.addEventListener('click', releaseAndClose);
  document.getElementById('codex-show-all')?.addEventListener('click', () => showcaseCodex('all', setCodexOpen));
  document.getElementById('codex-show-mixed')?.addEventListener('click', () => showcaseCodex('mixed', setCodexOpen));
  const codexParam = urlParams.get('codex');
  if (codexParam === 'all' || codexParam === 'mixed') {
    debugPanel?.classList.remove('hidden');
    showcaseCodex(codexParam, setCodexOpen);
  }
  // Debug-only hook: open a specific creature card by id, for screenshots.
  // isDuplicate=true shows it fully "inked in"; false runs the ink-in sweep.
  if (debugOn || codexParam) {
    (window as unknown as { __debugCard?: (id: string, dup?: boolean) => void }).__debugCard = (
      id: string,
      dup = false,
    ): void => showCardReveal(id, false, !dup ? false : true);
  }

  // Debug: replay the full unlock (ink-in, then colour wash) on a card without
  // touching game state. Button "Play unlock" cycles through every card;
  // ?debug=1&reveal=1 plays the first one on load, ?reveal=<card id> picks one.
  let unlockDemoIdx = 0;
  let debugCardOpen = false;
  document.getElementById('card-close-button')?.addEventListener('click', () => { debugCardOpen = false; });
  const playUnlock = (id?: string): void => {
    debugCardOpen = true;
    const card = (id ? CREATURE_CARDS.find(c => c.id === id) : undefined) ?? CREATURE_CARDS[unlockDemoIdx % CREATURE_CARDS.length];
    if (!card) return;
    if (!id) unlockDemoIdx += 1;
    showCardReveal(card.id, false);
  };
  document.getElementById('play-unlock')?.addEventListener('click', () => playUnlock());
  // Debug "Ending": preview.ts moves the scene to 10,900 m; here we also play
  // the ending card (amphipods + the final signal line), and after CONTINUE
  // the ending screen, like the real ending. From IDLE only for the screen
  // (mid-dive it would hide a running timer); game state is untouched.
  let endingPreviewPending = false;
  document.getElementById('jump-ending')?.addEventListener('click', () => {
    const endingCard = CREATURE_CARDS.find(c => c.isEndingCard);
    endingPreview = false;
    endingPreviewPending =
      appController.getState().stateMachine.getState() === AppState.IDLE;
    if (endingCard) window.setTimeout(() => playUnlock(endingCard.id), 1200);
  });
  document.getElementById('card-close-button')?.addEventListener('click', () => {
    if (endingPreviewPending) {
      // Debug preview: close the book, then dress IDLE up as the ending screen.
      endingPreviewPending = false;
      playBackCover(() => {
        endingPreview = true;
        updateUI();
      });
      return;
    }
    // Real ending (first time at 10,900 m): the book closes over the
    // ENDING screen, which is already waiting underneath.
    const realState = appController.getState().stateMachine.getState();
    // The last log page comes first, then the book shuts, so CONTINUE goes
    // straight back to the sea instead of reopening the finished round.
    if (realState === AppState.ENDING && !document.getElementById('card-signal')?.classList.contains('hidden')) {
      const lastPage = pendingLogPage;
      if (lastPage) {
        pendingLogPage = null;
        afterLogClose = () => playBackCover();
        showDiveLog(lastPage);
      } else {
        playBackCover();
      }
    }
  });
  const revealParam = urlParams.get('reveal');
  if (debugOn && revealParam) {
    window.setTimeout(() => playUnlock(revealParam === '1' ? CREATURE_CARDS[0]?.id : revealParam), 400);
  }

  // Debug: escalating-eye level. ?eye=1|2|3 pins the level; the buttons set
  // it live. updateUI reads eyeLevelOverride each frame when it is non-null.
  // Clicking the active level again clears the override (back to live).
  const eyeButtons = [1, 2, 3].map((n) => document.getElementById(`debug-eye-${n}`));
  const setEyeOverride = (level: number | null): void => {
    eyeLevelOverride = level;
    eyeButtons.forEach((btn, i) => btn?.classList.toggle('selected', level === i + 1));
    updateUI();
  };
  eyeButtons.forEach((btn, i) =>
    btn?.addEventListener('click', () => {
      const next = eyeLevelOverride === i + 1 ? null : i + 1;
      clearSceneDemos();
      setEyeOverride(next);
    }),
  );

  // Debug previews must not pile up. Scene effects (eye level, held ink,
  // return reaction) replace each other; RESET VIEW / Escape clears every
  // debug override and overlay at once. Game state is never touched.
  function clearSceneDemos(): void {
    if (returnDemoTimer !== null) clearTimeout(returnDemoTimer);
    returnDemoTimer = null;
    if (returnTimer !== null) clearTimeout(returnTimer);
    returnTimer = null;
    document.getElementById('app')?.classList.remove('ink-demo', 'returning');
    setEyeOverride(null);
  }
  function resetDebugView(): void {
    endingPreview = false;
    endingPreviewPending = false;
    clearSceneDemos();
    setDepthOverride(null);
    releaseAndClose();
    afterLogClose = null;
    hideDiveLog();
    if (debugCardOpen) {
      debugCardOpen = false;
      hideCardReveal();
    }
  }
  document.getElementById('debug-reset')?.addEventListener('click', resetDebugView);
  const eyeParam = urlParams.get('eye');
  if (debugOn && eyeParam && ['1', '2', '3'].includes(eyeParam)) {
    setEyeOverride(parseInt(eyeParam, 10));
  }

  // Sound toggle (muted by default).
  const soundToggle = document.getElementById('sound-toggle');
  const syncSoundToggle = (): void => {
    if (!soundToggle) return;
    const on = audio.isEnabled();
    soundToggle.textContent = on ? 'SOUND ON' : 'SOUND OFF';
    soundToggle.setAttribute('aria-pressed', String(on));
    soundToggle.classList.toggle('faint', !on);
  };
  syncSoundToggle();
  // If sound was left on last visit, the browser keeps audio suspended until
  // a click. Resume it on the first click anywhere (e.g. a debug zone button).
  document.addEventListener(
    'pointerdown',
    () => {
      if (audio.isEnabled()) audio.setEnabled(true);
    },
    { capture: true, once: true },
  );
  soundToggle?.addEventListener('click', () => {
    audio.setEnabled(!audio.isEnabled());
    syncSoundToggle();
  });

  // 0. 掛載動效層（背景 + 透明動效，尊重 prefers-reduced-motion）
  ambient.mount();
  const motionToggle = document.getElementById('motion-toggle');
  const syncMotionToggle = (): void => {
    if (motionToggle) {
      motionToggle.textContent = ambient.isMotionEnabled()
        ? 'Motion: On'
        : 'Motion: Off';
    }
  };
  syncMotionToggle();
  motionToggle?.addEventListener('click', () => {
    ambient.setMotionEnabled(!ambient.isMotionEnabled());
    syncMotionToggle();
  });

  // 0. Restore the persisted demo flag BEFORE the controller reads storage.
  demoMode.restore();

  // 1. 初始化 AppController（載入存檔、註冊事件監聽器）
  appController.init();
  
  // 初始化追蹤變數
  const initialState = appController.getState();
  previousState = initialState.stateMachine.getState();
  
  // 2. 綁定時長選擇按鈕
  const duration15 = document.getElementById('duration-15');
  const duration25 = document.getElementById('duration-25');
  const duration45 = document.getElementById('duration-45');
  
  const durationButtons = [duration15, duration25, duration45];

  // Preselect 25 min so START DESCENT is live immediately and the choice
  // is visible. The owner reported that START did nothing until a duration
  // was picked, because START is disabled while selectedDuration is null.
  const selectDuration = (button: HTMLElement | null): void => {
    const durationStr = button?.getAttribute('data-duration');
    if (!button || !durationStr) return;
    selectedDuration = parseInt(durationStr, 10);
    durationButtons.forEach(btn => btn?.classList.remove('selected'));
    button.classList.add('selected');
    updateUI();
  };

  durationButtons.forEach(button => {
    button?.addEventListener('click', () => selectDuration(button));
  });

  // Default selection (only in IDLE, i.e. not mid-round after a reload).
  if (initialState.stateMachine.getState() === AppState.IDLE) {
    selectDuration(duration25);
  }
  
  // Focus goal slip: saved as you type (sanitized to 60 chars by the controller).
  const goalInputEl = document.getElementById('goal-input') as HTMLTextAreaElement | null;
  // The slip grows with the text (Chinese runs wider than the handwriting
  // font's Latin), so no line is ever scrolled out of sight.
  const fitGoalInput = (): void => {
    if (!goalInputEl) return;
    goalInputEl.style.height = 'auto';
    goalInputEl.style.height = `${goalInputEl.scrollHeight}px`;
  };
  goalInputEl?.addEventListener('input', () => {
    appController.setFocusGoal(goalInputEl.value);
    fitGoalInput();
  });
  goalInputEl?.addEventListener('focus', fitGoalInput);
  // Chinese glyph chunks arrive after the keystroke (font-display: swap), and
  // the real glyphs are wider than the fallback: re-fit whenever fonts land.
  if (typeof document !== 'undefined' && document.fonts) {
    void document.fonts.ready.then(fitGoalInput);
    document.fonts.addEventListener('loadingdone', fitGoalInput);
  }
  fitGoalInput();
  goalInputEl?.addEventListener('keydown', (e) => {
    e.stopPropagation(); // typing must not trigger global shortcuts (Shift+D etc.)
    // Enter while an IME (Zhuyin, Pinyin...) is composing picks a character;
    // it must not end the goal.
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault(); // one-line goal: Enter confirms instead of adding a line
      goalInputEl.blur();
    }
  });

  // 3. 綁定 START DESCENT 按鈕
  const startButton = document.getElementById('start-button');
  const durationSelection = document.getElementById('duration-selection');
  startButton?.addEventListener('click', () => {
    if (selectedDuration === null) {
      // Nothing selected: give a gentle visual hint instead of doing nothing.
      durationSelection?.classList.remove('hint');
      void durationSelection?.offsetWidth; // restart the animation
      durationSelection?.classList.add('hint');
      return;
    }
    // Keep the choice selected: after the round and break the player lands
    // back in IDLE with the same duration ready, instead of "--:--" and a
    // START button that only wiggles.
    appController.handleStartFocus(selectedDuration);
  });
  
  // 4. 綁定 ABANDON 按鈕
  const abandonButton = document.getElementById('abandon-button');
  abandonButton?.addEventListener('click', () => {
    appController.handleAbandonRound();
  });
  
  // 5. 綁定 SKIP BREAK 按鈕
  const skipBreakButton = document.getElementById('skip-break-button');
  skipBreakButton?.addEventListener('click', () => {
    appController.handleSkipBreak();
  });
  
  // 6. 綁定 CONFIRM (ENDING) 按鈕
  // During the debug ending preview these buttons only end the preview: the
  // real handlers would leave ENDING or reset depth, which must not happen.
  const endEndingPreview = (): boolean => {
    if (!endingPreview) return false;
    endingPreview = false;
    setDepthOverride(null);
    updateUI();
    return true;
  };
  const endingConfirmButton = document.getElementById('ending-confirm-button');
  endingConfirmButton?.addEventListener('click', () => {
    if (endEndingPreview()) return;
    appController.handleEndingConfirmed();
    if (selectedDuration === null) selectDuration(duration25);
  });
  
  // 7. 綁定 DIVE AGAIN 按鈕（兩個）
  const diveAgainButton = document.getElementById('dive-again-button');
  const diveAgainSubtleButton = document.getElementById('dive-again-subtle-button');
  
  diveAgainButton?.addEventListener('click', () => {
    if (endEndingPreview()) return;
    appController.handleDiveAgain();
    if (selectedDuration === null) selectDuration(duration25);
  });
  
  diveAgainSubtleButton?.addEventListener('click', () => {
    appController.handleDiveAgain();
    if (selectedDuration === null) selectDuration(duration25);
  });
  
  // 8. 綁定 Toggle Demo Mode 按鈕
  const demoModeToggle = document.getElementById('demo-mode-toggle');
  demoModeToggle?.addEventListener('click', () => {
    const currentState = appController.getState().stateMachine.getState();
    
    if (currentState !== AppState.IDLE) {
      alert('Can only toggle demo mode in IDLE state');
      return;
    }
    
    // 儲存當前模式資料
    appController.save();
    
    // 切換 Demo Mode
    const newState = demoMode.toggle();
    if (import.meta.env.DEV) {
      console.log(`Demo Mode: ${newState ? 'ENABLED' : 'DISABLED'}`);
    }
    
    // 重新載入對應模式的資料
    appController.restoreFromStorage();
    
    // 更新 UI
    updateUI();
  });
  
  // 9. 綁定 Clear All Data 按鈕（需二次確認）
  const clearDataButton = document.getElementById('clear-data-button');
  clearDataButton?.addEventListener('click', () => {
    const confirmed = confirm('Are you sure you want to clear ALL data? This action cannot be undone!');
    if (confirmed) {
      storage.clearAll();
      
      // 重新載入頁面以重置狀態
      window.location.reload();
    }
  });
  
  // 10. 綁定卡片揭露關閉按鈕
  const cardCloseButton = document.getElementById('card-close-button');
  cardCloseButton?.addEventListener('click', () => {
    hideCardReveal();
  });
  
  // 11. 綁定「測試分心」按鈕
  const testDistractionButton = document.getElementById('test-distraction-button');
  testDistractionButton?.addEventListener('click', () => {
    handleTestDistraction();
  });
  
  // 12. 初始化 UI
  updateUI();
  
  // 13. 啟動 RAF 循環
  requestAnimationFrame(rafLoop);
}

// 當 DOM 載入完成後初始化
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initApp);
}
