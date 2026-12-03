/**
 * Application Controller
 * 
 * 協調各模組、處理使用者操作與瀏覽器事件，驅動應用程式狀態更新。
 * 
 * 職責：
 * - 初始化各模組
 * - 處理使用者操作（開始專注、放棄、跳過休息等）
 * - 處理瀏覽器事件（visibilitychange、pagehide）
 * - 驅動 RAF loop 更新 UI
 * - 定期自動儲存
 */

import { AppState, StateMachine, createStateMachine } from './state-machine.js';
import { timer, type TimerState } from './timer.js';
import { createDepthCalculator, createInitialDepthState, type DepthState, type DepthCalculator } from './depth-calculator.js';
import { codexManager, type CodexState } from './codex-manager.js';
import { storage, type StoredData } from './storage.js';
import { demoMode } from './demo-mode.js';
import { distractionDetector } from './distraction-detector.js';
import { Config } from './config.js';
import {
  createInitialSessionState,
  registerDistraction,
  completeRound,
  sanitizeFocusGoal,
  type SessionState,
} from './session.js';
import {
  makeDiveLogPage,
  addPage,
  type DiveLogPage,
} from './dive-log.js';

/**
 * 應用程式全域狀態
 */
export interface AppGlobalState {
  // 狀態機
  stateMachine: StateMachine;
  
  // 計時器狀態
  timerState: TimerState | null;
  
  // 深度狀態
  depthState: DepthState;
  
  // 圖鑑狀態
  codexState: CodexState;
  
  // 完成輪數
  completedRounds: number;
  
  // 是否已看過 ENDING
  endingSeen: boolean;
  
  // 演示模式
  isDemoMode: boolean;

  // Escalating-eye + focus-goal session state.
  session: SessionState;

  // Handwritten dive-log pages (newest first).
  diveLog: DiveLogPage[];
}

/**
 * Application Controller 介面
 */
export interface AppController {
  // 初始化
  init(): void;
  
  // 取得當前狀態
  getState(): AppGlobalState;
  
  // 打包當前狀態為 StoredData
  getCurrentData(): StoredData;
  
  // 使用者操作
  handleStartFocus(durationMinutes: number): boolean;
  handleAbandonRound(): boolean;
  handleSkipBreak(): boolean;
  handleEndingConfirmed(): boolean;
  handleDiveAgain(): boolean;
  
  // 儲存與載入
  save(): void;
  restoreFromStorage(): void;
  
  // 手動分心測試用：讓 DISTRACTED 狀態從現在開始計時 3 秒
  markDistractionStart(): void;

  /** Record that a distraction just happened (raises the eye, counts it). */
  registerDistraction(): void;

  /**
   * Debug "Test distraction": run the same distraction sequence as a real
   * hidden tab (DISTRACTED, eye closer, rise penalty), without pretending
   * focus time was lost. Returns false unless FOCUSING.
   */
  triggerTestDistraction(): boolean;

  /** Set the one-line focus goal for the current/next dive. */
  setFocusGoal(goal: string): void;

  /** The dive-log page produced by the last completed round, if any. */
  consumeLastDiveLogPage(): DiveLogPage | null;

  /** The card drawn by the last completed round (new or duplicate); returned once. */
  consumeLastRoundCard(): { cardId: string; isDuplicate: boolean } | null;

  /** Hold the break clock while the round's card and log page are open. */
  holdBreakClock(): void;

  /** Start the break clock now (after the round's card and log are closed). */
  restartBreakClock(): void;

  /** Register a callback fired once per newly completed dive-log page. */
  onDiveLogPage(cb: (page: DiveLogPage) => void): void;

  // 休息進度（供 UI 顯示剩餘時間與氧氣回充；非休息狀態回傳 null）
  getBreakProgress(): { remainingMs: number; durationMs: number } | null;

  // RAF loop（由外部呼叫）
  update(): void;
}

/**
 * Application Controller 實作
 */
export class AppControllerImpl implements AppController {
  // 模組實例
  private stateMachine: StateMachine;
  private depthCalculator: DepthCalculator;
  
  // 狀態
  private timerState: TimerState | null = null;
  private depthState: DepthState;
  private codexState: CodexState;
  private completedRounds = 0;
  private endingSeen = false;

