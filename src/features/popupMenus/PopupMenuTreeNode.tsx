import { useState, type DragEvent } from "react";
import {
  Button,
  Input,
  makeStyles,
  Menu,
  MenuDivider,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
} from "@fluentui/react-components";
import {
  Checkmark16Regular,
  ChevronDown16Regular,
  Delete16Regular,
  Dismiss16Regular,
  Flash16Regular,
  Folder16Regular,
  FolderOpen16Regular,
  Navigation16Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import type { Action, PopupMenuItem } from "../../domain/types";
import { COMMAND_CATEGORIES, getCommandCategory } from "../../domain/commandCategories";
import {
  canDropMenuItem,
  getAcceleratorKey,
  type MenuDropPosition,
} from "../../domain/popupMenuTree";
import { formatActionName } from "../../shared/displayNames";
import { AddMenuItemsGroup } from "./CommandPickerMenu";

export interface MenuDropTarget {
  itemId: string;
  position: MenuDropPosition;
}

const useStyles = makeStyles({
  nodeWrapper: {
    display: "flex",
    flexDirection: "column",
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "32px",
    padding: "3px 8px",
    borderRadius: tokens.borderRadiusSmall,
    borderTop: "2px solid transparent",
    borderBottom: "2px solid transparent",
    cursor: "grab",
    transition: "background-color 0.12s ease",
    ":hover": {
      backgroundColor: tokens.colorNeutralBackground2Hover,
    },
    ":active": {
      cursor: "grabbing",
    },
  },
  rowEditing: {
    cursor: "default",
    ":active": {
      cursor: "default",
    },
  },
  separatorRow: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "24px",
    padding: "2px 8px",
    borderRadius: tokens.borderRadiusSmall,
    borderTop: "2px solid transparent",
    borderBottom: "2px solid transparent",
    cursor: "grab",
    ":hover": {
      backgroundColor: tokens.colorNeutralBackground2Hover,
    },
    ":active": {
      cursor: "grabbing",
    },
  },
  draggingRow: {
    opacity: 0.45,
  },
  dropBefore: {
    borderTop: `2px solid ${tokens.colorBrandStroke1}`,
  },
  dropAfter: {
    borderBottom: `2px solid ${tokens.colorBrandStroke1}`,
  },
  dropInside: {
    backgroundColor: tokens.colorBrandBackground2,
    outline: `1px dashed ${tokens.colorBrandStroke1}`,
  },
  iconSlot: {
    width: "20px",
    height: "20px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    color: tokens.colorNeutralForeground1,
  },
  folderToggleBtn: {
    minWidth: "20px",
    width: "20px",
    height: "20px",
    padding: 0,
    color: tokens.colorNeutralForeground1,
    flexShrink: 0,
  },
  separatorLine: {
    flex: 1,
    height: "1px",
    backgroundColor: tokens.colorNeutralStroke2,
  },
  separatorTag: {
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground4,
    userSelect: "none",
  },
  contentGroup: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    flex: 1,
    minWidth: 0,
  },
  orderPrefix: {
    minWidth: "16px",
    flexShrink: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    fontVariantNumeric: "tabular-nums",
    userSelect: "none",
  },
  orderPrefixMuted: {
    minWidth: "16px",
    flexShrink: 0,
    color: tokens.colorNeutralForeground4,
    fontSize: tokens.fontSizeBase300,
    userSelect: "none",
  },
  editableLabel: {
    cursor: "text",
    padding: "1px 4px",
    marginLeft: "-2px",
    borderRadius: tokens.borderRadiusSmall,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    ":hover": {
      backgroundColor: tokens.colorNeutralBackground3Hover,
    },
  },
  submenuLabel: {
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  cmdLabel: {
    color: tokens.colorNeutralForeground1,
  },
  childrenBox: {
    marginLeft: "18px",
    paddingLeft: "10px",
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  emptyChild: {
    padding: "4px 10px",
    borderRadius: tokens.borderRadiusSmall,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground4,
    fontStyle: "italic",
  },
  renameRow: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "6px",
    flex: 1,
  },
  cmdPickerBtn: {
    maxWidth: "240px",
    justifyContent: "space-between",
  },
  cmdPickerMenu: {
    width: "max-content",
    maxWidth: "min(420px, calc(100vw - 48px))",
    maxHeight: "260px",
    overflowY: "auto",
    overflowX: "hidden",
  },
});

