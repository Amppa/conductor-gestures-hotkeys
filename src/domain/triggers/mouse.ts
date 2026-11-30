import { normalizeTrigger } from "../triggerNormalization";
import { isMouseTrigger, mouseTriggerKind } from "../triggerTypes";
import { parseSteps, StrokeInput } from "./stroke";

export function parseMouseInput(raw: string, fallback = "R"): StrokeInput {
  const text = raw.trim();
  const doubleTap =
    /^(R|X[12])\s*,\s*\1(?=$|[\s,])/i.exec(text) ??
    /^(R|X[12])\s*(?:\*|×|x)\s*2(?=$|[\s,])/i.exec(text);
  const source = doubleTap ? `${doubleTap[1].toUpperCase()}*2` : /^(?:X[12]|[LMR])(?:\+(?:X[12]|[LMR]))*/.exec(text)?.[0];
  const trigger = normalizeTrigger(source ?? fallback);
  const consumedLen = doubleTap ? doubleTap[0].length : (source?.length ?? 0);
  const parsed = parseSteps(source ? text.slice(consumedLen) : text);
  let error = parsed.error;
  if (!text || !isMouseTrigger(trigger)) error = "invalidStroke";
  else if (source && !doubleTap && new Set(source.split("+")).size !== source.split("+").length) error = "invalidStroke";
  else if (trigger === "L") error = "leftOnlyUnsupported";
  else if (trigger === "M") error = "unsupportedMouseGesture";
  else if (!error && !parsed.steps.length && trigger === "R") error = "singleClickUnsupported";
  else if (!error && !mouseTriggerKind({ trigger, steps: parsed.steps })) error = "unsupportedMouseGesture";
  return { trigger, steps: parsed.steps, error };
}