  // Session (escalating eye + focus goal) and dive-log pages.
  private session: SessionState = createInitialSessionState();
  private diveLog: DiveLogPage[] = [];
  private lastDiveLogPage: DiveLogPage | null = null;
  private diveLogCallbacks: Array<(page: DiveLogPage) => void> = [];
  // Creature ids newly unlocked during the current round (for the dive log).
  private roundNewCreatureIds: string[] = [];
  // Selected duration (minutes) for the active round, for the dive log.
  private roundDurationMin = 0;
  
  // DISTRACTED 狀態追蹤
  private distractedStartAt = 0;
  
  // BREAK 狀態追蹤
  private breakStartAt = 0;
  private breakDurationMs = 0;
  // While true the break does not count down (card / log page still open).
  private breakHeld = false;

  // The card the last completed round drew (new or duplicate), for the reveal.
  private lastRoundCard: { cardId: string; isDuplicate: boolean } | null = null;
  
  // 自動儲存追蹤
  private lastSaveTime = 0;
  
  constructor() {
    this.stateMachine = createStateMachine();
    this.depthCalculator = createDepthCalculator();
    this.depthState = createInitialDepthState();
    this.codexState = { unlockedCards: [] };
  }
  
  /**
   * 初始化：註冊事件監聽器、載入存檔
   */
  init(): void {
    // 載入存檔
    this.restoreFromStorage();
    
    // 註冊 Page Visibility API
    document.addEventListener('visibilitychange', () => this.handleVisibilityChange());
    
    // 註冊 pagehide 事件
    window.addEventListener('pagehide', () => this.handlePageHide());
  }
  
  /**
   * 取得當前狀態
   */
  getState(): AppGlobalState {
    return {
      stateMachine: this.stateMachine,
      timerState: this.timerState,
      depthState: this.depthState,
      codexState: this.codexState,
      completedRounds: this.completedRounds,
      endingSeen: this.endingSeen,
      isDemoMode: demoMode.isEnabled,
      session: this.session,
      diveLog: this.diveLog,
    };
  }
  
  /**
   * 打包當前狀態為 StoredData
   */
  getCurrentData(): StoredData {
    return {
      version: 2,
      totalDepth: this.depthState.totalDepth,
      completedRounds: this.completedRounds,
      endingSeen: this.endingSeen,
      codex: this.codexState,
      settings: {},
      session: this.session,
      diveLog: this.diveLog,
      currentState: {
        state: this.stateMachine.getState(),
        roundStartAt: this.timerState?.roundStartAt ?? null,
        lastSeenAt: this.timerState?.lastSeenAt ?? null,
        hiddenAt: this.timerState?.hiddenAt ?? null,
        selectedDurationMs: this.timerState?.selectedDurationMs ?? null,
        distractionPenaltyMs: this.timerState?.distractionPenaltyMs ?? 0,
        roundStartDepth: this.depthState.roundStartDepth,
        roundDescentDepth: this.depthState.roundDescentDepth,
        roundRisePenalty: this.depthState.roundRisePenalty
      }
    };
  }
  
  /**
   * 處理開始專注
   */
  handleStartFocus(durationMinutes: number): boolean {
    const result = this.stateMachine.transition({
      type: 'START_FOCUS',
      durationMinutes
    });
    
    if (!result.success) {
      console.error('Failed to start focus:', result.error);
      return false;
    }
    
    // 初始化 TimerState
    this.timerState = timer.start(durationMinutes, demoMode.isEnabled);
    this.roundDurationMin = durationMinutes;
    this.roundNewCreatureIds = [];
    this.session = { ...this.session, roundDistractions: 0 };
    
    // 設定本輪開始深度
    this.depthState.roundStartDepth = this.depthState.totalDepth;
    this.depthState.roundDescentDepth = 0;
    this.depthState.roundRisePenalty = 0;
    
    // 儲存
    this.save();
    
    return true;
  }
  
