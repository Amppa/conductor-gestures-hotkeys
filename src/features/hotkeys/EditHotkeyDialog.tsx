import React, { useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  makeStyles,
  tokens,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { Gesture } from "../../domain/types";
import {
  formatHotkeyTrigger,
  keyboardEventToTrigger,
  resolveCapturedHotkey,
} from "./hotkeyTrigger";
import { useRecordingEnginePause } from "../../shared/useRecordingEnginePause";

const useStyles = makeStyles({
  surface: {
    maxWidth: "440px",
    width: "100%",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    paddingTop: "4px",
  },
  captureInput: {
    fontFamily: tokens.fontFamilyMonospace,
    fontWeight: tokens.fontWeightSemibold,
  },
});

interface EditHotkeyDialogProps {
  hotkey: Gesture;
  existingHotkeys: Gesture[];
  isCreating: boolean;
  onSave: (hotkey: Gesture) => void;
  onCancel: () => void;
}

export const EditHotkeyDialog: React.FC<EditHotkeyDialogProps> = ({
  hotkey,
  existingHotkeys,
  isCreating,
  onSave,
  onCancel,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  useRecordingEnginePause(true);
  const [trigger, setTrigger] = useState(hotkey.trigger);
  const lastTapAtRef = useRef(0);
  const captureInputRef = useRef<HTMLInputElement>(null);

  const duplicate = existingHotkeys.some(
    (item) =>
      item.id !== hotkey.id &&
      item.trigger.toLowerCase() === trigger.toLowerCase()
  );
  const canSave = trigger.length > 0 && !duplicate;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const captured = keyboardEventToTrigger(event);
    if (!captured) return;
    const now = Date.now();
    const nextTrigger = resolveCapturedHotkey(
      trigger,
      captured,
      now - lastTapAtRef.current,
    );
    lastTapAtRef.current = nextTrigger.endsWith("*2") ? 0 : now;
    setTrigger(nextTrigger);
  };

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      ...hotkey,
      trigger,
      steps: [],
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(_, data) => {
        if (
          !data.open &&
          !(data.type === "escapeKeyDown" && document.activeElement === captureInputRef.current)
        ) {
          onCancel();
        }
      }}
    >
      <DialogSurface className={styles.surface}>
        <DialogBody>
          <DialogTitle>
            {t(isCreating ? "common.add" : "common.edit")}
          </DialogTitle>
          <DialogContent className={styles.content}>
            <Field
              hint={duplicate ? t("hotkeys.duplicate") : t("hotkeys.captureHint")}
              validationState={duplicate ? "error" : "none"}
            >
              <Input
                ref={captureInputRef}
                aria-label={t("hotkeys.tableKey")}
                className={styles.captureInput}
                value={formatHotkeyTrigger(trigger)}
                readOnly
                onKeyDown={handleKeyDown}
                placeholder={t("hotkeys.capturePlaceholder")}
              />
            </Field>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onCancel}>
              {t("dialogs.cancel")}
            </Button>
            <Button appearance="primary" disabled={!canSave} onClick={handleSave}>
              {t("dialogs.save")}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};
