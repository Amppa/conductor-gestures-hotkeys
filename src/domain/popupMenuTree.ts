import type { Action, PopupMenuItem } from "./types";

const ACCELERATOR_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const;

/**
 * Returns the 1..9, 0 accelerator key for the item at `idx` in a sibling list.
 * Separators do not consume numbers, and items beyond the 10th get no accelerator.
 */
export function getAcceleratorKey(items: PopupMenuItem[], idx: number): string | null {
  const target = items[idx];
  if (!target || target.kind === "separator") {
    return null;
  }
  let slot = 0;
  for (let i = 0; i < idx; i += 1) {
    if (items[i].kind !== "separator") {
      slot += 1;
    }
  }
  return slot < ACCELERATOR_KEYS.length ? ACCELERATOR_KEYS[slot] : null;
}

/**
 * Counts all non-separator items recursively in a menu tree.
 */
export function countMenuItems(items: PopupMenuItem[]): number {
  let cnt = 0;
  for (const item of items) {
    if (item.kind === "command") {
      cnt += 1;
    } else if (item.kind === "submenu") {
      cnt += 1 + countMenuItems(item.items);
    }
  }
  return cnt;
}

/**
 * Appends `newItem` to the root list (when `parentId` is null) or to the
 * specified submenu's children.
 */
export function appendMenuItem(
  items: PopupMenuItem[],
  parentId: string | null,
  newItem: PopupMenuItem,
): PopupMenuItem[] {
  if (parentId === null) {
    return [...items, newItem];
  }
  return items.map((item) => {
    if (item.kind !== "submenu") {
      return item;
    }
    if (item.id === parentId) {
      return { ...item, items: [...item.items, newItem] };
    }
    const nextChildren = appendMenuItem(item.items, parentId, newItem);
    return nextChildren === item.items ? item : { ...item, items: nextChildren };
  });
}

/**
 * Removes an item (and its subtree if it is a submenu) by id anywhere in the tree.
 */
export function removeMenuItem(items: PopupMenuItem[], itemId: string): PopupMenuItem[] {
  const next: PopupMenuItem[] = [];
  let changed = false;
  for (const item of items) {
    if (item.id === itemId) {
      changed = true;
      continue;
    }
    if (item.kind === "submenu") {
      const nextChildren = removeMenuItem(item.items, itemId);
      if (nextChildren !== item.items) {
        changed = true;
        next.push({ ...item, items: nextChildren });
        continue;
      }
    }
    next.push(item);
  }
  return changed ? next : items;
}

/**
 * Updates the display label of a submenu or command node by id anywhere in the tree.
 */
export function renameMenuItem(
  items: PopupMenuItem[],
  itemId: string,
  label: string,
): PopupMenuItem[] {
  const trimmed = label.trim();
  if (!trimmed) {
    return items;
  }
  return items.map((item) => {
    if (item.id === itemId && (item.kind === "submenu" || item.kind === "command")) {
      return { ...item, label: trimmed };
    }
    if (item.kind === "submenu") {
      const nextChildren = renameMenuItem(item.items, itemId, trimmed);
      return nextChildren === item.items ? item : { ...item, items: nextChildren };
    }
    return item;
  });
}

/**
 * Updates both the display label and bound action of a command node by id.
 */
export function updateCommandMenuItem(
  items: PopupMenuItem[],
  itemId: string,
  label: string,
  action: Action,
): PopupMenuItem[] {
  const trimmed = label.trim();
  return items.map((item) => {
    if (item.id === itemId && item.kind === "command") {
      return {
        ...item,
        label: trimmed || undefined,
        action: { ...action },
      };
    }
    if (item.kind === "submenu") {
      const nextChildren = updateCommandMenuItem(item.items, itemId, label, action);
      return nextChildren === item.items ? item : { ...item, items: nextChildren };
    }
    return item;
  });
}

export type MenuDropPosition = "before" | "after" | "inside";

function findMenuItem(items: PopupMenuItem[], itemId: string): PopupMenuItem | null {
  for (const item of items) {
    if (item.id === itemId) {
      return item;
    }
    if (item.kind === "submenu") {
      const found = findMenuItem(item.items, itemId);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

function containsMenuItem(items: PopupMenuItem[], itemId: string): boolean {
  return findMenuItem(items, itemId) !== null;
}

function insertRelative(
  items: PopupMenuItem[],
  dstId: string,
  node: PopupMenuItem,
  position: "before" | "after",
): PopupMenuItem[] {
  const idx = items.findIndex((item) => item.id === dstId);
  if (idx !== -1) {
    const next = [...items];
    next.splice(position === "before" ? idx : idx + 1, 0, node);
    return next;
  }
  let changed = false;
  const mapped = items.map((item) => {
    if (item.kind !== "submenu") {
      return item;
    }
    const nextChildren = insertRelative(item.items, dstId, node, position);
    if (nextChildren !== item.items) {
      changed = true;
      return { ...item, items: nextChildren };
    }
    return item;
  });
  return changed ? mapped : items;
}

/**
 * Checks whether moving `srcId` to `dstId` at `position` is valid and cycle-free.
 */
export function canDropMenuItem(
  items: PopupMenuItem[],
  srcId: string,
  dstId: string,
  position: MenuDropPosition,
): boolean {
  if (!srcId || !dstId || srcId === dstId) {
    return false;
  }
  const srcNode = findMenuItem(items, srcId);
  const dstNode = findMenuItem(items, dstId);
  if (!srcNode || !dstNode) {
    return false;
  }
  if (position === "inside" && dstNode.kind !== "submenu") {
    return false;
  }
  if (srcNode.kind === "submenu" && containsMenuItem(srcNode.items, dstId)) {
    return false;
  }
  return true;
}

/**
 * Moves `srcId` before, after, or inside `dstId` while preventing cycles.
 */
export function moveMenuItem(
  items: PopupMenuItem[],
  srcId: string,
  dstId: string,
  position: MenuDropPosition,
): PopupMenuItem[] {
  if (!canDropMenuItem(items, srcId, dstId, position)) {
    return items;
  }
  const srcNode = findMenuItem(items, srcId);
  if (!srcNode) {
    return items;
  }
  const withoutSrc = removeMenuItem(items, srcId);
  if (position === "inside") {
    return appendMenuItem(withoutSrc, dstId, srcNode);
  }
  return insertRelative(withoutSrc, dstId, srcNode, position);
}

/**
 * Moves any item to the end of the root level.
 */
export function moveMenuItemToRoot(items: PopupMenuItem[], srcId: string): PopupMenuItem[] {
  const srcNode = findMenuItem(items, srcId);
  if (!srcNode) {
    return items;
  }
  const withoutSrc = removeMenuItem(items, srcId);
  return [...withoutSrc, srcNode];
}
