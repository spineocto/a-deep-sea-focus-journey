/**
 * The shipwreck the bell docks beside during a long break.
 *
 * The art is art/out/wreck.webp (art/render_wreck.py). It is not needed for
 * the opening, so its <img> gets a src only the first time it is shown.
 * CSS (scene.css, .wreck) does the slow fade and drift from data-state.
 * The rules live here as pure functions so they can be tested.
 */
import { AppState } from './state-machine.js';

/** The wreck is only in the scene while docked for a long break. */
export function showsWreck(state: AppState): boolean {
  return state === AppState.LONG_BREAK;
}

/**
 * Debug ?debug=1&wreck=1 / the "Long break" button: dress a real IDLE up as
 * LONG_BREAK (view only). Any other real state wins, so a running round or
 * break is never hidden by the preview.
 */
export function longBreakPreviewState(real: AppState, preview: boolean): AppState {
  return preview && real === AppState.IDLE ? AppState.LONG_BREAK : real;
}

/** Give the wreck <img> its src the first time it is needed (lazy load). */
export function ensureWreckLoaded(img: HTMLImageElement | null, url: string): void {
  if (img && !img.getAttribute('src')) img.src = url;
}
