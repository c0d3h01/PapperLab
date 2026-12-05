import { describe, expect, it } from "vitest";
import { inline } from "~/lib/richtext";

describe("inline", () => {
  it("returns plain text as one run", () => {
    expect(inline("Plain answer.")).toEqual([{ kind: "text", text: "Plain answer." }]);
  });
  it("splits bold and code", () => {
    expect(inline("Up **18%** in `Q1` [p. 1]")).toEqual([
      { kind: "text", text: "Up " },
      { kind: "strong", text: "18%" },
      { kind: "text", text: " in " },
      { kind: "code", text: "Q1" },
      { kind: "text", text: " [p. 1]" },
    ]);
  });
  it("leaves unmatched markers and HTML as literal text", () => {
    expect(inline("a ** b <img src=x onerror=alert(1)>")).toEqual([{ kind: "text", text: "a ** b <img src=x onerror=alert(1)>" }]);
  });
});
