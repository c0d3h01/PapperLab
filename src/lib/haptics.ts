/* A tap of vibration for the few moments that deserve one: a sheet
   committing to close, a job finishing, an error. Called in the same task
   that changes the screen, so the feel and the picture arrive together.
   Silent where the device has no vibration motor or the browser has no
   Vibration API (Safari), and never more often than these moments. */

export type Haptic = "commit" | "success" | "error";

export const PATTERNS: Record<Haptic, number | number[]> = {
  commit: 8, // a light click, like a detent
  success: [10, 60, 14], // two quick taps, the second firmer
  error: [24, 50, 24, 50, 24], // three, unmistakably not a success
};

export function haptic(kind: Haptic) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    // Blocked without a recent tap; the screen already says what happened.
  }
}
