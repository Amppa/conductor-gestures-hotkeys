import React, { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import {
  Button,
  Card,
  makeStyles,
  Menu,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
} from "@fluentui/react-components";
import {
  ArrowRedo16Regular,
  ArrowUndo16Regular,
  FolderOpen16Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import type { Action, PopupMenu, PopupMenuItem } from "../../domain/types";
import {
  appendMenuItem,
  moveMenuItem,
  moveMenuItemToRoot,
  removeMenuItem,
  renameMenuItem,
  updateCommandMenuItem,
  type MenuDropPosition,
} from "../../domain/popupMenuTree";
import { createId } from "../../shared/ids";
import { PageHeader, usePageStyles } from "../../shared/pageStyles";
import { AddMenuItemsGroup } from "./CommandPickerMenu";
import { PopupMenuTreeList, type MenuDropTarget } from "./PopupMenuTreeNode";

const ROOT_DROP_ID = "__root__";
const MAX_HISTORY = 50;

const useStyles = makeStyles({
  cardHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  },
  historyActions: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  rootRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minHeight: "34px",
    padding: "4px 8px",
    borderRadius: tokens.borderRadiusSmall,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
    userSelect: "none",
    flex: 1,
    transition: "background-color 0.12s ease",
    ":hover": {
      backgroundColor: tokens.colorNeutralBackground2Hover,
    },
  },
  dropInside: {
    backgroundColor: tokens.colorBrandBackground2,
    outline: `1px dashed ${tokens.colorBrandStroke1}`,
  },
  rootChildren: {
    marginLeft: "16px",
    paddingLeft: "10px",
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  emptyState: {
    padding: "12px 10px",
    borderRadius: tokens.borderRadiusSmall,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground4,
    fontStyle: "italic",
  },
});

interface PopupMenusViewProps {
  popupMenus: PopupMenu[];
  actionTemplates: Action[];
  onUpdatePopupMenus: (updated: PopupMenu[]) => void;
}

export const PopupMenusView: React.FC<PopupMenusViewProps> = ({
  popupMenus,
  actionTemplates,
  onUpdatePopupMenus,
}) => {
  const { t } = useTranslation();
  const page = usePageStyles();
  const styles = useStyles();

  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<MenuDropTarget | null>(null);
  const [past, setPast] = useState<PopupMenuItem[][]>([]);
  const [future, setFuture] = useState<PopupMenuItem[][]>([]);

  const activeMenu: PopupMenu = useMemo(
    () =>
      popupMenus[0] ?? {
        id: "menu-quick",
        name: t("nav.popupMenu"),
        items: [],
      },
    [popupMenus, t],
  );

  const commitItems = useCallback(
    (nextItems: PopupMenuItem[]) => {
      if (popupMenus.length === 0) {
        onUpdatePopupMenus([{ ...activeMenu, items: nextItems }]);
        return;
      }
      onUpdatePopupMenus(
        popupMenus.map((menu, idx) =>
          idx === 0 ? { ...menu, items: nextItems } : menu,
        ),
      );
    },
    [activeMenu, onUpdatePopupMenus, popupMenus],
  );

  const updateActiveItems = (updater: (items: PopupMenuItem[]) => PopupMenuItem[]) => {
    const nextItems = updater(activeMenu.items);
    if (nextItems === activeMenu.items) {
      return;
    }
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), activeMenu.items]);
    setFuture([]);
    commitItems(nextItems);
  };

  const handleUndo = useCallback(() => {
    if (past.length === 0) {
      return;
    }
    const previousItems = past[past.length - 1];
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [activeMenu.items, ...prev]);
    commitItems(previousItems);
  }, [activeMenu.items, commitItems, past]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) {
      return;
    }
    const nextItems = future[0];
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), activeMenu.items]);
    commitItems(nextItems);
  }, [activeMenu.items, commitItems, future]);

  useEffect(() => {
    const onKeyDown = (evt: KeyboardEvent) => {
      const target = evt.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if (!evt.ctrlKey || evt.altKey) {
        return;
      }
      const key = evt.key.toLowerCase();
      if (key === "z" && !evt.shiftKey) {
        evt.preventDefault();
        handleUndo();
      } else if (key === "y" || (key === "z" && evt.shiftKey)) {
        evt.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRedo, handleUndo]);

  const handleAddCommand = (parentId: string | null, action: Action) => {
    const item: PopupMenuItem = {
      id: createId("pm-cmd"),
      kind: "command",
      action: { ...action },
    };
    updateActiveItems((items) => appendMenuItem(items, parentId, item));
    if (parentId) {
      setExpandedMap((prev) => ({ ...prev, [parentId]: true }));
    }
  };

  const handleAddSubmenu = (parentId: string | null) => {
    const item: PopupMenuItem = {
      id: createId("pm-sub"),
      kind: "submenu",
      label: t("popupMenus.newSubmenuName"),
      items: [],
    };
    updateActiveItems((items) => appendMenuItem(items, parentId, item));
    if (parentId) {
      setExpandedMap((prev) => ({ ...prev, [parentId]: true }));
    }
  };

  const handleAddSeparator = (parentId: string | null) => {
    const item: PopupMenuItem = {
      id: createId("pm-sep"),
      kind: "separator",
    };
    updateActiveItems((items) => appendMenuItem(items, parentId, item));
    if (parentId) {
      setExpandedMap((prev) => ({ ...prev, [parentId]: true }));
    }
  };

  const handleRenameItem = (itemId: string, label: string) => {
    updateActiveItems((items) => renameMenuItem(items, itemId, label));
  };

  const handleUpdateCommandItem = (itemId: string, label: string, action: Action) => {
    updateActiveItems((items) => updateCommandMenuItem(items, itemId, label, action));
  };

  const handleDeleteItem = (itemId: string) => {
    updateActiveItems((items) => removeMenuItem(items, itemId));
  };

  const handleToggleCollapse = (submenuId: string) => {
    setExpandedMap((prev) => ({ ...prev, [submenuId]: !prev[submenuId] }));
  };

  const handleDropItem = (dstId: string, position: MenuDropPosition) => {
    if (!draggingId) {
      return;
    }
    updateActiveItems((items) => moveMenuItem(items, draggingId, dstId, position));
    if (position === "inside") {
      setExpandedMap((prev) => ({ ...prev, [dstId]: true }));
    }
    setDraggingId(null);
    setDropTarget(null);
  };

  const handleDragOverRoot = (evt: DragEvent<HTMLElement>) => {
    if (!draggingId) return;
    evt.preventDefault();
    evt.stopPropagation();
    evt.dataTransfer.dropEffect = "move";
    if (dropTarget?.itemId !== ROOT_DROP_ID) {
      setDropTarget({ itemId: ROOT_DROP_ID, position: "inside" });
    }
  };

  const handleDropOnRoot = (evt: DragEvent<HTMLElement>) => {
    if (!draggingId) return;
    evt.preventDefault();
    evt.stopPropagation();
    updateActiveItems((items) => moveMenuItemToRoot(items, draggingId));
    setDraggingId(null);
    setDropTarget(null);
  };

  const handleDragEndItem = () => {
    setDraggingId(null);
    setDropTarget(null);
  };

  const rootAddMenu = (
    <MenuPopover>
      <MenuList>
        <AddMenuItemsGroup
          templates={actionTemplates}
          onAddCommand={(act) => handleAddCommand(null, act)}
          onAddSubmenu={() => handleAddSubmenu(null)}
          onAddSeparator={() => handleAddSeparator(null)}
        />
      </MenuList>
    </MenuPopover>
  );

  return (
    <div className={page.container}>
      <PageHeader
        title={t("nav.popupMenu")}
        description={t("popupMenus.description")}
      />

      <Card className={page.card}>
        <div>
          <div className={styles.cardHeader}>
            <Menu openOnContext>
              <MenuTrigger disableButtonEnhancement>
                <div
                  className={`${styles.rootRow} ${
                    dropTarget?.itemId === ROOT_DROP_ID ? styles.dropInside : ""
                  }`}
                  onDragOver={handleDragOverRoot}
                  onDrop={handleDropOnRoot}
                >
                  <FolderOpen16Regular style={{ color: tokens.colorNeutralForeground1, flexShrink: 0 }} />
                  <span>{t("popupMenus.rootNode")}</span>
                </div>
              </MenuTrigger>
              {rootAddMenu}
            </Menu>

            <div className={styles.historyActions}>
              <Button
                size="small"
                appearance="secondary"
                icon={<ArrowUndo16Regular />}
                disabled={past.length === 0}
                title={`${t("popupMenus.undo")} (Ctrl+Z)`}
                onClick={handleUndo}
              >
                {t("popupMenus.undo")}
              </Button>
              <Button
                size="small"
                appearance="secondary"
                icon={<ArrowRedo16Regular />}
                disabled={future.length === 0}
                title={`${t("popupMenus.redo")} (Ctrl+Y)`}
                onClick={handleRedo}
              >
                {t("popupMenus.redo")}
              </Button>
            </div>
          </div>

          <div className={styles.rootChildren}>
            {activeMenu.items.length === 0 ? (
              <Menu openOnContext>
                <MenuTrigger disableButtonEnhancement>
                  <div
                    className={`${styles.emptyState} ${
                      dropTarget?.itemId === ROOT_DROP_ID ? styles.dropInside : ""
                    }`}
                    onDragOver={handleDragOverRoot}
                    onDrop={handleDropOnRoot}
                  >
                    {t("popupMenus.emptyItems")}
                  </div>
                </MenuTrigger>
                {rootAddMenu}
              </Menu>
            ) : (
              <PopupMenuTreeList
                rootItems={activeMenu.items}
                items={activeMenu.items}
                actionTemplates={actionTemplates}
                expandedMap={expandedMap}
                draggingId={draggingId}
                dropTarget={dropTarget}
                onDragStartItem={setDraggingId}
                onDragHoverTarget={setDropTarget}
                onDropItem={handleDropItem}
                onDragEndItem={handleDragEndItem}
                onToggleCollapse={handleToggleCollapse}
                onAddCommand={handleAddCommand}
                onAddSubmenu={handleAddSubmenu}
                onAddSeparator={handleAddSeparator}
                onRenameItem={handleRenameItem}
                onUpdateCommandItem={handleUpdateCommandItem}
                onDeleteItem={handleDeleteItem}
              />
            )}
          </div>
        </div>
      </Card>
    </div>
  );
};