  /**
   * 處理放棄當前輪次
   */
  handleAbandonRound(): boolean {
    const result = this.stateMachine.transition({ type: 'ABANDON_ROUND' });
    
    if (!result.success) {
      console.error('Failed to abandon round:', result.error);
      return false;
    }
    
    // 保留已獲得的深度
    if (this.timerState) {
      const nowMs = Date.now();
      const focusedTime = timer.getElapsedFocusedTime(this.timerState, nowMs);
      this.depthState = this.depthCalculator.updateRoundDescent(this.depthState, focusedTime);
      this.depthState = this.depthCalculator.abandonRound(this.depthState);
    }
    
    // 清除 TimerState
    this.timerState = null;
    
    // 儲存
    this.save();
    
    return true;
  }
  
  /**
   * 處理跳過休息
   */
  handleSkipBreak(): boolean {
    const result = this.stateMachine.transition({ type: 'SKIP_BREAK' });
    
    if (!result.success) {
      console.error('Failed to skip break:', result.error);
      return false;
    }
    
    // 儲存
    this.save();
    
    return true;
  }
  
  /**
   * 處理 ENDING 確認
   */
  handleEndingConfirmed(): boolean {
    const result = this.stateMachine.transition({ type: 'ENDING_CONFIRMED' });
    
    if (!result.success) {
      console.error('Failed to confirm ending:', result.error);
      return false;
    }
    
    // 儲存
    this.save();
    
    return true;
  }
  
  /**
   * 處理重新下潛
   * 
   * 重要：IDLE 狀態的 DIVE_AGAIN 事件只能在 endingSeen 為 true 時執行
   * （Controller 層檢查，StateMachine 不檢查）
   */
  handleDiveAgain(): boolean {
    // Controller 層檢查：只有 endingSeen 為 true 時才允許
    if (!this.endingSeen) {
      console.error('Cannot dive again: ending not seen yet');
      return false;
    }
    
    const result = this.stateMachine.transition({ type: 'DIVE_AGAIN' });
    
    if (!result.success) {
      console.error('Failed to dive again:', result.error);
      return false;
    }
    
    // 重置深度
    this.depthState = this.depthCalculator.resetDepth(this.depthState);
    
    // 圖鑑與完成輪數保留（不重置）
    
    // 儲存
    this.save();
    
    return true;
  }
  
  /**
   * 儲存到 localStorage
   */
  save(): void {
    storage.save(this.getCurrentData(), demoMode.isEnabled);
    this.lastSaveTime = Date.now();
  }
  
  /**
   * 從 localStorage 復原狀態
   */
  restoreFromStorage(): void {
    const data = storage.load(demoMode.isEnabled);
    
    if (!data) {
      // 沒有存檔，重設為初始值
      this.depthState = createInitialDepthState();
      this.codexState = { unlockedCards: [] };
      this.completedRounds = 0;
      this.endingSeen = false;
      this.session = createInitialSessionState();
      this.diveLog = [];
      this.stateMachine.currentState = AppState.IDLE;
      this.timerState = null;
      return;
    }
    
    // 復原圖鑑與完成輪數
    this.completedRounds = data.completedRounds;
    this.endingSeen = data.endingSeen;
    this.codexState = data.codex;
    // Session + dive log (v2; old saves default to empty).
    this.session = data.session ?? createInitialSessionState();
    this.diveLog = data.diveLog ?? [];
    
    // 處理未完成狀態
    const savedState = data.currentState.state;
    
    if (savedState === AppState.FOCUSING || savedState === AppState.DISTRACTED) {
      // 視為放棄：使用 lastSeenAt 計算保留深度
      
      // 載入本輪的起始深度和上浮懲罰
      this.depthState.roundStartDepth = data.currentState.roundStartDepth;
      this.depthState.roundRisePenalty = data.currentState.roundRisePenalty;
      this.depthState.totalDepth = data.totalDepth; // 重要：先載入總深度
      
      // 重建 TimerState
      const restoredTimerState: TimerState = {
        roundStartAt: data.currentState.roundStartAt!,
        selectedDurationMs: data.currentState.selectedDurationMs!,
        lastSeenAt: data.currentState.lastSeenAt ?? data.currentState.roundStartAt!,
        hiddenAt: data.currentState.hiddenAt,
        distractionPenaltyMs: data.currentState.distractionPenaltyMs,
        isDemoMode: demoMode.isEnabled
      };
      
      // 計算保留深度
      const lastSeenAt = restoredTimerState.lastSeenAt;
      const focusedTime = timer.getElapsedFocusedTime(restoredTimerState, lastSeenAt);
      
      // 限制不超過選定時長
      const cappedTime = Math.min(focusedTime, restoredTimerState.selectedDurationMs);
      
      // 計算下沉深度
      const descent = this.depthCalculator.calculateDescent(cappedTime);
      this.depthState.roundDescentDepth = descent;
      
      // 放棄本輪（保留深度）
      this.depthState = this.depthCalculator.abandonRound(this.depthState);
      
      // 直接設定狀態為 IDLE（不走 transition）
      this.stateMachine.currentState = AppState.IDLE;
      
      // 寫回存檔，避免 localStorage 殘留過期的 FOCUSING 快照
      this.timerState = null;
      this.save();
      this.lastSaveTime = Date.now();
      
    } else if (savedState === AppState.SHORT_BREAK || savedState === AppState.LONG_BREAK) {
      // 視為休息完成
      // 恢復總深度
      this.depthState.totalDepth = data.totalDepth;
      this.depthState.roundStartDepth = data.totalDepth;
      this.depthState.roundDescentDepth = 0;
      this.depthState.roundRisePenalty = 0;
      
      this.stateMachine.currentState = AppState.IDLE;
      
    } else {
      // IDLE、ENDING 保持原狀
      this.depthState.totalDepth = data.totalDepth;
      this.depthState.roundStartDepth = data.currentState.roundStartDepth;
      this.depthState.roundDescentDepth = data.currentState.roundDescentDepth;
      this.depthState.roundRisePenalty = data.currentState.roundRisePenalty;
      
      this.stateMachine.currentState = savedState;
    }
    
    // 清除 timerState（因為回到 IDLE 或保持 ENDING）
    this.timerState = null;
  }
  
