import { afterEach, describe, expect, test, vi } from "vitest";
import { haptic, PATTERNS } from "../../src/lib/haptics";

describe("haptic", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("vibrates with the pattern for the moment", () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal("navigator", { vibrate });
    haptic("error");
    expect(vibrate).toHaveBeenCalledWith(PATTERNS.error);
  });

  test("does nothing where there is no Vibration API", () => {
    vi.stubGlobal("navigator", {});
    expect(() => haptic("success")).not.toThrow();
  });

  test("a blocked vibration is not an error", () => {
    vi.stubGlobal("navigator", { vibrate: () => { throw new Error("blocked"); } });
    expect(() => haptic("commit")).not.toThrow();
  });
});
