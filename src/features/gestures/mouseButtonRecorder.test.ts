import { describe, expect, it } from "vitest";
import {
  domButtonToMouseKey,
  formatCanonicalMouseChord,
  resolveMouseButtonCapture,
} from "./mouseButtonRecorder";

describe("mouseButtonRecorder", () => {
  it("maps standard DOM mouse buttons 0..4 and ignores unknown buttons", () => {
    expect(domButtonToMouseKey(0)).toBe("L");
    expect(domButtonToMouseKey(1)).toBe("M");
    expect(domButtonToMouseKey(2)).toBe("R");
    expect(domButtonToMouseKey(3)).toBe("X1");
    expect(domButtonToMouseKey(4)).toBe("X2");
    expect(domButtonToMouseKey(5)).toBeNull();
  });

  it("canonicalizes button chords in MOUSE_BUTTONS order", () => {
    expect(formatCanonicalMouseChord(["X1", "R"])).toBe("R+X1");
    expect(formatCanonicalMouseChord(["R", "L"])).toBe("L+R");
    expect(formatCanonicalMouseChord(["X2", "M", "R"])).toBe("M+R+X2");
  });

  it("upgrades consecutive X1/X2 taps into double-tap triggers within window", () => {
    const first = resolveMouseButtonCapture(["X1"], "", 999);
    expect(first).toEqual({ trigger: "X1", rawTrigger: "X1", hintKey: null });

    const second = resolveMouseButtonCapture(["X1"], first.trigger!, 220);
    expect(second).toEqual({ trigger: "X1*2", rawTrigger: "X1", hintKey: null });

    const third = resolveMouseButtonCapture(["X1"], second.trigger!, 180);
    expect(third).toEqual({ trigger: "X1", rawTrigger: "X1", hintKey: null });

    expect(resolveMouseButtonCapture(["X2"], "X2", 300)).toEqual({
      trigger: "X2*2",
      rawTrigger: "X2",
      hintKey: null,
    });
    expect(resolveMouseButtonCapture(["X2"], "X2", 650)).toEqual({
      trigger: "X2",
      rawTrigger: "X2",
      hintKey: null,
    });
    expect(resolveMouseButtonCapture(["R"], "R", 220)).toEqual({
      trigger: "R*2",
      rawTrigger: "R",
      hintKey: null,
    });
  });

  it("returns non-destructive hints with rawTrigger for unsupported solo L, M, or R clicks", () => {
    expect(resolveMouseButtonCapture(["L"], "X1", 100)).toEqual({
      trigger: null,
      rawTrigger: "L",
      hintKey: "gestures.buttonSingleClickUnsupported",
    });
    expect(resolveMouseButtonCapture(["M"], "X1", 100)).toEqual({
      trigger: null,
      rawTrigger: "M",
      hintKey: "gestures.buttonSingleClickUnsupported",
    });
    expect(resolveMouseButtonCapture(["R"], "X1", 100)).toEqual({
      trigger: null,
      rawTrigger: "R",
      hintKey: "gestures.buttonSingleClickUnsupported",
    });
  });

  it("accepts chords involving L, M, or R", () => {
    expect(resolveMouseButtonCapture(["R", "L"], "", 999)).toEqual({
      trigger: "L+R",
      rawTrigger: "L+R",
      hintKey: null,
    });
    expect(resolveMouseButtonCapture(["X1", "R"], "", 999)).toEqual({
      trigger: "R+X1",
      rawTrigger: "R+X1",
      hintKey: null,
    });
  });
});