  /**
   * 手動分心測試呼叫：DISTRACTED 倒數從現在開始（真實分頁隱藏路徑會自己設定）
   */
  markDistractionStart(): void {
    this.distractedStartAt = Date.now();
  }

  /**
   * Record a distraction for the escalating eye: the watcher comes a step
   * closer and the counters rise. Called from the real visibility path and
   * from the manual test path when a distraction actually triggers.
   */
  registerDistraction(): void {
    this.session = registerDistraction(this.session);
    this.save();
  }

  triggerTestDistraction(): boolean {
    if (this.stateMachine.getState() !== AppState.FOCUSING || !this.timerState) return false;
    // No time penalty: the simulated absence never actually happened.
    this.applyDistraction(0);
    return true;
  }

  /**
   * The distraction sequence shared by the real visibility path and the
   * debug test: enter DISTRACTED, bring the eye closer, rise by the round's
   * penalty, and exclude the hidden time from the focused time.
   */
  private applyDistraction(hiddenDuration: number): void {
    if (!this.timerState) return;
    this.stateMachine.transition({ type: 'DISTRACTION_DETECTED' });
    this.distractedStartAt = Date.now();
    // Escalating eye: the watcher comes a step closer.
    this.session = registerDistraction(this.session);
    const penalty = distractionDetector.calculateRisePenalty(this.depthState.roundDescentDepth);
    this.depthState = this.depthCalculator.applyRisePenalty(this.depthState, penalty);
    // Hidden time does not count as focus (demo-accelerated hiddenDuration).
    this.timerState = timer.applyDistractionPenalty(this.timerState, hiddenDuration);
    this.save();
  }

  setFocusGoal(goal: string): void {
    this.session = { ...this.session, focusGoal: sanitizeFocusGoal(goal) };
    this.save();
  }

  consumeLastDiveLogPage(): DiveLogPage | null {
    const page = this.lastDiveLogPage;
    this.lastDiveLogPage = null;
    return page;
  }

  onDiveLogPage(cb: (page: DiveLogPage) => void): void {
    this.diveLogCallbacks.push(cb);
  }

  /** The card drawn by the round that just completed; returned once. */
  consumeLastRoundCard(): { cardId: string; isDuplicate: boolean } | null {
    const c = this.lastRoundCard;
    this.lastRoundCard = null;
    return c;
  }

  /**
   * Start the break clock now. The UI calls this once the card and the
   * dive-log page from the finished round are closed, so reading them does
   * not use up the break.
   */
  restartBreakClock(): void {
    const wasHeld = this.breakHeld;
    this.breakHeld = false;
    const state = this.stateMachine.getState();
    if (!wasHeld || (state !== AppState.SHORT_BREAK && state !== AppState.LONG_BREAK)) return;
    this.breakStartAt = Date.now();
  }