interface PopupMenuTreeListProps {
  rootItems: PopupMenuItem[];
  items: PopupMenuItem[];
  actionTemplates: Action[];
  expandedMap: Record<string, boolean>;
  draggingId: string | null;
  dropTarget: MenuDropTarget | null;
  onDragStartItem: (itemId: string) => void;
  onDragHoverTarget: (target: MenuDropTarget | null) => void;
  onDropItem: (dstId: string, position: MenuDropPosition) => void;
  onDragEndItem: () => void;
  onToggleCollapse: (submenuId: string) => void;
  onAddCommand: (parentId: string, action: Action) => void;
  onAddSubmenu: (parentId: string) => void;
  onAddSeparator: (parentId: string) => void;
  onRenameItem: (itemId: string, label: string) => void;
  onUpdateCommandItem: (itemId: string, label: string, action: Action) => void;
  onDeleteItem: (itemId: string) => void;
}

export function PopupMenuTreeList({
  rootItems,
  items,
  actionTemplates,
  expandedMap,
  draggingId,
  dropTarget,
  onDragStartItem,
  onDragHoverTarget,
  onDropItem,
  onDragEndItem,
  onToggleCollapse,
  onAddCommand,
  onAddSubmenu,
  onAddSeparator,
  onRenameItem,
  onUpdateCommandItem,
  onDeleteItem,
}: PopupMenuTreeListProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftAction, setDraftAction] = useState<Action | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const startRenameSubmenu = (id: string, current: string) => {
    setEditingId(id);
    setDraftLabel(current);
    setDraftAction(null);
    setPickerOpen(false);
  };

  const startEditCommand = (id: string, currentLabel: string, currentAction: Action) => {
    setEditingId(id);
    setDraftLabel(currentLabel);
    setDraftAction({ ...currentAction });
    setPickerOpen(false);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraftAction(null);
    setPickerOpen(false);
  };

  const commitSubmenuRename = (id: string) => {
    if (draftLabel.trim()) {
      onRenameItem(id, draftLabel);
    }
    cancelEdit();
  };

  const commitCommandEdit = (id: string) => {
    if (draftAction) {
      onUpdateCommandItem(id, draftLabel, draftAction);
    }
    cancelEdit();
  };

  const computeDropPos = (
    evt: DragEvent<HTMLElement>,
    allowInside: boolean,
  ): MenuDropPosition => {
    const rect = evt.currentTarget.getBoundingClientRect();
    const ratio = rect.height > 0 ? (evt.clientY - rect.top) / rect.height : 0.5;
    if (allowInside) {
      if (ratio < 0.25) return "before";
      if (ratio > 0.75) return "after";
      return "inside";
    }
    return ratio < 0.5 ? "before" : "after";
  };

  const makeRowDragProps = (itemId: string, allowInside: boolean, disabled = false) => ({
    draggable: !disabled,
    onDragStart: (evt: DragEvent<HTMLElement>) => {
      if (disabled) {
        evt.preventDefault();
        return;
      }
      evt.stopPropagation();
      evt.dataTransfer.effectAllowed = "move";
      evt.dataTransfer.setData("text/plain", itemId);
      onDragStartItem(itemId);
    },
    onDragOver: (evt: DragEvent<HTMLElement>) => {
      if (!draggingId) return;
      const pos = computeDropPos(evt, allowInside);
      if (!canDropMenuItem(rootItems, draggingId, itemId, pos)) {
        return;
      }
      evt.preventDefault();
      evt.stopPropagation();
      evt.dataTransfer.dropEffect = "move";
      if (dropTarget?.itemId !== itemId || dropTarget?.position !== pos) {
        onDragHoverTarget({ itemId, position: pos });
      }
    },
    onDrop: (evt: DragEvent<HTMLElement>) => {
      if (!draggingId) return;
      const pos = computeDropPos(evt, allowInside);
      if (!canDropMenuItem(rootItems, draggingId, itemId, pos)) {
        return;
      }
      evt.preventDefault();
      evt.stopPropagation();
      onDropItem(itemId, pos);
    },
    onDragEnd: () => {
      onDragEndItem();
    },
  });

  const getRowDropClass = (itemId: string): string => {
    const classes: string[] = [];
    if (draggingId === itemId) {
      classes.push(styles.draggingRow);
    }
    if (dropTarget?.itemId === itemId) {
      if (dropTarget.position === "before") classes.push(styles.dropBefore);
      else if (dropTarget.position === "after") classes.push(styles.dropAfter);
      else if (dropTarget.position === "inside") classes.push(styles.dropInside);
    }
    return classes.join(" ");
  };

  const renderSubmenuInlineRename = (id: string) => (
    <div className={styles.renameRow} onClick={(evt) => evt.stopPropagation()}>
      <Input
        size="small"
        autoFocus
        value={draftLabel}
        onChange={(_, data) => setDraftLabel(data.value)}
        onBlur={() => commitSubmenuRename(id)}
        onKeyDown={(evt) => {
          if (evt.key === "Enter") {
            commitSubmenuRename(id);
          } else if (evt.key === "Escape") {
            cancelEdit();
          }
        }}
      />
      <Button
        size="small"
        appearance="subtle"
        icon={<Checkmark16Regular />}
        onMouseDown={(evt) => {
          evt.preventDefault();
          commitSubmenuRename(id);
        }}
      />
      <Button
        size="small"
        appearance="subtle"
        icon={<Dismiss16Regular />}
        onMouseDown={(evt) => {
          evt.preventDefault();
          cancelEdit();
        }}
      />
    </div>
  );

  const renderCommandInlineEdit = (id: string) => {
    const activeAction = draftAction;
    const actionLabel = activeAction ? formatActionName(t, activeAction) : "";

    return (
      <div
        className={styles.renameRow}
        onClick={(evt) => evt.stopPropagation()}
        onBlur={(evt) => {
          if (pickerOpen) {
            return;
          }
          const nextFocus = evt.relatedTarget as Node | null;
          if (nextFocus && evt.currentTarget.contains(nextFocus)) {
            return;
          }
          commitCommandEdit(id);
        }}
      >
        <Input
          size="small"
          autoFocus
          value={draftLabel}
          onChange={(_, data) => setDraftLabel(data.value)}
          onKeyDown={(evt) => {
            if (evt.key === "Enter") {
              commitCommandEdit(id);
            } else if (evt.key === "Escape") {
              cancelEdit();
            }
          }}
        />
        <Menu open={pickerOpen} onOpenChange={(_, data) => setPickerOpen(data.open)}>
          <MenuTrigger disableButtonEnhancement>
            <Button
              size="small"
              appearance="secondary"
              className={styles.cmdPickerBtn}
              icon={<ChevronDown16Regular />}
              iconPosition="after"
              onMouseDown={(evt) => evt.stopPropagation()}
            >
              {actionLabel}
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList className={styles.cmdPickerMenu}>
              {COMMAND_CATEGORIES.map((category) => {
                const catItems = actionTemplates.filter(
                  (act) => getCommandCategory(act) === category,
                );
                return (
                  <Menu key={category}>
                    <MenuTrigger disableButtonEnhancement>
                      <MenuItem icon={<Navigation16Regular />}>
                        {t(`nav.${category}`)}
                      </MenuItem>
                    </MenuTrigger>
                    <MenuPopover>
                      <MenuList className={styles.cmdPickerMenu}>
                        {catItems.length === 0 ? (
                          <MenuItem disabled>{t("popupMenus.noCommandsInCategory")}</MenuItem>
                        ) : (
                          catItems.map((act) => (
                            <MenuItem
                              key={act.id}
                              onClick={() => {
                                const prevDefault = activeAction
                                  ? formatActionName(t, activeAction)
                                  : "";
                                const nextDefault = formatActionName(t, act);
                                if (!draftLabel.trim() || draftLabel.trim() === prevDefault) {
                                  setDraftLabel(nextDefault);
                                }
                                setDraftAction({ ...act });
                                setPickerOpen(false);
                              }}
                            >
                              {formatActionName(t, act)}
                            </MenuItem>
                          ))
                        )}
                      </MenuList>
                    </MenuPopover>
                  </Menu>
                );
              })}
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button
          size="small"
          appearance="subtle"
          icon={<Checkmark16Regular />}
          onMouseDown={(evt) => {
            evt.preventDefault();
            commitCommandEdit(id);
          }}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<Dismiss16Regular />}
          onMouseDown={(evt) => {
            evt.preventDefault();
            cancelEdit();
          }}
        />
      </div>
    );
  };

  return (
    <>
      {items.map((item, idx) => {
        const dropClass = getRowDropClass(item.id);
        const isEditing = editingId === item.id;

        if (item.kind === "separator") {
          return (
            <Menu key={item.id} openOnContext>
              <MenuTrigger disableButtonEnhancement>
                <div
                  className={`${styles.separatorRow} ${dropClass}`}
                  {...makeRowDragProps(item.id, false)}
                >
                  <span className={styles.iconSlot} />
                  <div className={styles.separatorLine} />
                  <span className={styles.separatorTag}>{t("popupMenus.separator")}</span>
                  <div className={styles.separatorLine} />
                </div>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <MenuItem
                    icon={<Delete16Regular />}
                    onClick={() => onDeleteItem(item.id)}
                  >
                    {t("popupMenus.deleteItem")}
                  </MenuItem>
                </MenuList>
              </MenuPopover>
            </Menu>
          );
        }

        const accel = getAcceleratorKey(items, idx);

        if (item.kind === "command") {
          const displayLabel = item.label?.trim() || formatActionName(t, item.action);
          return (
            <Menu key={item.id} openOnContext>
              <MenuTrigger disableButtonEnhancement>
                <div
                  className={`${styles.row} ${isEditing ? styles.rowEditing : ""} ${dropClass}`}
                  {...makeRowDragProps(item.id, false, isEditing)}
                >
                  <span className={styles.iconSlot}>
                    <Flash16Regular />
                  </span>
                  <div className={styles.contentGroup}>
                    {accel ? (
                      <span className={styles.orderPrefix}>{accel}.</span>
                    ) : (
                      <span className={styles.orderPrefixMuted} />
                    )}
                    {isEditing ? (
                      renderCommandInlineEdit(item.id)
                    ) : (
                      <span
                        className={`${styles.editableLabel} ${styles.cmdLabel}`}
                        title={t("popupMenus.clickToRename")}
                        onClick={(evt) => {
                          evt.stopPropagation();
                          startEditCommand(item.id, displayLabel, item.action);
                        }}
                      >
                        {displayLabel}
                      </span>
                    )}
                  </div>
                </div>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <MenuItem
                    icon={<Delete16Regular />}
                    onClick={() => onDeleteItem(item.id)}
                  >
                    {t("popupMenus.deleteItem")}
                  </MenuItem>
                </MenuList>
              </MenuPopover>
            </Menu>
          );
        }

        const isCollapsed = !expandedMap[item.id];

        return (
          <div key={item.id} className={styles.nodeWrapper}>
            <Menu openOnContext>
              <MenuTrigger disableButtonEnhancement>
                <div
                  className={`${styles.row} ${isEditing ? styles.rowEditing : ""} ${dropClass}`}
                  {...makeRowDragProps(item.id, true, isEditing)}
                >
                  <Button
                    size="small"
                    appearance="subtle"
                    className={styles.folderToggleBtn}
                    icon={isCollapsed ? <Folder16Regular /> : <FolderOpen16Regular />}
                    onClick={(evt) => {
                      evt.stopPropagation();
                      onToggleCollapse(item.id);
                    }}
                    title={isCollapsed ? t("popupMenus.expandSubmenu") : t("popupMenus.collapseSubmenu")}
                    aria-label={isCollapsed ? t("popupMenus.expandSubmenu") : t("popupMenus.collapseSubmenu")}
                  />
                  <div className={styles.contentGroup}>
                    {accel ? (
                      <span className={styles.orderPrefix}>{accel}.</span>
                    ) : (
                      <span className={styles.orderPrefixMuted} />
                    )}
                    {isEditing ? (
                      renderSubmenuInlineRename(item.id)
                    ) : (
                      <span
                        className={`${styles.editableLabel} ${styles.submenuLabel}`}
                        title={t("popupMenus.clickToRename")}
                        onClick={(evt) => {
                          evt.stopPropagation();
                          startRenameSubmenu(item.id, item.label);
                        }}
                      >
                        {item.label}
                      </span>
                    )}
                  </div>
                </div>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <AddMenuItemsGroup
                    templates={actionTemplates}
                    onAddCommand={(act) => onAddCommand(item.id, act)}
                    onAddSubmenu={() => onAddSubmenu(item.id)}
                    onAddSeparator={() => onAddSeparator(item.id)}
                  />
                  <MenuDivider />
                  <MenuItem
                    icon={<Delete16Regular />}
                    onClick={() => onDeleteItem(item.id)}
                  >
                    {t("popupMenus.deleteItem")}
                  </MenuItem>
                </MenuList>
              </MenuPopover>
            </Menu>

            {!isCollapsed && (
              <div className={styles.childrenBox}>
                {item.items.length === 0 ? (
                  <Menu openOnContext>
                    <MenuTrigger disableButtonEnhancement>
                      <div
                        className={`${styles.emptyChild} ${
                          dropTarget?.itemId === item.id && dropTarget.position === "inside"
                            ? styles.dropInside
                            : ""
                        }`}
                        onDragOver={(evt) => {
                          if (!draggingId || !canDropMenuItem(rootItems, draggingId, item.id, "inside")) {
                            return;
                          }
                          evt.preventDefault();
                          evt.stopPropagation();
                          evt.dataTransfer.dropEffect = "move";
                          if (dropTarget?.itemId !== item.id || dropTarget.position !== "inside") {
                            onDragHoverTarget({ itemId: item.id, position: "inside" });
                          }
                        }}
                        onDrop={(evt) => {
                          if (!draggingId || !canDropMenuItem(rootItems, draggingId, item.id, "inside")) {
                            return;
                          }
                          evt.preventDefault();
                          evt.stopPropagation();
                          onDropItem(item.id, "inside");
                        }}
                      >
                        {t("popupMenus.emptySubmenu")}
                      </div>
                    </MenuTrigger>
                    <MenuPopover>
                      <MenuList>
                        <AddMenuItemsGroup
                          templates={actionTemplates}
                          onAddCommand={(act) => onAddCommand(item.id, act)}
                          onAddSubmenu={() => onAddSubmenu(item.id)}
                          onAddSeparator={() => onAddSeparator(item.id)}
                        />
                      </MenuList>
                    </MenuPopover>
                  </Menu>
                ) : (
                  <PopupMenuTreeList
                    rootItems={rootItems}
                    items={item.items}
                    actionTemplates={actionTemplates}
                    expandedMap={expandedMap}
                    draggingId={draggingId}
                    dropTarget={dropTarget}
                    onDragStartItem={onDragStartItem}
                    onDragHoverTarget={onDragHoverTarget}
                    onDropItem={onDropItem}
                    onDragEndItem={onDragEndItem}
                    onToggleCollapse={onToggleCollapse}
                    onAddCommand={onAddCommand}
                    onAddSubmenu={onAddSubmenu}
                    onAddSeparator={onAddSeparator}
                    onRenameItem={onRenameItem}
                    onUpdateCommandItem={onUpdateCommandItem}
                    onDeleteItem={onDeleteItem}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
