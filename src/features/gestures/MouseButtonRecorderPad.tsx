import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Caption1, makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { GestureTrigger } from "../../domain/types";
import { formatTriggerSymbol } from "./gestureSymbols";
import {
  domButtonToMouseKey,
  formatCanonicalMouseChord,
  resolveMouseButtonCapture,
} from "./mouseButtonRecorder";

const useStyles = makeStyles({
  wrapper: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    width: "100%",
  },
  pad: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    minHeight: "144px",
    padding: "16px",
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground2,
    borderTop: `2px dashed ${tokens.colorNeutralStroke1}`,
    borderBottom: `2px dashed ${tokens.colorNeutralStroke1}`,
    borderLeft: `2px dashed ${tokens.colorNeutralStroke1}`,
    borderRight: `2px dashed ${tokens.colorNeutralStroke1}`,
    userSelect: "none",
    cursor: "crosshair",
    transition: "border-color 0.15s ease, background-color 0.15s ease",
    textAlign: "center",
  },
  padArmed: {
    backgroundColor: tokens.colorBrandBackground2,
    borderTopColor: tokens.colorBrandStroke1,
    borderBottomColor: tokens.colorBrandStroke1,
    borderLeftColor: tokens.colorBrandStroke1,
    borderRightColor: tokens.colorBrandStroke1,
  },
  padHolding: {
    borderTopStyle: "solid",
    borderBottomStyle: "solid",
    borderLeftStyle: "solid",
    borderRightStyle: "solid",
  },
  badge: {
    fontSize: tokens.fontSizeBase500,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorBrandForeground1,
    minHeight: "28px",
  },
  badgeEmpty: {
    color: tokens.colorNeutralForeground4,
    fontWeight: tokens.fontWeightRegular,
    fontSize: tokens.fontSizeBase300,
  },
  badgeInvalid: {
    color: tokens.colorPaletteRedForeground1,
  },
  hint: {
    color: tokens.colorNeutralForeground3,
  },
  warning: {
    color: tokens.colorPaletteRedForeground1,
  },
});

interface MouseButtonRecorderPadProps {
  currentTrigger: GestureTrigger;
  onCapture: (trigger: GestureTrigger) => void;
}

export const MouseButtonRecorderPad: React.FC<MouseButtonRecorderPadProps> = ({
  currentTrigger,
  onCapture,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [isArmed, setIsArmed] = useState(false);
  const [liveChord, setLiveChord] = useState("");
  const [invalidCapture, setInvalidCapture] = useState<{
    rawTrigger: string;
    hintKey: string;
  } | null>(null);

  const heldRef = useRef<Set<string>>(new Set());
  const chordRef = useRef<Set<string>>(new Set());
  const lastTapRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });

  const resetActivePress = () => {
    heldRef.current.clear();
    chordRef.current.clear();
    setLiveChord("");
  };

  const blockNative = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    blockNative(event);
    const key = domButtonToMouseKey(event.button);
    if (!key) return;
    heldRef.current.add(key);
    chordRef.current.add(key);
    setInvalidCapture(null);
    setLiveChord(formatCanonicalMouseChord(chordRef.current));
  };

  const handleMouseUp = (event: React.MouseEvent<HTMLDivElement>) => {
    blockNative(event);
    const key = domButtonToMouseKey(event.button);
    if (key) heldRef.current.delete(key);
    if (heldRef.current.size > 0 || chordRef.current.size === 0) return;

    const now = Date.now();
    const result = resolveMouseButtonCapture(
      chordRef.current,
      lastTapRef.current.key,
      now - lastTapRef.current.at,
    );
    resetActivePress();

    if (result.trigger) {
      lastTapRef.current = result.trigger.endsWith("*2")
        ? { key: "", at: 0 }
        : { key: result.rawTrigger, at: now };
      setInvalidCapture(null);
      onCapture(result.trigger);
    } else if (result.hintKey) {
      lastTapRef.current = { key: result.rawTrigger, at: now };
      setInvalidCapture({
        rawTrigger: result.rawTrigger,
        hintKey: result.hintKey,
      });
    }
  };

  const isInvalid = !liveChord && Boolean(invalidCapture);
  const isEmpty = !liveChord && !invalidCapture && !currentTrigger;
  const displayLabel = liveChord
    ? t("gestures.buttonRecorderHolding", { combo: liveChord })
    : invalidCapture
      ? invalidCapture.rawTrigger
      : currentTrigger
        ? formatTriggerSymbol(currentTrigger)
        : t("gestures.buttonRecorderEmpty");

  return (
    <div className={styles.wrapper}>
      <div
        className={mergeClasses(
          styles.pad,
          isArmed && styles.padArmed,
          Boolean(liveChord) && styles.padHolding,
        )}
        onMouseEnter={() => setIsArmed(true)}
        onMouseLeave={() => {
          setIsArmed(false);
          resetActivePress();
        }}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onContextMenu={blockNative}
        onAuxClick={blockNative}
      >
        <Caption1 className={styles.hint}>{t("gestures.buttonRecorderZone")}</Caption1>
        <div
          className={mergeClasses(
            styles.badge,
            isEmpty && styles.badgeEmpty,
            isInvalid && styles.badgeInvalid,
          )}
        >
          {displayLabel}
        </div>
        {isInvalid && invalidCapture && (
          <Caption1 role="status" className={styles.warning}>
            {t(invalidCapture.hintKey)}
          </Caption1>
        )}
      </div>
    </div>
  );
};