  holdBreakClock(): void {
    const state = this.stateMachine.getState();
    if (state === AppState.SHORT_BREAK || state === AppState.LONG_BREAK) this.breakHeld = true;
  }

  /**
   * 休息進度（只在 SHORT_BREAK / LONG_BREAK 有值）
   */
  getBreakProgress(): { remainingMs: number; durationMs: number } | null {
    const state = this.stateMachine.getState();
    if (state !== AppState.SHORT_BREAK && state !== AppState.LONG_BREAK) {
      return null;
    }
    const elapsed = this.breakHeld ? 0 : Date.now() - this.breakStartAt;
    return {
      remainingMs: Math.max(0, this.breakDurationMs - elapsed),
      durationMs: this.breakDurationMs,
    };
  }

  /**
   * RAF loop 更新
   */
  update(): void {
    const nowMs = Date.now();
    const state = this.stateMachine.getState();
    
    if (state === AppState.FOCUSING && this.timerState) {
      // 更新深度
      const focusedTime = timer.getElapsedFocusedTime(this.timerState, nowMs);
      this.depthState = this.depthCalculator.updateRoundDescent(this.depthState, focusedTime);
      
      // 檢查是否完成
      if (timer.isComplete(this.timerState, nowMs)) {
        this.handleRoundComplete();
      }
      
      // 定期更新 lastSeenAt 和自動儲存
      if (nowMs - this.lastSaveTime > Config.autoSaveInterval * 1000) {
        this.timerState = timer.updateLastSeen(this.timerState, nowMs);
        this.save();
        this.lastSaveTime = nowMs;
      }
      
    } else if (state === AppState.DISTRACTED) {
      // DISTRACTED 狀態自動結束（倒數 3 秒）
      const distractedDuration = nowMs - this.distractedStartAt;
      if (distractedDuration >= Config.distractedDurationSec * 1000) {
        this.stateMachine.transition({ type: 'DISTRACTION_ANIMATION_COMPLETE' });
      }
      
    } else if (state === AppState.SHORT_BREAK || state === AppState.LONG_BREAK) {
      // 休息倒數
      const breakElapsed = nowMs - this.breakStartAt;
      
      // 檢查休息是否完成
      if (!this.breakHeld && breakElapsed >= this.breakDurationMs) {
        this.stateMachine.transition({ type: 'BREAK_COMPLETE' });
        this.save();
      }
    }
  }
  
