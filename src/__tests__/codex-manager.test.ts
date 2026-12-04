/**
 * Codex Manager 模組單元測試
 *
 * 規則（2026-12-03）：每張一般卡片有 unlockDepth。完成一輪時，揭露
 * unlockDepth <= totalDepth 且尚未解鎖的卡片中 unlockDepth 最小的那張；
 * 沒有的話，就是已解鎖、已達深度中最深那張的重複紀錄。終局卡只在 ENDING 給出。
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  codexManager,
  CREATURE_CARDS,
  type CodexState
} from '../codex-manager';

const NORMAL_IDS = [
  'moon-jellyfish',
  'barreleye',
  'humpback-anglerfish',
  'gulper-eel',
  'tripodfish',
  'dumbo-octopus',
  'sea-pig',
  'mariana-snailfish',
  'xenophyophore'
];

const SCHEDULE: [number, string][] = [
  [0, 'moon-jellyfish'],
  [200, 'barreleye'],
  [1000, 'humpback-anglerfish'],
  [2000, 'gulper-eel'],
  [3000, 'tripodfish'],
  [4000, 'dumbo-octopus'],
  [5000, 'sea-pig'],
  [6000, 'mariana-snailfish'],
  [8500, 'xenophyophore']
];

function stateWith(ids: string[]): CodexState {
  return {
    unlockedCards: ids.map((cardId, i) => ({ cardId, unlockedAt: 1000 * (i + 1), obtainedCount: 1 }))
  };
}

function count(state: CodexState, id: string): number | undefined {
  return state.unlockedCards.find(u => u.cardId === id)?.obtainedCount;
}

describe('Codex Manager', () => {
  describe('CREATURE_CARDS', () => {
    it('has 10 cards: 9 normal species and 1 ending card', () => {
      expect(CREATURE_CARDS).toHaveLength(10);
      expect(CREATURE_CARDS.filter(c => !c.isEndingCard)).toHaveLength(9);
      expect(CREATURE_CARDS.filter(c => c.isEndingCard)).toHaveLength(1);
    });

    it('has the Supergiant amphipod as the ending card, last in the list', () => {
      const last = CREATURE_CARDS[CREATURE_CARDS.length - 1];
      expect(last.isEndingCard).toBe(true);
      expect(last.id).toBe('supergiant-amphipod');
      expect(last.commonNameEn).toBe('Supergiant amphipod');
    });

    it('lists normal cards in unlockDepth order with the expected ids', () => {
      const normal = CREATURE_CARDS.filter(c => !c.isEndingCard);
      expect(normal.map(c => c.id)).toEqual(NORMAL_IDS);
      expect(normal.map(c => c.unlockDepth)).toEqual(SCHEDULE.map(([d]) => d));
      for (let i = 1; i < normal.length; i++) {
        expect(normal[i].unlockDepth).toBeGreaterThan(normal[i - 1].unlockDepth);
      }
    });

    it('keeps a display zone that never goes shallower down the list', () => {
      const order = ['Sunlit', 'Twilight', 'Midnight', 'Abyssal', 'Hadal'];
      const normal = CREATURE_CARDS.filter(c => !c.isEndingCard);
      expect(normal.map(c => c.zone)).toEqual([
        'Sunlit', 'Twilight', 'Midnight', 'Midnight', 'Midnight',
        'Abyssal', 'Abyssal', 'Hadal', 'Hadal'
      ]);
      for (let i = 1; i < normal.length; i++) {
        expect(order.indexOf(normal[i].zone)).toBeGreaterThanOrEqual(order.indexOf(normal[i - 1].zone));
      }
    });

    it('has unique ids and all required fields', () => {
      expect(new Set(CREATURE_CARDS.map(c => c.id)).size).toBe(CREATURE_CARDS.length);
      CREATURE_CARDS.forEach(card => {
        expect(card.id).toBeTruthy();
        expect(card.zone).toBeTruthy();
        expect(card.scientificName).toBeTruthy();
        expect(card.commonNameEn).toBeTruthy();
        expect(card.commonNameZh).toBeTruthy();
        expect(card.depthRange).toBeTruthy();
        expect(card.facts).toBeTruthy();
        expect(typeof card.isEndingCard).toBe('boolean');
        expect(typeof card.unlockDepth).toBe('number');
      });
    });
  });

  describe('getCard', () => {
    it('returns a card by id', () => {
      const card = codexManager.getCard('moon-jellyfish');
      expect(card?.commonNameEn).toBe('Moon jellyfish');
      expect(card?.zone).toBe('Sunlit');
    });

    it('returns undefined for an unknown id', () => {
      expect(codexManager.getCard('non-existent')).toBeUndefined();
    });

    it('finds all 10 cards by id', () => {
      [...NORMAL_IDS, 'supergiant-amphipod'].forEach(id => {
        expect(codexManager.getCard(id)?.id).toBe(id);
      });
    });
  });

  describe('isUnlocked', () => {
    it('is false for an empty codex', () => {
      expect(codexManager.isUnlocked('moon-jellyfish', stateWith([]))).toBe(false);
    });

    it('is true for an unlocked card and false for others', () => {
      const s = stateWith(['moon-jellyfish']);
      expect(codexManager.isUnlocked('moon-jellyfish', s)).toBe(true);
      expect(codexManager.isUnlocked('barreleye', s)).toBe(false);
    });
  });

  describe('getUnlockedCards', () => {
    it('returns an empty array for an empty codex', () => {
      expect(codexManager.getUnlockedCards(stateWith([]))).toHaveLength(0);
    });

    it('returns unlocked cards in save order', () => {
      const cards = codexManager.getUnlockedCards(stateWith(['moon-jellyfish', 'barreleye']));
      expect(cards.map(c => c.id)).toEqual(['moon-jellyfish', 'barreleye']);
    });

    it('filters out ids this build does not know (old or foreign saves)', () => {
      const cards = codexManager.getUnlockedCards(stateWith(['moon-jellyfish', 'invalid-card']));
      expect(cards.map(c => c.id)).toEqual(['moon-jellyfish']);
    });
  });

  describe('selectCardForRound - ending card', () => {
    it('returns the Supergiant amphipod when the ending triggers', () => {
      const result = codexManager.selectCardForRound(10900, stateWith([]), true);
      expect(result.card.id).toBe('supergiant-amphipod');
      expect(result.isDuplicate).toBe(false);
    });

    it('marks the ending card as duplicate if it is already unlocked', () => {
      const s = stateWith(['supergiant-amphipod']);
      const result = codexManager.selectCardForRound(10900, s, true);
      expect(result.card.id).toBe('supergiant-amphipod');
      expect(result.isDuplicate).toBe(true);
      expect(count(s, 'supergiant-amphipod')).toBe(2);
    });

    it('never gives the ending card in a normal round, even at the bottom with all species unlocked', () => {
      const s = stateWith(NORMAL_IDS);
      const result = codexManager.selectCardForRound(10900, s, false);
      expect(result.card.isEndingCard).toBe(false);
      expect(result.card.id).toBe('xenophyophore');
      expect(result.isDuplicate).toBe(true);
    });
  });

  describe('selectCardForRound - unlock order', () => {
    it('round 1 is always the moon jellyfish, at any depth', () => {
      for (const depth of [0, 150, 300, 5000, 10899]) {
        const result = codexManager.selectCardForRound(depth, stateWith([]), false);
        expect(result.card.id).toBe('moon-jellyfish');
        expect(result.isDuplicate).toBe(false);
      }
    });

    it('unlocks each card exactly at its threshold, in order', () => {
      const s = stateWith([]);
      for (const [depth, id] of SCHEDULE) {
        const result = codexManager.selectCardForRound(depth, s, false);
        expect(result.card.id).toBe(id);
        expect(result.isDuplicate).toBe(false);
      }
      expect(s.unlockedCards.map(u => u.cardId)).toEqual(NORMAL_IDS);
    });

    it('does not unlock a card one metre short of its threshold', () => {
      for (let i = 1; i < SCHEDULE.length; i++) {
        const [depth] = SCHEDULE[i];
        const before = NORMAL_IDS.slice(0, i);
        const s = stateWith(before);
        const result = codexManager.selectCardForRound(depth - 1, s, false);
        expect(result.isDuplicate).toBe(true);
        expect(result.card.id).toBe(before[before.length - 1]);
      }
    });

    it('catches up one card per round when a round skips several thresholds', () => {
      // Moon jellyfish + barreleye known, then one long round lands at 5,200 m.
      const s = stateWith(['moon-jellyfish', 'barreleye']);
      const got: string[] = [];
      for (let i = 0; i < 5; i++) got.push(codexManager.selectCardForRound(5200, s, false).card.id);
      expect(got).toEqual(['humpback-anglerfish', 'gulper-eel', 'tripodfish', 'dumbo-octopus', 'sea-pig']);
      // Nothing else is reachable at 5,200 m: the next round is a duplicate of the deepest.
      const dup = codexManager.selectCardForRound(5200, s, false);
      expect(dup.card.id).toBe('sea-pig');
      expect(dup.isDuplicate).toBe(true);
    });

    it('fills a gap from an old save before going deeper', () => {
      // An old 6-card save: dumbo + snailfish known, the new species are not.
      const s = stateWith(['moon-jellyfish', 'barreleye', 'humpback-anglerfish', 'dumbo-octopus', 'mariana-snailfish']);
      expect(codexManager.selectCardForRound(9000, s, false).card.id).toBe('gulper-eel');
      expect(codexManager.selectCardForRound(9000, s, false).card.id).toBe('tripodfish');
      expect(codexManager.selectCardForRound(9000, s, false).card.id).toBe('sea-pig');
      expect(codexManager.selectCardForRound(9000, s, false).card.id).toBe('xenophyophore');
    });

    it('ignores unknown card ids left in a save', () => {
      const s = stateWith(['moon-jellyfish', 'retired-card']);
      const result = codexManager.selectCardForRound(250, s, false);
      expect(result.card.id).toBe('barreleye');
      expect(result.isDuplicate).toBe(false);
      expect(s.unlockedCards.map(u => u.cardId)).toEqual(['moon-jellyfish', 'retired-card', 'barreleye']);
    });

    it('never gives a card deeper than the bell has reached', () => {
      const s = stateWith(['moon-jellyfish', 'barreleye', 'humpback-anglerfish']);
      const result = codexManager.selectCardForRound(1999, s, false);
      expect(result.card.id).toBe('humpback-anglerfish');
      expect(result.isDuplicate).toBe(true);
    });
  });

  describe('selectCardForRound - duplicates', () => {
    it('is a duplicate of the moon jellyfish while still above 200 m', () => {
      const s = stateWith(['moon-jellyfish']);
      const result = codexManager.selectCardForRound(150, s, false);
      expect(result.card.id).toBe('moon-jellyfish');
      expect(result.isDuplicate).toBe(true);
      expect(count(s, 'moon-jellyfish')).toBe(2);
    });

    it('is a duplicate of the deepest unlocked reachable card', () => {
      const s = stateWith(['moon-jellyfish', 'barreleye', 'humpback-anglerfish', 'gulper-eel']);
      const result = codexManager.selectCardForRound(2500, s, false);
      expect(result.card.id).toBe('gulper-eel');
      expect(result.isDuplicate).toBe(true);
      expect(count(s, 'gulper-eel')).toBe(2);
    });

    it('ignores unlocked cards that are deeper than the current depth (after DIVE AGAIN)', () => {
      const s = stateWith(NORMAL_IDS);
      const result = codexManager.selectCardForRound(300, s, false);
      expect(result.card.id).toBe('barreleye');
      expect(result.isDuplicate).toBe(true);
    });

    it('counts repeated duplicates and keeps the first unlock time', () => {
      const s: CodexState = { unlockedCards: [{ cardId: 'moon-jellyfish', unlockedAt: 1000000, obtainedCount: 1 }] };
      codexManager.selectCardForRound(150, s, false);
      codexManager.selectCardForRound(150, s, false);
      codexManager.selectCardForRound(150, s, false);
      expect(s.unlockedCards[0].obtainedCount).toBe(4);
      expect(s.unlockedCards[0].unlockedAt).toBe(1000000);
    });
  });

  describe('selectCardForRound - property', () => {
    it('picks the locked reachable card with the smallest unlockDepth, else the deepest unlocked reachable duplicate', () => {
      const normal = CREATURE_CARDS.filter(c => !c.isEndingCard);
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 10900 }),
          fc.subarray(NORMAL_IDS),
          fc.boolean(),
          (depth, unlocked, withEnding) => {
            // Moon jellyfish is always first, so every real save has it.
            const ids = unlocked.includes('moon-jellyfish') ? unlocked : ['moon-jellyfish', ...unlocked];
            const s = stateWith(withEnding ? [...ids, 'supergiant-amphipod'] : ids);
            const known = new Set(s.unlockedCards.map(u => u.cardId));
            const result = codexManager.selectCardForRound(depth, s, false);

            expect(result.card.isEndingCard).toBe(false);
            expect(result.card.unlockDepth).toBeLessThanOrEqual(depth);

            const reachableLocked = normal.filter(c => c.unlockDepth <= depth && !known.has(c.id));
            if (reachableLocked.length > 0) {
              const min = Math.min(...reachableLocked.map(c => c.unlockDepth));
              expect(result.isDuplicate).toBe(false);
              expect(result.card.unlockDepth).toBe(min);
            } else {
              const reachableUnlocked = normal.filter(c => c.unlockDepth <= depth && known.has(c.id));
              const max = Math.max(...reachableUnlocked.map(c => c.unlockDepth));
              expect(result.isDuplicate).toBe(true);
              expect(result.card.unlockDepth).toBe(max);
            }
          }
        ),
        { numRuns: 500 }
      );
    });
  });

  describe('duplicate rotation', () => {
    it('cycles through every reached card at the bottom instead of repeating one', () => {
      const state = stateWith(NORMAL_IDS);
      const seen: string[] = [];
      for (let i = 0; i < NORMAL_IDS.length; i++) {
        const r = codexManager.selectCardForRound(10900, state, false);
        expect(r.isDuplicate).toBe(true);
        seen.push(r.card.id);
      }
      expect(new Set(seen).size).toBe(NORMAL_IDS.length);
      expect(seen[0]).toBe('xenophyophore'); // ties go to the deepest
    });

    it('never records a card deeper than the bell has reached', () => {
      const state = stateWith(['moon-jellyfish', 'barreleye']);
      for (let i = 0; i < 6; i++) {
        const r = codexManager.selectCardForRound(500, state, false);
        expect(['moon-jellyfish', 'barreleye']).toContain(r.card.id);
      }
      expect(count(state, 'moon-jellyfish')).toBe(4);
      expect(count(state, 'barreleye')).toBe(4);
    });
  });
});
