import React, { useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  Subtitle2,
  Tag,
  Tooltip,
  makeStyles,
  mergeClasses,
  tokens,
} from "@fluentui/react-components";
import {
  Add16Regular,
  Checkmark16Regular,
  Delete16Regular,
  Dismiss16Regular,
  Edit16Regular,
} from "@fluentui/react-icons";
import { Target } from "../../domain/types";
import {
  addDisabledTarget,
  addExecutable,
  moveExecutable,
  nextExcludedListNumber,
  removeExecutable,
  removeTarget,
  renameTarget,
  setTargetEnabled,
} from "../../domain/targetMutations";
import { AddProcessDialog } from "./AddProcessDialog";
import { PageHeader, usePageStyles } from "../../shared/pageStyles";
import { formatScopeName } from "../../shared/displayNames";

const useStyles = makeStyles({
  toolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    flexWrap: "wrap",
  },
  hintBanner: {
    padding: "8px 14px",
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    flex: "1 1 auto",
  },
  listStack: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  card: {
    padding: "16px 20px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    backgroundColor: tokens.colorNeutralBackground1,
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  },
  titleGroup: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  renameRow: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
  },
  disabledText: {
    color: tokens.colorNeutralForeground4,
  },
  tagList: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    alignItems: "center",
    minHeight: "32px",
  },
  disabledTagList: {
    opacity: 0.55,
  },
  draggableTag: {
    cursor: "grab",
    ":active": {
      cursor: "grabbing",
    },
  },
  disabledTag: {
    color: tokens.colorNeutralForeground4,
  },
  dropTargetCard: {
    outline: `2px solid ${tokens.colorBrandStroke1}`,
  },
  emptyText: {
    color: tokens.colorNeutralForeground4,
    fontSize: tokens.fontSizeBase200,
    fontStyle: "italic",
  },
});

interface ExcludedViewProps {
  targets: Target[];
  onUpdateTargets: (targets: Target[]) => void;
}

