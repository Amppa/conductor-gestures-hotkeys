import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  Dialog,
  DialogSurface,
  DialogTitle,
  DialogBody,
  DialogActions,
  DialogContent,
  Button,
  Input,
  TabList,
  Tab,
  Subtitle2,
  makeStyles,
  tokens,
} from "@fluentui/react-components";
import { Gesture, GestureTrigger } from "../../domain/types";
import {
  formatGestureLabel,
} from "./gestureSymbols";
import { parseGestureInput } from "../../domain/triggers/gestureInput";
import { mouseTriggerKind } from "../../domain/triggerTypes";
import { MousePreview } from "./MousePreview";
import { MouseButtonRecorderPad } from "./MouseButtonRecorderPad";
import { ScreenZoneEditor } from "./ScreenZoneEditor";
import { GestureRecorderCanvas } from "./GestureRecorderCanvas";
import { useRecordingEnginePause } from "../../shared/useRecordingEnginePause";

const useStyles = makeStyles({
  surface: {
    maxWidth: "600px",
    width: "100%",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    paddingTop: "4px",
  },
  formRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  rowLabel: {
    minWidth: "46px",
    whiteSpace: "nowrap",
    fontWeight: 600,
  },
  rowInput: {
    flex: 1,
    fontSize: tokens.fontSizeBase400,
    fontWeight: 600,
  },
  tabList: {
    marginTop: "2px",
    marginBottom: "4px",
  },
  standardContentRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "28px",
    padding: "8px 0",
  },
  mouseCol: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  gridCol: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  arrowGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 40px)",
    gap: "6px",
  },
  arrowBtn: {
    height: "40px",
    width: "40px",
    minWidth: "40px",
    paddingLeft: "0",
    paddingRight: "0",
    fontSize: tokens.fontSizeBase400,
    fontWeight: 700,
  },
  recordContent: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
});

export type GestureDialogTab = "standard" | "record";

interface EditGestureDialogProps {
  isCreating?: boolean;
  buttonMode?: boolean;
  screenMode?: boolean;
  open: boolean;
  gesture: Gesture;
  onSave: (updated: Gesture) => void;
  onCancel: () => void;
}

const DIRECTION_BUTTONS = [
  { key: "UL", label: "🡤" },
  { key: "U", label: "🡡" },
  { key: "UR", label: "🡥" },
  { key: "L", label: "🡠" },
  { key: "", label: "•" },
  { key: "R", label: "🡢" },
  { key: "DL", label: "🡧" },
  { key: "D", label: "🡣" },
  { key: "DR", label: "🡦" },
];

function buildCommandString(
  trigger: GestureTrigger,
  steps: string[],
  t: TFunction,
): string {
  return formatGestureLabel(trigger, steps, t);
}

