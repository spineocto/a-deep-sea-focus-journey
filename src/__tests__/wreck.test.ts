import { describe, it, expect } from 'vitest';
import { AppState } from '../state-machine';
import { showsWreck, longBreakPreviewState, ensureWreckLoaded } from '../wreck';

describe('shipwreck (long break)', () => {
  it('is shown only during LONG_BREAK', () => {
    for (const s of Object.values(AppState)) {
      expect(showsWreck(s)).toBe(s === AppState.LONG_BREAK);
    }
  });

  it('the debug preview only dresses up IDLE', () => {
    expect(longBreakPreviewState(AppState.IDLE, true)).toBe(AppState.LONG_BREAK);
    expect(longBreakPreviewState(AppState.IDLE, false)).toBe(AppState.IDLE);
    expect(longBreakPreviewState(AppState.FOCUSING, true)).toBe(AppState.FOCUSING);
    expect(longBreakPreviewState(AppState.SHORT_BREAK, true)).toBe(AppState.SHORT_BREAK);
    expect(longBreakPreviewState(AppState.ENDING, true)).toBe(AppState.ENDING);
  });

  it('sets the image src once, on first need', () => {
    let sets = 0;
    const fake = {
      getAttribute: () => (sets > 0 ? 'x' : null),
      set src(_v: string) { sets += 1; },
    } as unknown as HTMLImageElement;
    ensureWreckLoaded(fake, 'a.webp');
    ensureWreckLoaded(fake, 'a.webp');
    expect(sets).toBe(1);
    expect(() => ensureWreckLoaded(null, 'a.webp')).not.toThrow();
  });
});