export const ExcludedView: React.FC<ExcludedViewProps> = ({
  targets,
  onUpdateTargets,
}) => {
  const page = usePageStyles();
  const styles = useStyles();
  const { t } = useTranslation();
  const [addProcessTargetId, setAddProcessTargetId] = useState<string | null>(
    null,
  );
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [pendingDeleteListId, setPendingDeleteListId] = useState<string | null>(
    null,
  );
  const [draggingExe, setDraggingExe] = useState<{
    listId: string;
    exe: string;
  } | null>(null);
  const [hoverListId, setHoverListId] = useState<string | null>(null);

  const excludedLists = targets.filter((target) => target.kind === "disabled");

  const handleAddList = () => {
    const num = nextExcludedListNumber(targets);
    const defaultName = t("targets.excludedListDefaultName", { num });
    onUpdateTargets(addDisabledTarget(targets, defaultName));
  };

  const handleToggleEnabled = (listId: string, enabled: boolean) => {
    onUpdateTargets(setTargetEnabled(targets, listId, enabled));
  };

  const handleStartRename = (list: Target) => {
    setEditingListId(list.id);
    setDraftName(formatScopeName(t, list));
  };

  const handleSaveRename = (listId: string) => {
    onUpdateTargets(renameTarget(targets, listId, draftName));
    setEditingListId(null);
  };

  const handleCancelRename = () => {
    setEditingListId(null);
  };

  const handleConfirmDeleteList = () => {
    if (!pendingDeleteListId) {
      return;
    }
    onUpdateTargets(removeTarget(targets, pendingDeleteListId));
    setPendingDeleteListId(null);
  };

  const handleAddExe = (processName: string) => {
    if (!addProcessTargetId) {
      return;
    }
    const exe = processName.trim().toLowerCase();
    if (!exe) {
      return;
    }
    onUpdateTargets(addExecutable(targets, addProcessTargetId, exe));
    setAddProcessTargetId(null);
  };

  const handleDeleteExe = (listId: string, executable: string) => {
    onUpdateTargets(removeExecutable(targets, listId, executable));
  };

  const handleCardDragOver = (
    event: DragEvent<HTMLElement>,
    listId: string,
  ) => {
    if (!draggingExe || draggingExe.listId === listId) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setHoverListId(listId);
  };

  const handleCardDragLeave = (
    event: DragEvent<HTMLElement>,
    listId: string,
  ) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) {
      setHoverListId((prev) => (prev === listId ? null : prev));
    }
  };

  const handleCardDrop = (event: DragEvent<HTMLElement>, listId: string) => {
    event.preventDefault();
    if (draggingExe && draggingExe.listId !== listId) {
      onUpdateTargets(
        moveExecutable(targets, draggingExe.listId, listId, draggingExe.exe),
      );
    }
    setDraggingExe(null);
    setHoverListId(null);
  };

  const addProcessTarget = excludedLists.find(
    (item) => item.id === addProcessTargetId,
  );
  const pendingDeleteTarget = excludedLists.find(
    (item) => item.id === pendingDeleteListId,
  );

  return (
    <div className={page.container}>
      <PageHeader title={t("nav.excluded")} />

      <div className={styles.toolbar}>
        <div className={styles.hintBanner}>{t("targets.disabledDesc")}</div>
        <Button
          size="small"
          appearance="secondary"
          icon={<Add16Regular />}
          onClick={handleAddList}
        >
          {t("targets.addExcludedList")}
        </Button>
      </div>

      {excludedLists.length === 0 ? (
        <Card className={styles.card}>
          <span className={styles.emptyText}>
            {t("targets.noExcludedLists")}
          </span>
        </Card>
      ) : (
        <div className={styles.listStack}>
          {excludedLists.map((list) => {
            const displayName = formatScopeName(t, list);
            const isDisabled = !list.enabled;
            const isDropTarget = hoverListId === list.id;
            return (
              <Card
                key={list.id}
                className={mergeClasses(
                  styles.card,
                  isDropTarget && styles.dropTargetCard,
                )}
                onDragOver={(event) => handleCardDragOver(event, list.id)}
                onDragLeave={(event) => handleCardDragLeave(event, list.id)}
                onDrop={(event) => handleCardDrop(event, list.id)}
              >
                <div className={styles.cardHeader}>
                  <div className={styles.titleGroup}>
                    <Tooltip
                      content={t("targets.toggleExcludedListTip")}
                      relationship="label"
                    >
                      <Checkbox
                        checked={list.enabled}
                        aria-label={t("targets.toggleExcludedListTip")}
                        onChange={(_, data) =>
                          handleToggleEnabled(list.id, Boolean(data.checked))
                        }
                      />
                    </Tooltip>

                    {editingListId === list.id ? (
                      <div className={styles.renameRow}>
                        <Input
                          size="small"
                          value={draftName}
                          autoFocus
                          placeholder={t(
                            "targets.renameExcludedListPlaceholder",
                          )}
                          onChange={(_, data) => setDraftName(data.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              handleSaveRename(list.id);
                            } else if (event.key === "Escape") {
                              handleCancelRename();
                            }
                          }}
                        />
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={<Checkmark16Regular />}
                          onClick={() => handleSaveRename(list.id)}
                        />
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={<Dismiss16Regular />}
                          onClick={handleCancelRename}
                        />
                      </div>
                    ) : (
                      <>
                        <Subtitle2
                          className={
                            isDisabled ? styles.disabledText : undefined
                          }
                        >
                          {displayName}
                        </Subtitle2>
                        <Tooltip
                          content={t("targets.renameExcludedListTip")}
                          relationship="label"
                        >
                          <Button
                            size="small"
                            appearance="subtle"
                            icon={<Edit16Regular />}
                            onClick={() => handleStartRename(list)}
                          />
                        </Tooltip>
                        <Tooltip
                          content={t("targets.deleteExcludedList")}
                          relationship="label"
                        >
                          <Button
                            size="small"
                            appearance="subtle"
                            icon={<Delete16Regular />}
                            onClick={() => setPendingDeleteListId(list.id)}
                          />
                        </Tooltip>
                      </>
                    )}
                  </div>
                </div>

                <div
                  className={mergeClasses(
                    styles.tagList,
                    isDisabled && styles.disabledTagList,
                  )}
                >
                  {list.executables.map((executable) => (
                    <Tag
                      key={executable}
                      dismissible
                      draggable
                      appearance="outline"
                      size="small"
                      className={mergeClasses(
                        styles.draggableTag,
                        isDisabled && styles.disabledTag,
                      )}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", executable);
                        setDraggingExe({ listId: list.id, exe: executable });
                      }}
                      onDragEnd={() => {
                        setDraggingExe(null);
                        setHoverListId(null);
                      }}
                      dismissIcon={{
                        onClick: (event) => {
                          event.stopPropagation();
                          handleDeleteExe(list.id, executable);
                        },
                      }}
                    >
                      {executable}
                    </Tag>
                  ))}

                  <Tooltip
                    content={t("targets.addApp")}
                    relationship="label"
                  >
                    <Button
                      size="small"
                      appearance="outline"
                      icon={<Add16Regular />}
                      aria-label={t("targets.addApp")}
                      onClick={() => setAddProcessTargetId(list.id)}
                    />
                  </Tooltip>

                  {list.executables.length === 0 && (
                    <span className={styles.emptyText}>
                      {t("targets.noExcludedApps")}
                    </span>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <AddProcessDialog
        open={addProcessTargetId !== null}
        targetName={
          addProcessTarget ? formatScopeName(t, addProcessTarget) : ""
        }
        onCancel={() => setAddProcessTargetId(null)}
        onAdd={handleAddExe}
      />

      <Dialog
        open={pendingDeleteListId !== null}
        onOpenChange={(_, data) => !data.open && setPendingDeleteListId(null)}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              {t("targets.deleteExcludedListConfirmTitle")}
            </DialogTitle>
            <DialogContent>
              {t("targets.deleteExcludedListConfirmMessage", {
                name: pendingDeleteTarget
                  ? formatScopeName(t, pendingDeleteTarget)
                  : "",
              })}
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setPendingDeleteListId(null)}
              >
                {t("dialogs.cancel")}
              </Button>
              <Button appearance="primary" onClick={handleConfirmDeleteList}>
                {t("targets.deleteGroupConfirm")}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
};
