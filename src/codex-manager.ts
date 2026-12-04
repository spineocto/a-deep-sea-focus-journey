/**
 * Codex Manager 模組
 * 
 * 管理深海生物卡片的解鎖邏輯，共 10 張卡片（9 種一般生物 + 1 張終局卡）。
 * 每張一般卡片有自己的解鎖深度 unlockDepth：完成一輪時，揭露「已達深度內、
 * 尚未解鎖、unlockDepth 最小」的那一張（2026-12-03 起取代「每區一張」）。
 */

import type { Zone } from './config.js';

/**
 * 生物卡片介面
 */
export interface CreatureCard {
  readonly id: string;
  readonly zone: Zone;
  readonly scientificName: string;
  readonly commonNameEn: string;
  readonly commonNameZh: string;
  readonly depthRange: string;
  /** Short field note shown on the card (handwritten voice). Data sources live in the README. */
  readonly facts: string;
  readonly isEndingCard: boolean; // Supergiant amphipod 特殊標記
  /**
   * 解鎖深度 (m)：totalDepth >= unlockDepth 才可能揭露這張卡。
   * 終局卡不看這個值（只在 ENDING 觸發時給出）。
   */
  readonly unlockDepth: number;
}

/**
 * 已解鎖卡片紀錄
 */
export interface UnlockedCard {
  cardId: string;
  unlockedAt: number; // 時間戳 (ms)
  obtainedCount: number; // 獲得次數（包含重複獲得）
}

/**
 * 圖鑑狀態
 */
export interface CodexState {
  unlockedCards: UnlockedCard[];
}

/**
 * 解鎖結果
 */
export interface UnlockResult {
  card: CreatureCard;
  isDuplicate: boolean; // 是否為重複獲得
}

/**
 * 10 張真實深海生物卡片定義（依 unlockDepth 由淺到深，終局卡在最後）
 * 資料來源：docs/codex.md
 */
export const CREATURE_CARDS: readonly CreatureCard[] = [
  {
    id: 'moon-jellyfish',
    zone: 'Sunlit',
    scientificName: 'Aurelia aurita',
    commonNameEn: 'Moon jellyfish',
    commonNameZh: '海月水母',
    depthRange: '0-1,250 m',
    facts: 'Drifts where the light is still kind. Four pale rings sit in its crown, and I could not tell if they were watching me.',
    isEndingCard: false,
    unlockDepth: 0
  },
  {
    id: 'barreleye',
    zone: 'Twilight',
    scientificName: 'Macropinna microstoma',
    commonNameEn: 'Barreleye',
    commonNameZh: '桶眼魚',
    depthRange: '600-800 m',
    facts: 'Its head is a dome of glass, and the green eyes beneath it turn upward, searching the dark for whatever sinks. I hope it is not me.',
    isEndingCard: false,
    unlockDepth: 200
  },
  {
    id: 'humpback-anglerfish',
    zone: 'Midnight',
    scientificName: 'Melanocetus johnsonii',
    commonNameEn: 'Humpback anglerfish',
    commonNameZh: '黑魔鬼鮟鱇',
    depthRange: '100-3,600 m',
    facts: 'One small lantern, held out above a very large mouth. The lantern is lovely. That is the whole trick.',
    isEndingCard: false,
    unlockDepth: 1000
  },
  {
    id: 'gulper-eel',
    zone: 'Midnight',
    scientificName: 'Eurypharynx pelecanoides',
    commonNameEn: 'Pelican eel',
    commonNameZh: '寬咽魚',
    depthRange: '500-7,625 m',
    facts: 'Almost all mouth, and a tail that ends in a small pink light. It opened its jaw wider than its whole head, then let me pass.',
    isEndingCard: false,
    unlockDepth: 2000
  },
  {
    id: 'tripodfish',
    zone: 'Midnight',
    scientificName: 'Bathypterois grallator',
    commonNameEn: 'Tripodfish',
    commonNameZh: '三腳架魚',
    depthRange: '878-4,720 m',
    facts: 'It stands on three long fin rays, facing the current, and waits for food to drift into its reach. It has stood like that all night. So have I.',
    isEndingCard: false,
    unlockDepth: 3000
  },
  {
    id: 'dumbo-octopus',
    zone: 'Abyssal',
    scientificName: 'Grimpoteuthis spp.',
    commonNameEn: 'Dumbo octopus',
    commonNameZh: '小飛象章魚',
    depthRange: '1,000-7,000 m',
    facts: 'It flaps its ear-fins and passes slowly, as if it has been here since before the water. It was not afraid of my lamp.',
    isEndingCard: false,
    unlockDepth: 4000
  },
  {
    id: 'sea-pig',
    zone: 'Abyssal',
    scientificName: 'Scotoplanes globosa',
    commonNameEn: 'Sea pig',
    commonNameZh: '海豬',
    depthRange: '550-6,700 m',
    facts: 'A small pink herd walks the mud on soft tube feet, eating what falls from far above. Not one of them looked up.',
    isEndingCard: false,
    unlockDepth: 5000
  },
  {
    id: 'mariana-snailfish',
    zone: 'Hadal',
    scientificName: 'Pseudoliparis swirei',
    commonNameEn: 'Mariana snailfish',
    commonNameZh: '馬里亞納獅子魚',
    depthRange: '6,198-8,178 m',
    facts: 'Soft as wet paper, and living under a weight that folds steel. I wrote its name very gently.',
    isEndingCard: false,
    unlockDepth: 6000
  },
  {
    id: 'xenophyophore',
    zone: 'Hadal',
    scientificName: 'Xenophyophorea',
    commonNameEn: 'Xenophyophore',
    commonNameZh: '巨型變形蟲',
    depthRange: 'down to 10,641 m',
    facts: 'One single cell, as big as my fist, building itself a house out of sand. It has been patient longer than anything alive should be.',
    isEndingCard: false,
    unlockDepth: 8500
  },
  {
    id: 'supergiant-amphipod',
    zone: 'Hadal',
    scientificName: 'Hirondellea gigas',
    commonNameEn: 'Supergiant amphipod',
    commonNameZh: '巨型端足類',
    depthRange: '6,800-11,000 m',
    facts: 'Where no fish can follow, they wait and eat whatever falls. Something has fallen here before us.',
    isEndingCard: true,
    unlockDepth: 10900 // 只作顯示用；終局卡只在 ENDING 觸發時給出
  }
] as const;

