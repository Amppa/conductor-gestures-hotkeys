import { useEffect } from "react";
import { invokeTauri } from "./tauri";

let activeRecorders = 0;

function syncRecordingPause(active: boolean) {
  if (!("__TAURI_INTERNALS__" in window)) {
    return;
  }
  void invokeTauri<void>("set_recording_pause", { active }).catch(() => {
    // Ignore transient IPC failures in browser preview or during shutdown.
  });
}

/**
 * Temporarily pauses the AHK gesture/hotkey engine while an edit/record dialog
 * is open, without modifying the user's manual tray pause state.
 */
export function useRecordingEnginePause(active: boolean): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    activeRecorders += 1;
    if (activeRecorders === 1) {
      syncRecordingPause(true);
    }
    return () => {
      activeRecorders = Math.max(0, activeRecorders - 1);
      if (activeRecorders === 0) {
        syncRecordingPause(false);
      }
    };
  }, [active]);
}
