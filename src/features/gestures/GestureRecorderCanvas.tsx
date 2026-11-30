import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Caption1, makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { GestureTrigger } from "../../domain/types";
import { formatGestureLabel } from "./gestureSymbols";
import { domButtonToMouseKey } from "./mouseButtonRecorder";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    width: "100%",
  },
  canvasWrapper: {
    position: "relative",
    width: "100%",
    height: "200px",
    backgroundColor: tokens.colorNeutralBackground2,
    borderRadius: tokens.borderRadiusMedium,
    borderTop: `2px dashed ${tokens.colorNeutralStroke1}`,
    borderBottom: `2px dashed ${tokens.colorNeutralStroke1}`,
    borderLeft: `2px dashed ${tokens.colorNeutralStroke1}`,
    borderRight: `2px dashed ${tokens.colorNeutralStroke1}`,
    overflow: "hidden",
    cursor: "crosshair",
    touchAction: "none",
    userSelect: "none",
    transition: "border-color 0.15s ease, background-color 0.15s ease",
  },
  canvasArmed: {
    backgroundColor: tokens.colorBrandBackground2,
    borderTopColor: tokens.colorBrandStroke1,
    borderBottomColor: tokens.colorBrandStroke1,
    borderLeftColor: tokens.colorBrandStroke1,
    borderRightColor: tokens.colorBrandStroke1,
  },
  canvasDrawing: {
    borderTopStyle: "solid",
    borderBottomStyle: "solid",
    borderLeftStyle: "solid",
    borderRightStyle: "solid",
  },
  canvas: {
    width: "100%",
    height: "100%",
    display: "block",
    touchAction: "none",
  },
  overlay: {
    position: "absolute",
    inset: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    padding: "12px",
    pointerEvents: "none",
    textAlign: "center",
  },
  zoneTitle: {
    color: tokens.colorNeutralForeground3,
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
  warning: {
    color: tokens.colorPaletteRedForeground1,
  },
});

interface GestureRecorderCanvasProps {
  currentTrigger: GestureTrigger;
  currentSteps: string[];
  onRecordFinished: (trigger: GestureTrigger, steps: string[]) => void;
}

const VALID_GESTURE_TRIGGERS = new Set<string>(["R", "X1", "X2"]);
const THRESHOLD = 10;
const STEP_THRESHOLD = 16;

// Direction calculation identical to GestureEngine.ahk
function getDirection(dx: number, dy: number): string {
  const rad = Math.atan2(dy, dx);
  const deg = ((rad * 180) / Math.PI + 360) % 360;

  if (deg >= 337.5 || deg < 22.5) return "R";
  if (deg >= 22.5 && deg < 67.5) return "DR";
  if (deg >= 67.5 && deg < 112.5) return "D";
  if (deg >= 112.5 && deg < 157.5) return "DL";
  if (deg >= 157.5 && deg < 202.5) return "L";
  if (deg >= 202.5 && deg < 247.5) return "UL";
  if (deg >= 247.5 && deg < 292.5) return "U";
  return "UR";
}

