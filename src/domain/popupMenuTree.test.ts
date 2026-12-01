import { describe, expect, it } from "vitest";
import type { Action, PopupMenuItem } from "./types";
import {
  appendMenuItem,
  canDropMenuItem,
  countMenuItems,
  getAcceleratorKey,
  moveMenuItem,
  removeMenuItem,
  renameMenuItem,
  updateCommandMenuItem,
} from "./popupMenuTree";

const sampleAction: Action = {
  id: "act-copy",
  name: "Copy",
  type: "keys",
  value: "^c",
};

describe("popupMenuTree", () => {
  it("assigns 1..9 and 0 accelerators skipping separators and stops after 10 items", () => {
    const items: PopupMenuItem[] = [
      { id: "c1", kind: "command", action: sampleAction },
      { id: "s1", kind: "separator" },
      ...Array.from({ length: 10 }, (_, idx): PopupMenuItem => ({
        id: `c${idx + 2}`,
        kind: "command",
        action: sampleAction,
      })),
    ];

    expect(getAcceleratorKey(items, 0)).toBe("1");
    expect(getAcceleratorKey(items, 1)).toBeNull();
    expect(getAcceleratorKey(items, 2)).toBe("2");
    expect(getAcceleratorKey(items, 10)).toBe("0");
    expect(getAcceleratorKey(items, 11)).toBeNull();
  });

  it("appends, renames, counts, and removes nested submenu items immutably", () => {
    const initial: PopupMenuItem[] = [
      {
        id: "sub-1",
        kind: "submenu",
        label: "Edit",
        items: [{ id: "cmd-1", kind: "command", action: sampleAction }],
      },
      { id: "sep-1", kind: "separator" },
    ];

    const appended = appendMenuItem(initial, "sub-1", {
      id: "cmd-2",
      kind: "command",
      action: sampleAction,
    });
    expect(countMenuItems(appended)).toBe(3);

    const renamed = renameMenuItem(appended, "sub-1", "Text Tools");
    expect(renamed[0].kind === "submenu" && renamed[0].label).toBe("Text Tools");

    const renamedCmd = renameMenuItem(renamed, "cmd-2", "Quick Copy");
    expect(
      renamedCmd[0].kind === "submenu" &&
        renamedCmd[0].items[1].kind === "command" &&
        renamedCmd[0].items[1].label,
    ).toBe("Quick Copy");

    const pasteAction: Action = { id: "act-paste", name: "Paste", type: "keys", value: "^v" };
    const updatedCmd = updateCommandMenuItem(renamedCmd, "cmd-2", "Quick Paste", pasteAction);
    expect(
      updatedCmd[0].kind === "submenu" &&
        updatedCmd[0].items[1].kind === "command" && {
          label: updatedCmd[0].items[1].label,
          actionId: updatedCmd[0].items[1].action.id,
        },
    ).toEqual({ label: "Quick Paste", actionId: "act-paste" });

    const removed = removeMenuItem(updatedCmd, "cmd-1");
    expect(countMenuItems(removed)).toBe(2);
    expect(removed[0].kind === "submenu" && removed[0].items.map((x) => x.id)).toEqual(["cmd-2"]);
  });

  it("reorders items within the same level and moves items across submenus", () => {
    const tree: PopupMenuItem[] = [
      { id: "c1", kind: "command", action: sampleAction },
      {
        id: "sub-1",
        kind: "submenu",
        label: "Edit",
        items: [{ id: "c2", kind: "command", action: sampleAction }],
      },
      { id: "c3", kind: "command", action: sampleAction },
    ];

    // Move c3 before c1 at root
    const reordered = moveMenuItem(tree, "c3", "c1", "before");
    expect(reordered.map((x) => x.id)).toEqual(["c3", "c1", "sub-1"]);

    // Move c1 inside sub-1
    const movedIn = moveMenuItem(reordered, "c1", "sub-1", "inside");
    expect(movedIn.map((x) => x.id)).toEqual(["c3", "sub-1"]);
    expect(movedIn[1].kind === "submenu" && movedIn[1].items.map((x) => x.id)).toEqual(["c2", "c1"]);

    // Move c2 back out after c3
    const movedOut = moveMenuItem(movedIn, "c2", "c3", "after");
    expect(movedOut.map((x) => x.id)).toEqual(["c3", "c2", "sub-1"]);
    expect(movedOut[2].kind === "submenu" && movedOut[2].items.map((x) => x.id)).toEqual(["c1"]);
  });

  it("blocks cyclic drops of a submenu onto itself or its descendants", () => {
    const tree: PopupMenuItem[] = [
      {
        id: "sub-parent",
        kind: "submenu",
        label: "Parent",
        items: [
          {
            id: "sub-child",
            kind: "submenu",
            label: "Child",
            items: [{ id: "leaf", kind: "command", action: sampleAction }],
          },
        ],
      },
    ];

    expect(canDropMenuItem(tree, "sub-parent", "sub-parent", "inside")).toBe(false);
    expect(canDropMenuItem(tree, "sub-parent", "sub-child", "inside")).toBe(false);
    expect(canDropMenuItem(tree, "sub-parent", "leaf", "before")).toBe(false);
    expect(canDropMenuItem(tree, "leaf", "leaf", "after")).toBe(false);
    expect(moveMenuItem(tree, "sub-parent", "sub-child", "inside")).toBe(tree);
  });
});
