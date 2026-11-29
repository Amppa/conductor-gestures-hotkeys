import { describe, expect, it } from "vitest";
import {
  keyboardEventToTrigger,
  formatHotkeyTrigger,
  resolveCapturedHotkey,
} from "./hotkeyTrigger";

function keyEvent(code: string): React.KeyboardEvent<HTMLInputElement> {
  return {
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  } as React.KeyboardEvent<HTMLInputElement>;
}

describe("keyboardEventToTrigger", () => {
  it.each([
    ["Minus", "-"], ["Equal", "="], ["BracketLeft", "["], ["BracketRight", "]"],
    ["Backslash", "\\"], ["Semicolon", ";"], ["Quote", "'"],
    ["Comma", ","], ["Period", "."], ["Slash", "/"],
  ])("captures and formats symbol key %s with modifiers", (code, key) => {
    expect(keyboardEventToTrigger(keyEvent(code))).toBe(key);
    const trigger = keyboardEventToTrigger({ ...keyEvent(code), ctrlKey: true, shiftKey: true });
    expect(trigger).toBe(`^+${key}`);
    expect(formatHotkeyTrigger(trigger!)).toBe(`Ctrl + Shift + ${key}`);
  });
  it.each([
    ["Numpad0", "Numpad0"],
    ["Numpad9", "Numpad9"],
    ["NumpadDivide", "NumpadDiv"],
    ["NumpadMultiply", "NumpadMult"],
    ["NumpadSubtract", "NumpadSub"],
    ["NumpadAdd", "NumpadAdd"],
    ["NumpadDecimal", "NumpadDot"],
    ["NumpadEnter", "NumpadEnter"],
  ])("captures %s as the AutoHotkey key %s", (code, trigger) => {
    expect(keyboardEventToTrigger(keyEvent(code))).toBe(trigger);
  });

  it("upgrades consecutive modifier, Esc, and F1-F12 taps into a double-tap trigger", () => {
    const first = resolveCapturedHotkey("", "LCtrl", 999);
    expect(first).toBe("LCtrl");
    const second = resolveCapturedHotkey(first, "LCtrl", 220);
    expect(second).toBe("LCtrl*2");
    expect(formatHotkeyTrigger(second)).toBe("LCtrl, LCtrl");
    const third = resolveCapturedHotkey(second, "LCtrl", 180);
    expect(third).toBe("LCtrl");
    expect(resolveCapturedHotkey("LCtrl", "LCtrl", 650)).toBe("LCtrl");
    expect(resolveCapturedHotkey("Esc", "Esc", 200)).toBe("Esc*2");
    expect(formatHotkeyTrigger("Esc*2")).toBe("Esc, Esc");
    expect(resolveCapturedHotkey("F1", "F1", 200)).toBe("F1*2");
    expect(resolveCapturedHotkey("F12", "F12", 200)).toBe("F12*2");
    expect(formatHotkeyTrigger("F12*2")).toBe("F12, F12");
    expect(resolveCapturedHotkey("F13", "F13", 150)).toBe("F13");
    expect(resolveCapturedHotkey("^Esc", "^Esc", 150)).toBe("^Esc");
    expect(resolveCapturedHotkey("A", "A", 150)).toBe("A");
  });
});