  /**
   * 處理完成一輪
   */
  private handleRoundComplete(): void {
    if (!this.timerState) {
      return;
    }
    
    // 確保深度已更新到最終值
    const nowMs = Date.now();
    const focusedTime = timer.getElapsedFocusedTime(this.timerState, nowMs);
    this.depthState = this.depthCalculator.updateRoundDescent(this.depthState, focusedTime);
    
    // 1. 先完成深度計算（commitRound）
    this.depthState = this.depthCalculator.commitRound(this.depthState);
    
    // 2. 再用 commit 後的深度判斷是否達目標
    const reachedTarget = this.depthCalculator.hasReachedTarget(this.depthState.totalDepth);
    
    // 3. 判斷是否應該進入 ENDING（第一次到底）
    const shouldShowEnding = reachedTarget && !this.endingSeen;
    
    // 4. 計算是否長休息（只有非 ENDING 時才判斷）
    const isLongBreak = !shouldShowEnding && 
                        (this.completedRounds + 1) % Config.longBreakInterval === 0;
    
    // 5. 選擇卡片（修改 codexState，可能新增或更新）
    const unlockResult = codexManager.selectCardForRound(
      this.depthState.totalDepth,
      this.codexState,
      shouldShowEnding
    );
    if (!unlockResult.isDuplicate) {
      this.roundNewCreatureIds.push(unlockResult.card.id);
    }
    this.lastRoundCard = { cardId: unlockResult.card.id, isDuplicate: unlockResult.isDuplicate };
    
    // 6. 增加完成輪數
    this.completedRounds += 1;
    
    // 7. 如果進入 ENDING，設定 endingSeen
    if (shouldShowEnding) {
      this.endingSeen = true;
    }
    
    // 8. 轉換狀態
    this.stateMachine.transition({
      type: 'ROUND_COMPLETE',
      shouldShowEnding,
      isLongBreak
    });
    
    // 9. 初始化休息計時器（如果進入 SHORT_BREAK 或 LONG_BREAK）
    if (!shouldShowEnding) {
      this.breakStartAt = Date.now();
      this.breakHeld = false;
      // Demo 模式下休息時間也要加速
      const breakMultiplier = this.timerState?.isDemoMode 
        ? Config.demoModeMultiplier 
        : 1;
      this.breakDurationMs = isLongBreak 
        ? (Config.longBreakDuration * 60 * 1000) / breakMultiplier
        : (Config.shortBreakDuration * 60 * 1000) / breakMultiplier;
    }
    
    // 10. 清除 TimerState
    this.timerState = null;

    // 10b. Dive-log page + escalating-eye decay. The page records this round
    //      (goal, depth, zone, creatures, distractions, closest eye) before
    //      the session's per-round counters reset. A clean round eases the
    //      eye back one step.
    const completion = completeRound(this.session);
    this.session = completion.session;
    // A new zone is a deeper chapter than any earlier page reached.
    const chapterNow = this.chapterForDepth(this.depthState.totalDepth);
    const deepestBefore = this.diveLog.reduce((m, p) => Math.max(m, p.chapter), 1);
    const page = makeDiveLogPage({
      newZone: chapterNow > deepestBefore,
      at: Date.now(),
      goal: this.session.focusGoal,
      durationMin: this.roundDurationMin,
      depth: this.depthState.totalDepth,
      zone: this.depthCalculator.getZone(this.depthState.totalDepth),
      chapter: this.chapterForDepth(this.depthState.totalDepth),
      creatures: this.roundNewCreatureIds.map(id => this.creatureName(id)),
      distractions: completion.distractionsThisRound,
      eyePeak: completion.eyePeakThisRound,
      sketchCardId: this.roundNewCreatureIds[this.roundNewCreatureIds.length - 1] ?? '',
    });
    this.diveLog = addPage(this.diveLog, page);
    this.lastDiveLogPage = page;
    this.roundNewCreatureIds = [];
    for (const cb of this.diveLogCallbacks) cb(page);

    // 11. 儲存
    this.save();
  }

  /** Chapter number (1..5) for a depth, from the configured zones. */
  private chapterForDepth(depth: number): number {
    const d = Math.max(0, depth);
    for (let i = 0; i < Config.zones.length; i++) {
      const z = Config.zones[i];
      if (z && d >= z.min && d < z.max) return i + 1;
    }
    return Config.zones.length;
  }

  /** English common name for a creature id (falls back to the id). */
  private creatureName(id: string): string {
    return codexManager.getCard(id)?.commonNameEn ?? id;
  }
  
  /**
   * 處理分頁可見性變化
   */
  private handleVisibilityChange(): void {
    if (document.hidden) {
      // 分頁隱藏
      if (this.stateMachine.getState() === AppState.FOCUSING && this.timerState) {
        this.timerState = timer.markHidden(this.timerState, Date.now());
        this.save(); // 立即儲存
      }
    } else {
      // 分頁顯示
      if (this.stateMachine.getState() === AppState.FOCUSING && this.timerState) {
        const { state: newTimerState, hiddenRealMs, hiddenDuration } = timer.markVisible(
          this.timerState,
          Date.now()
        );
        this.timerState = newTimerState;
        
        // 判斷是否觸發分心（使用真實時間 hiddenRealMs）
        const event = distractionDetector.checkDistraction(hiddenRealMs);
        
        if (event.triggered) {
          this.applyDistraction(hiddenDuration);
        }
        // 若未觸發，時間自動計入專注（不需額外處理）
      }
    }
  }
  
  /**
   * 處理頁面關閉
   */
  private handlePageHide(): void {
    if (this.stateMachine.getState() === AppState.FOCUSING && this.timerState) {
      this.timerState = timer.updateLastSeen(this.timerState, Date.now());
      this.save();
    }
  }
}

/**
 * 建立 AppController 實例
 */
export function createAppController(): AppController {
  return new AppControllerImpl();
}
