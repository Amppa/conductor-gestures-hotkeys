import { findConflictingBindings, hasEnabledGestureDuplicate } from "./ruleValidation";
import { isActionIncomplete, isGestureIncomplete, shouldEnableBinding } from "./bindingRules";
import { createId } from "../shared/ids";
import { Action, Binding, Gesture, Target } from "./types";

type BindingUpdater = (target: Target, binding: Binding) => Binding;

export function moveBinding(
  targets: Target[], sourceId: string, destinationId: string,
  bindingId: string, beforeId?: string, after = false,
): { targets: Target[]; conflict: boolean; moved: boolean } {
  const source = targets.find((target) => target.id === sourceId);
  const destination = targets.find((target) => target.id === destinationId);
  const binding = source?.bindings.find((item) => item.id === bindingId);
  if (!binding || !destination || destination.kind === "disabled" || bindingId === beforeId ||
      (beforeId && !destination.bindings.some((item) => item.id === beforeId))) {
    return { targets, conflict: false, moved: false };
  }
  const conflict = sourceId !== destinationId && binding.enabled &&
    hasEnabledGestureDuplicate(destination.bindings, binding.id, binding.gesture);
  const movedBinding = conflict ? { ...binding, enabled: false } : binding;
  return {
    conflict, moved: true,
    targets: targets.map((target) => {
      if (target.id !== sourceId && target.id !== destinationId) return target;
      const bindings = target.bindings.filter((item) => item.id !== bindingId);
      if (target.id === destinationId) {
        const index = beforeId ? bindings.findIndex((item) => item.id === beforeId) : bindings.length;
        bindings.splice(index + (beforeId && after ? 1 : 0), 0, movedBinding);
      }
      return { ...target, bindings };
    }),
  };
}

function updateBinding(
  targets: Target[],
  targetId: string,
  bindingId: string,
  updater: BindingUpdater,
): Target[] {
  return targets.map((target) => {
    if (target.id !== targetId) {
      return target;
    }
    return {
      ...target,
      bindings: target.bindings.map((binding) =>
        binding.id === bindingId ? updater(target, binding) : binding,
      ),
    };
  });
}

export function replaceBindingGesture(
  targets: Target[],
  targetId: string,
  bindingId: string,
  gesture: Gesture,
): Target[] {
  return updateBinding(targets, targetId, bindingId, (target, binding) => ({
    ...binding,
    gesture,
    enabled: shouldEnableBinding(target, binding.id, gesture, binding.action),
  }));
}

export function replaceBindingAction(
  targets: Target[],
  targetId: string,
  bindingId: string,
  action: Action,
): Target[] {
  return updateBinding(targets, targetId, bindingId, (target, binding) => ({
    ...binding,
    action,
    enabled: shouldEnableBinding(target, binding.id, binding.gesture, action),
  }));
}

export function setBindingEnabled(
  targets: Target[],
  targetId: string,
  bindingId: string,
  enabled: boolean,
): Target[] {
  return updateBinding(targets, targetId, bindingId, (target, binding) => {
    if (!enabled) {
      return { ...binding, enabled: false };
    }
    const duplicate = hasEnabledGestureDuplicate(
      target.bindings,
      binding.id,
      binding.gesture,
    );
    return duplicate ? binding : { ...binding, enabled: true };
  });
}

export function replaceConflictingBindings(
  targets: Target[],
  targetId: string,
  bindingId: string,
): Target[] {
  return targets.map((target) => {
    if (target.id !== targetId) {
      return target;
    }
    const candidate = target.bindings.find((item) => item.id === bindingId);
    if (
      !candidate ||
      isGestureIncomplete(candidate.gesture) ||
      isActionIncomplete(candidate.action)
    ) {
      return target;
    }
    const conflictIds = new Set(
      findConflictingBindings(target.bindings, bindingId, candidate.gesture).map(
        (item) => item.id,
      ),
    );
    return {
      ...target,
      bindings: target.bindings.map((item) => {
        if (item.id === bindingId) return { ...item, enabled: true };
        if (conflictIds.has(item.id)) return { ...item, enabled: false };
        return item;
      }),
    };
  });
}

export function removeBinding(
  targets: Target[],
  targetId: string,
  bindingId: string,
): Target[] {
  return targets.map((target) =>
    target.id === targetId
      ? { ...target, bindings: target.bindings.filter((binding) => binding.id !== bindingId) }
      : target,
  );
}