export const EditGestureDialog: React.FC<EditGestureDialogProps> = ({
  isCreating = false,
  buttonMode = false,
  screenMode = false,
  open,
  gesture,
  onSave,
  onCancel,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  useRecordingEnginePause(open);

  const [activeTab, setActiveTab] = useState<GestureDialogTab>("record");
  const [error, setError] = useState<string | null>(null);

  const [trigger, setTrigger] = useState<GestureTrigger>(gesture.trigger);
  const [steps, setSteps] = useState<string[]>([...gesture.steps]);
  const [commandText, setCommandText] = useState<string>(
    buildCommandString(gesture.trigger, gesture.steps, t)
  );

  // Directly edit command string
  const handleCommandTextChange = (raw: string) => {
    setCommandText(raw);
    const parsed = parseGestureInput(raw, trigger);
    if (parsed.trigger) {
      setTrigger(parsed.trigger);
    }
    setSteps(parsed.steps);
  };

  // Click mouse SVG button (directional gestures) or capture from recorder pad (button mode)
  const handleSelectTrigger = (newTrigger: GestureTrigger) => {
    setError(null);
    setTrigger(newTrigger);
    setCommandText(buildCommandString(newTrigger, steps, t));
  };

  // Click 3x3 arrow grid button to append stroke
  const handleAddArrow = (dirKey: string) => {
    if (!dirKey) return;
    const baseTrigger = trigger || "R";
    const nextSteps = [...steps, dirKey];
    setError(null);
    setTrigger(baseTrigger);
    setSteps(nextSteps);
    setCommandText(buildCommandString(baseTrigger, nextSteps, t));
  };

  // Recording mode finished
  const handleRecordFinished = (recTrigger: GestureTrigger, recSteps: string[]) => {
    setError(null);
    setTrigger(recTrigger);
    setSteps(recSteps);
    setCommandText(buildCommandString(recTrigger, recSteps, t));
  };

  const handleSave = () => {
    const parsed = parseGestureInput(commandText, trigger);
    const kind = mouseTriggerKind(parsed);
    const validation = parsed.error ?? (!screenMode && (buttonMode ? kind !== "buttons" : kind !== "direction" && kind !== "wheel") ? "wrongMousePage" : null);
    setError(validation);
    if (validation) return;
    onSave({
      ...gesture,
      trigger: parsed.trigger || trigger,
      steps: parsed.steps,
    });
  };

  const parsedCommand = parseGestureInput(commandText, trigger);
  const parsedKind = mouseTriggerKind(parsedCommand);
  const canSaveButtonMode = !parsedCommand.error && parsedKind === "buttons";
  const canSaveScreenMode = Boolean(commandText.trim()) && !parsedCommand.error;
  const canSaveGestureMode =
    Boolean(commandText.trim()) &&
    !parsedCommand.error &&
    (parsedKind === "direction" || parsedKind === "wheel");

  const commandSection = (
    <>
      <div className={styles.formRow}>
        <Subtitle2 className={styles.rowLabel}>{t("dialogs.command")}：</Subtitle2>
        <Input
          className={styles.rowInput}
          value={commandText}
          onChange={(_, data) => handleCommandTextChange(data.value)}
          placeholder={t(
            screenMode
              ? "screenEditor.unselected"
              : buttonMode || activeTab === "record"
                ? "gestures.buttonRecorderEmpty"
                : "dialogs.gestureStrokePlaceholder",
          )}
        />
      </div>
      {!buttonMode && activeTab !== "record" && error && <div role="alert">{t(`gestures.${error}`)}</div>}
    </>
  );

  return (
    <Dialog open={open} onOpenChange={(_, data) => !data.open && onCancel()}>
      <DialogSurface className={styles.surface}>
        <DialogBody>
          <DialogTitle>{t(isCreating ? "common.add" : "common.edit")}</DialogTitle>

          <DialogContent className={styles.content}>
            {screenMode && (
              <ScreenZoneEditor trigger={trigger} steps={steps} onChange={(next, nextSteps) => {
                setTrigger(next); setSteps(nextSteps); setCommandText(buildCommandString(next, nextSteps, t));
              }} />
            )}
            {!screenMode && !buttonMode && <TabList
              selectedValue={activeTab}
              onTabSelect={(_, data) => setActiveTab(data.value as GestureDialogTab)}
              className={styles.tabList}
            >
              <Tab value="record">
                {t("dialogs.tabRecord")}
              </Tab>
              <Tab value="standard">
                {t("dialogs.tabStandard")}
              </Tab>
            </TabList>}

            {/* Button Mode: 1. Description -> 2. Detection Pad -> 3. Editable Command */}
            {!screenMode && buttonMode && (
              <>
                <div style={{ whiteSpace: "pre-line" }}>{t("gestures.buttonDescription")}</div>
                <MouseButtonRecorderPad
                  currentTrigger={trigger}
                  onCapture={handleSelectTrigger}
                />
              </>
            )}

            {/* Standard Mode: Mouse SVG on the left, 3x3 Arrow Grid on the right */}
            {!screenMode && !buttonMode && activeTab === "standard" && (
              <>
              <div style={{ whiteSpace: "pre-line" }}>{t("gestures.inputDescription")}</div>
              <div className={styles.standardContentRow}>
                <div className={styles.mouseCol}>
                  <MousePreview
                    allowLeft={false}
                    allowMiddle={false}
                    hideLeftMiddleLabels
                    selectedTrigger={trigger}
                    onSelectTrigger={handleSelectTrigger}
                  />
                </div>
                <div aria-hidden="true" style={{ alignSelf: "stretch", width: 1, backgroundColor: tokens.colorNeutralStroke2 }} />
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <Button onClick={() => handleAddArrow("WU")}>{t("triggers.wheelUp")}</Button>
                  <svg width="64" height="88" viewBox="0 0 64 88" aria-hidden="true">
                    <rect x="12" y="2" width="40" height="84" rx="20" fill={tokens.colorNeutralBackground4} stroke={tokens.colorNeutralStroke1} strokeWidth="1.2" />
                    {[22, 33, 44, 55, 66].map((y) => <path key={y} d={`M20 ${y} H44`} stroke={tokens.colorNeutralStroke2} strokeWidth="1.2" />)}
                  </svg>
                  <Button onClick={() => handleAddArrow("WD")}>{t("triggers.wheelDown")}</Button>
                </div>
                <div className={styles.gridCol}>
                  <div className={styles.arrowGrid}>
                    {DIRECTION_BUTTONS.map((btn, idx) => (
                      <Button
                        key={idx}
                        appearance={btn.key ? "secondary" : "subtle"}
                        disabled={!btn.key}
                        className={styles.arrowBtn}
                        onClick={() => handleAddArrow(btn.key)}
                      >
                        {btn.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
              </>
            )}

            {/* Record Mode: Interactive Canvas */}
            {!screenMode && !buttonMode && activeTab === "record" && (
              <div className={styles.recordContent}>
                <div style={{ whiteSpace: "pre-line" }}>{t("gestures.inputDescription")}</div>
                <GestureRecorderCanvas
                  currentTrigger={trigger}
                  currentSteps={steps}
                  onRecordFinished={handleRecordFinished}
                />
              </div>
            )}

            {commandSection}
          </DialogContent>

          <DialogActions>
            <Button appearance="secondary" onClick={onCancel}>
              {t("dialogs.cancel")}
            </Button>
            <Button
              appearance="primary"
              onClick={handleSave}
              disabled={
                (buttonMode && !canSaveButtonMode) ||
                (screenMode && !canSaveScreenMode) ||
                (!buttonMode && !screenMode && !canSaveGestureMode)
              }
            >
              {t("dialogs.save")}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};