/**
 * Codex Manager 介面
 */
export interface CodexManager {
  /**
   * 根據總深度與圖鑑狀態選擇卡片
   * @param totalDepth 當前總深度 (m)
   * @param codexState 圖鑑狀態
   * @param shouldShowEnding 是否應該顯示終局卡片（達到 10900m）
   * @returns 解鎖結果（卡片與是否重複）
   */
  selectCardForRound(
    totalDepth: number,
    codexState: CodexState,
    shouldShowEnding: boolean
  ): UnlockResult;

  /**
   * 檢查特定卡片是否已解鎖
   * @param cardId 卡片 ID
   * @param codexState 圖鑑狀態
   * @returns 是否已解鎖
   */
  isUnlocked(cardId: string, codexState: CodexState): boolean;

  /**
   * 取得所有已解鎖卡片
   * @param codexState 圖鑑狀態
   * @returns 已解鎖的卡片陣列
   */
  getUnlockedCards(codexState: CodexState): CreatureCard[];

  /**
   * 根據 ID 取得卡片
   * @param cardId 卡片 ID
   * @returns 卡片物件，若不存在則回傳 undefined
   */
  getCard(cardId: string): CreatureCard | undefined;
}

/**
 * CodexManager 實作
 */
class CodexManagerImpl implements CodexManager {
  selectCardForRound(
    totalDepth: number,
    codexState: CodexState,
    shouldShowEnding: boolean
  ): UnlockResult {
    // 特殊情況：進入 ENDING 狀態時解鎖終局卡片
    if (shouldShowEnding) {
      const endingCard = CREATURE_CARDS.find(c => c.isEndingCard);
      if (!endingCard) {
        throw new Error('Ending card not found');
      }
      return this.unlockOrMarkDuplicate(endingCard, codexState);
    }

    // 一般情況：只看非終局卡，依 unlockDepth 判斷能不能拿到
    const normalCards = CREATURE_CARDS.filter(c => !c.isEndingCard);
    const unlockedIds = new Set(codexState.unlockedCards.map(u => u.cardId));
    const reachable = normalCards.filter(c => totalDepth >= c.unlockDepth);

    // 1. 已達深度、尚未解鎖的卡片中，選 unlockDepth 最小的
    //    （一輪跳過好幾個門檻時，之後每輪依序補上一張）
    const reachableLocked = reachable.filter(c => !unlockedIds.has(c.id));
    if (reachableLocked.length > 0) {
      const next = reachableLocked.reduce((p, c) => (c.unlockDepth < p.unlockDepth ? c : p));
      return this.unlockOrMarkDuplicate(next, codexState);
    }

    // 2. 已達深度的卡片都解鎖了 → 重複紀錄：輪流記錄已達深度的物種
    //    （紀錄次數最少的那張；平手時選最深的），到底之後不會每輪都是同一張
    const reachableUnlocked = reachable.filter(c => unlockedIds.has(c.id));
    if (reachableUnlocked.length > 0) {
      const count = (id: string): number =>
        codexState.unlockedCards.find(u => u.cardId === id)?.obtainedCount ?? 0;
      const pick = reachableUnlocked.reduce((p, c) => {
        const dc = count(c.id) - count(p.id);
        if (dc !== 0) return dc < 0 ? c : p;
        return c.unlockDepth > p.unlockDepth ? c : p;
      });
      return this.unlockOrMarkDuplicate(pick, codexState);
    }

    // 理論上不會到這裡（Moon jellyfish 的 unlockDepth 是 0，第一輪一定拿得到）
    throw new Error('No card available for current depth');
  }

  isUnlocked(cardId: string, codexState: CodexState): boolean {
    return codexState.unlockedCards.some(u => u.cardId === cardId);
  }

  getUnlockedCards(codexState: CodexState): CreatureCard[] {
    return codexState.unlockedCards
      .map(u => this.getCard(u.cardId))
      .filter((card): card is CreatureCard => card !== undefined);
  }

  getCard(cardId: string): CreatureCard | undefined {
    return CREATURE_CARDS.find(c => c.id === cardId);
  }

  /**
   * 解鎖新卡片或標記重複獲得
   */
  private unlockOrMarkDuplicate(
    card: CreatureCard,
    codexState: CodexState
  ): UnlockResult {
    const existingCard = codexState.unlockedCards.find(u => u.cardId === card.id);

    if (existingCard) {
      // 重複獲得：增加計數
      existingCard.obtainedCount += 1;
      return { card, isDuplicate: true };
    } else {
      // 新解鎖：加入清單
      codexState.unlockedCards.push({
        cardId: card.id,
        unlockedAt: Date.now(),
        obtainedCount: 1
      });
      return { card, isDuplicate: false };
    }
  }
}

// 匯出單例
export const codexManager: CodexManager = new CodexManagerImpl();