export function addBinding(
  targets: Target[],
  targetId: string,
  binding: Binding,
): Target[] {
  return targets.map((target) =>
    target.id === targetId
      ? { ...target, bindings: [...target.bindings, binding] }
      : target,
  );
}

export function duplicateBinding(
  targets: Target[],
  targetId: string,
  bindingId: string,
): Target[] {
  return targets.map((target) => {
    if (target.id !== targetId) return target;
    const idx = target.bindings.findIndex((item) => item.id === bindingId);
    if (idx === -1) return target;
    const src = target.bindings[idx];
    const copy: Binding = {
      id: createId("binding"),
      enabled: false,
      gesture: { ...src.gesture, steps: [...src.gesture.steps] },
      action: { ...src.action },
    };
    const nextBindings = [...target.bindings];
    nextBindings.splice(idx + 1, 0, copy);
    return { ...target, bindings: nextBindings };
  });
}

export function createEmptyBinding(): Binding {
  return {
    id: createId("binding"),
    enabled: false,
    gesture: { id: createId("gesture"), name: "", trigger: "R", steps: [] },
    action: { id: createId("action"), name: "", type: "keys", value: "" },
  };
}

export function addExecutable(
  targets: Target[],
  targetId: string,
  executable: string,
): Target[] {
  const normalized = executable.trim().toLowerCase();
  if (!normalized) {
    return targets;
  }
  return targets.map((target) => {
    if (target.id !== targetId) {
      return target;
    }
    const exists = target.executables.some(
      (item) => item.toLowerCase() === normalized,
    );
    return exists
      ? target
      : { ...target, executables: [...target.executables, normalized] };
  });
}

export function removeExecutable(
  targets: Target[],
  targetId: string,
  executable: string,
): Target[] {
  const normalized = executable.trim().toLowerCase();
  return targets.map((target) =>
    target.id === targetId
      ? {
          ...target,
          executables: target.executables.filter(
            (item) => item.toLowerCase() !== normalized,
          ),
        }
      : target,
  );
}

export function moveExecutable(
  targets: Target[],
  srcId: string,
  dstId: string,
  executable: string,
): Target[] {
  const normalized = executable.trim().toLowerCase();
  if (!normalized || srcId === dstId) {
    return targets;
  }
  const src = targets.find((target) => target.id === srcId);
  const dst = targets.find((target) => target.id === dstId);
  if (
    !src ||
    !dst ||
    !src.executables.some((item) => item.toLowerCase() === normalized)
  ) {
    return targets;
  }
  return targets.map((target) => {
    if (target.id === srcId) {
      return {
        ...target,
        executables: target.executables.filter(
          (item) => item.toLowerCase() !== normalized,
        ),
      };
    }
    if (target.id === dstId) {
      const exists = target.executables.some(
        (item) => item.toLowerCase() === normalized,
      );
      return exists
        ? target
        : { ...target, executables: [...target.executables, normalized] };
    }
    return target;
  });
}

export function renameTarget(
  targets: Target[],
  targetId: string,
  name: string,
): Target[] {
  const trimmed = name.trim();
  if (!trimmed) {
    return targets;
  }
  return targets.map((target) =>
    target.id === targetId ? { ...target, name: trimmed } : target,
  );
}

export function setTargetEnabled(
  targets: Target[],
  targetId: string,
  enabled: boolean,
): Target[] {
  return targets.map((target) =>
    target.id === targetId ? { ...target, enabled } : target,
  );
}

export function addDisabledTarget(targets: Target[], name: string): Target[] {
  const trimmed = name.trim();
  if (!trimmed) {
    return targets;
  }
  const nextTarget: Target = {
    id: createId("disabled"),
    name: trimmed,
    enabled: true,
    kind: "disabled",
    executables: [],
    bindings: [],
  };
  return [...targets, nextTarget];
}

export function removeTarget(targets: Target[], targetId: string): Target[] {
  return targets.filter((target) => target.id !== targetId);
}

export function nextExcludedListNumber(targets: Target[]): string {
  const disabledTargets = targets.filter((target) => target.kind === "disabled");
  let maxNum = disabledTargets.length;
  for (const target of disabledTargets) {
    const match = /(\d+)\s*$/.exec(target.name);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return String(maxNum + 1).padStart(2, "0");
}
