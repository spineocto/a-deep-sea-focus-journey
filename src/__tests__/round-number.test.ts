import { describe, it, expect } from 'vitest';
import { AppState } from '../state-machine';
import { roundNumberFor } from '../main';

describe('roundNumberFor (ROUND label)', () => {
  it('first visit and first dive read ROUND 1, never ROUND 0', () => {
    expect(roundNumberFor(AppState.IDLE, 0)).toBe(1);
    expect(roundNumberFor(AppState.FOCUSING, 0)).toBe(1);
    expect(roundNumberFor(AppState.DISTRACTED, 0)).toBe(1);
  });

  it('a break shows the round just finished', () => {
    expect(roundNumberFor(AppState.SHORT_BREAK, 1)).toBe(1);
    expect(roundNumberFor(AppState.LONG_BREAK, 4)).toBe(4);
    expect(roundNumberFor(AppState.ENDING, 7)).toBe(7);
  });

  it('after the break, the next dive is the next round', () => {
    expect(roundNumberFor(AppState.IDLE, 1)).toBe(2);
    expect(roundNumberFor(AppState.FOCUSING, 1)).toBe(2);
  });
});
