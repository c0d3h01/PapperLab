/* A damped spring described the way designers tune one: a damping ratio
   (1 settles without overshoot, below 1 overshoots) and a response in
   seconds (how quickly it gets there). It has no fixed duration; the time
   it takes to settle follows from those two numbers and the starting speed.

   `springEasing` turns a spring into a CSS `linear()` easing and the
   duration it needs, so a plain CSS transition can move like a spring and,
   because transitions start from the current value, still be interrupted. */

export interface Spring {
  /** 0 < dampingRatio <= 1. */
  dampingRatio: number;
  /** Seconds. Lower is snappier. */
  response: number;
  /** Starting speed in progress units per second, where 1 is the whole
   *  distance. For a gesture: release speed (px/s) / distance left (px). */
  velocity?: number;
}

/** Below this distance from the target the motion counts as finished. */
const REST = 0.001;

/** Progress (0 → 1, may overshoot) at time t seconds. */
export function springAt({ dampingRatio: z, response, velocity: v0 = 0 }: Spring, t: number): number {
  check(z, response);
  const w = (2 * Math.PI) / response;
  // Displacement from the target starts at -1 and moves at v0.
  if (z >= 1) {
    const b = v0 - w;
    return 1 + (-1 + b * t) * Math.exp(-w * t);
  }
  const wd = w * Math.sqrt(1 - z * z);
  const b = (v0 - z * w) / wd;
  return 1 + Math.exp(-z * w * t) * (-Math.cos(wd * t) + b * Math.sin(wd * t));
}

/** Seconds until the spring stays within REST of its target. */
export function settleTime(spring: Spring): number {
  const step = 1 / 1000;
  let last = 0;
  // Walk forward and remember the last moment it was still outside REST.
  // Ten responses is far past any spring worth using in an interface.
  for (let t = 0; t <= spring.response * 10; t += step) {
    if (Math.abs(1 - springAt(spring, t)) > REST) last = t;
  }
  return last + step;
}

/** A CSS `linear()` easing that follows the spring, and its duration in ms. */
export function springEasing(spring: Spring, samples = 40): { easing: string; ms: number } {
  const seconds = settleTime(spring);
  const points: string[] = [];
  for (let i = 0; i <= samples; i++) {
    const p = i === samples ? 1 : springAt(spring, (seconds * i) / samples);
    points.push(String(Math.round(p * 10000) / 10000));
  }
  return { easing: `linear(${points.join(", ")})`, ms: Math.round(seconds * 1000) };
}

function check(z: number, response: number) {
  if (!(z > 0 && z <= 1)) throw new RangeError("dampingRatio must be above 0 and at most 1");
  if (!(response > 0)) throw new RangeError("response must be above 0");
}
