import { MOUSE_BUTTONS, mouseTriggerKind } from "../../domain/triggerTypes";

export type MouseButtonKey = (typeof MOUSE_BUTTONS)[number];

export interface MouseButtonCaptureResult {
  trigger: string | null;
  rawTrigger: string;
  hintKey: string | null;
}

const DOM_BUTTON_MAP: Record<number, MouseButtonKey> = {
  0: "L",
  1: "M",
  2: "R",
  3: "X1",
  4: "X2",
};

export function domButtonToMouseKey(button: number): MouseButtonKey | null {
  return DOM_BUTTON_MAP[button] ?? null;
}

export function formatCanonicalMouseChord(keys: Iterable<string>): string {
  const pressed = new Set(keys);
  return MOUSE_BUTTONS.filter((btn) => pressed.has(btn)).join("+");
}

/**
 * Resolves a completed mouse-button press or chord into a canonical trigger.
 * Unsupported solo clicks (L / M / R) return a non-destructive hint so the
 * previously recorded trigger is preserved.
 */
export function resolveMouseButtonCapture(
  pressedKeys: Iterable<string>,
  prevTrigger: string,
  elapsedMs: number,
  windowMs = 500,
): MouseButtonCaptureResult {
  const raw = formatCanonicalMouseChord(pressedKeys);
  if (!raw) return { trigger: null, rawTrigger: "", hintKey: null };
  if (raw === "L") return { trigger: null, rawTrigger: raw, hintKey: "leftOnlyUnsupported" };
  if (raw === "M" || raw === "R") {
    return { trigger: null, rawTrigger: raw, hintKey: "singleClickUnsupported" };
  }
  if (
    (raw === "X1" || raw === "X2") &&
    prevTrigger === raw &&
    elapsedMs >= 0 &&
    elapsedMs <= windowMs
  ) {
    return { trigger: `${raw}*2`, rawTrigger: raw, hintKey: null };
  }
  if (mouseTriggerKind({ trigger: raw, steps: [] }) === "buttons") {
    return { trigger: raw, rawTrigger: raw, hintKey: null };
  }
  return { trigger: null, rawTrigger: raw, hintKey: "invalidStroke" };
}
