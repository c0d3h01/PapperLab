import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { settleTime, springAt, springEasing } from "../../src/lib/spring";

describe("spring", () => {
  test("starts at 0 and settles at 1", () => {
    const s = { dampingRatio: 1, response: 0.35 };
    expect(springAt(s, 0)).toBeCloseTo(0, 6);
    expect(springAt(s, settleTime(s))).toBeCloseTo(1, 2);
  });

  test("critically damped never overshoots; underdamped does", () => {
    const peak = (dampingRatio: number) =>
      Math.max(...Array.from({ length: 500 }, (_, i) => springAt({ dampingRatio, response: 0.35 }, i / 500)));
    expect(peak(1)).toBeLessThanOrEqual(1);
    expect(peak(0.8)).toBeGreaterThan(1.01);
  });

  test("a lower response settles sooner", () => {
    expect(settleTime({ dampingRatio: 1, response: 0.2 })).toBeLessThan(settleTime({ dampingRatio: 1, response: 0.35 }));
  });

  test("starting speed carries the motion forward", () => {
    const at = (velocity: number) => springAt({ dampingRatio: 1, response: 0.3, velocity }, 0.02);
    expect(at(8)).toBeGreaterThan(at(0));
    // Leaves at the given speed: progress over the first millisecond.
    expect(springAt({ dampingRatio: 1, response: 0.3, velocity: 5 }, 0.001) / 0.001).toBeCloseTo(5, 0);
  });

  test("rejects values that are not a usable spring", () => {
    expect(() => springAt({ dampingRatio: 0, response: 0.3 }, 0)).toThrow(RangeError);
    expect(() => springAt({ dampingRatio: 1.5, response: 0.3 }, 0)).toThrow(RangeError);
    expect(() => springAt({ dampingRatio: 1, response: 0 }, 0)).toThrow(RangeError);
  });

  test("the spring tokens match the generator", () => {
    const css = readFileSync(new URL("../../src/styles/tokens.css", import.meta.url), "utf8");
    const springs = { smooth: [1, 0.35], snappy: [1, 0.2], bouncy: [0.8, 0.35] } as const;
    for (const [name, [dampingRatio, response]] of Object.entries(springs)) {
      const { easing, ms } = springEasing({ dampingRatio, response });
      expect(css, `--spring-${name}`).toContain(`--spring-${name}: ${easing};`);
      expect(css, `--spring-${name}-duration`).toContain(`--spring-${name}-duration: ${ms}ms;`);
    }
  });
});