export const GestureRecorderCanvas: React.FC<GestureRecorderCanvasProps> = ({
  currentTrigger,
  currentSteps,
  onRecordFinished,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const listenersRef = useRef<AbortController | null>(null);

  const [isArmed, setIsArmed] = useState(false);
  const [isRecordingUi, setIsRecordingUi] = useState(false);
  const [liveLabel, setLiveLabel] = useState("");
  const [invalidCapture, setInvalidCapture] = useState<{
    rawTrigger: string;
    hintKey: string;
  } | null>(null);

  // Synchronous tracking state to avoid React batching latency during pointer movement
  const trackingRef = useRef<{
    isRecording: boolean;
    trigger: GestureTrigger;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    trailPrevX: number;
    trailPrevY: number;
    steps: string[];
    isDrawing: boolean;
    wheelRecorded: boolean;
  }>({
    isRecording: false,
    trigger: currentTrigger,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    trailPrevX: 0,
    trailPrevY: 0,
    steps: [],
    isDrawing: false,
    wheelRecorded: false,
  });

  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, rect };
  }, []);

  const clearCanvas = useCallback(() => {
    const res = syncCanvasSize();
    if (res?.ctx) {
      res.ctx.clearRect(0, 0, res.rect.width, res.rect.height);
    }
  }, [syncCanvasSize]);

  useEffect(() => {
    syncCanvasSize();
  }, [syncCanvasSize]);

  const finishRecording = useCallback((e?: Event | React.SyntheticEvent) => {
    if (!trackingRef.current.isRecording) return;
    if (e) {
      try {
        e.preventDefault();
        e.stopPropagation();
      } catch {
        // Ignore non-cancelable native events
      }
    }
    trackingRef.current.isRecording = false;
    setIsRecordingUi(false);
    setLiveLabel("");

    listenersRef.current?.abort();
    listenersRef.current = null;

    const { trigger: finalTrigger, steps: finalSteps, wheelRecorded } = trackingRef.current;
    clearCanvas();
    if (wheelRecorded) return;

    if (finalSteps.length > 0) {
      setInvalidCapture(null);
      onRecordFinished(finalTrigger, [...finalSteps]);
    } else {
      setInvalidCapture({
        rawTrigger: finalTrigger,
        hintKey: "gestures.recorderNeedMovement",
      });
    }
  }, [clearCanvas, onRecordFinished]);

  const handleGlobalRelease = useCallback((e: MouseEvent | PointerEvent) => {
    finishRecording(e);
  }, [finishRecording]);

  const handleGlobalContextMenu = useCallback((e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    finishRecording(e);
  }, [finishRecording]);

  useEffect(() => {
    return () => {
      listenersRef.current?.abort();
      listenersRef.current = null;
    };
  }, []);

  const blockNative = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    blockNative(e);
    const key = domButtonToMouseKey(e.button);
    if (!key) return;

    if (!VALID_GESTURE_TRIGGERS.has(key)) {
      setInvalidCapture({
        rawTrigger: key,
        hintKey: "gestures.recorderUnsupportedButton",
      });
      return;
    }

    const res = syncCanvasSize();
    if (!res?.ctx) return;

    // Listen on window capture phase so right-click release or contextmenu is never swallowed
    listenersRef.current?.abort();
    const controller = new AbortController();
    listenersRef.current = controller;
    const options = { capture: true, signal: controller.signal };
    window.addEventListener("mouseup", handleGlobalRelease, options);
    window.addEventListener("contextmenu", handleGlobalContextMenu, options);
    window.addEventListener("pointercancel", handleGlobalRelease, options);

    const x = e.clientX - res.rect.left;
    const y = e.clientY - res.rect.top;

    trackingRef.current = {
      isRecording: true,
      trigger: key,
      startX: x,
      startY: y,
      lastX: x,
      lastY: y,
      trailPrevX: x,
      trailPrevY: y,
      steps: [],
      isDrawing: false,
      wheelRecorded: false,
    };

    setInvalidCapture(null);
    setIsRecordingUi(true);
    setLiveLabel(key);

    res.ctx.clearRect(0, 0, res.rect.width, res.rect.height);
    res.ctx.beginPath();
    res.ctx.arc(x, y, 4, 0, Math.PI * 2);
    res.ctx.fillStyle = "#0078d4";
    res.ctx.fill();
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!trackingRef.current.isRecording || trackingRef.current.wheelRecorded) return;
    e.preventDefault();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const curX = e.clientX - rect.left;
    const curY = e.clientY - rect.top;

    const ctx = canvas.getContext("2d");
    const trk = trackingRef.current;

    const dxTotal = curX - trk.startX;
    const dyTotal = curY - trk.startY;
    const totalDist = Math.sqrt(dxTotal * dxTotal + dyTotal * dyTotal);

    if (!trk.isDrawing) {
      if (totalDist >= THRESHOLD) {
        trk.isDrawing = true;
        const dir = getDirection(dxTotal, dyTotal);
        trk.steps.push(dir);
        if (ctx) {
          ctx.beginPath();
          ctx.moveTo(trk.startX, trk.startY);
          ctx.lineTo(curX, curY);
          ctx.strokeStyle = "#0078d4";
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.stroke();
        }
        trk.lastX = curX;
        trk.lastY = curY;
        trk.trailPrevX = curX;
        trk.trailPrevY = curY;
        setLiveLabel(formatGestureLabel(trk.trigger, trk.steps, t));
      }
      return;
    }

    if (ctx && (curX !== trk.trailPrevX || curY !== trk.trailPrevY)) {
      ctx.beginPath();
      ctx.moveTo(trk.trailPrevX, trk.trailPrevY);
      ctx.lineTo(curX, curY);
      ctx.strokeStyle = "#0078d4";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
      trk.trailPrevX = curX;
      trk.trailPrevY = curY;
    }

    const dxStep = curX - trk.lastX;
    const dyStep = curY - trk.lastY;
    const stepDist = Math.sqrt(dxStep * dxStep + dyStep * dyStep);

    if (stepDist >= STEP_THRESHOLD) {
      const dir = getDirection(dxStep, dyStep);
      if (trk.steps.length === 0 || trk.steps[trk.steps.length - 1] !== dir) {
        trk.steps.push(dir);
        setLiveLabel(formatGestureLabel(trk.trigger, trk.steps, t));
      }
      trk.lastX = curX;
      trk.lastY = curY;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    blockNative(e);
    const trk = trackingRef.current;
    if (!trk.isRecording || trk.isDrawing) return;
    const wheelStep = e.deltaY < 0 ? "WU" : e.deltaY > 0 ? "WD" : null;
    if (!wheelStep) return;

    trk.steps = [wheelStep];
    trk.wheelRecorded = true;
    clearCanvas();
    setInvalidCapture(null);
    setLiveLabel(formatGestureLabel(trk.trigger, trk.steps, t));
    onRecordFinished(trk.trigger, [wheelStep]);
  };

  const currentLabel =
    currentTrigger && currentSteps.length > 0
      ? formatGestureLabel(currentTrigger, currentSteps, t)
      : "";
  const isInvalid = !isRecordingUi && Boolean(invalidCapture);
  const isEmpty = !isRecordingUi && !invalidCapture && !currentLabel;
  const displayLabel = isRecordingUi
    ? liveLabel
    : invalidCapture
      ? invalidCapture.rawTrigger
      : currentLabel || t("gestures.buttonRecorderEmpty");

  return (
    <div className={styles.container}>
      <div
        className={mergeClasses(
          styles.canvasWrapper,
          isArmed && styles.canvasArmed,
          isRecordingUi && styles.canvasDrawing,
        )}
        onMouseEnter={() => setIsArmed(true)}
        onMouseLeave={() => setIsArmed(false)}
      >
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          onContextMenu={(e) => {
            blockNative(e);
            finishRecording(e);
          }}
          onAuxClick={blockNative}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={(e) => finishRecording(e)}
          onWheel={handleWheel}
        />
        <div className={styles.overlay}>
          <Caption1 className={styles.zoneTitle}>{t("gestures.gestureRecorderZone")}</Caption1>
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
    </div>
  );
};
