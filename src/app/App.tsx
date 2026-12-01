import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Spinner, makeStyles, tokens } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { Sidebar, NavTabId } from "./Sidebar";
import { ApplyBar } from "./ApplyBar";
import { ScopesView } from "../features/scopes/ScopesView";
import { ExcludedView } from "../features/scopes/ExcludedView";
import { GesturesView } from "../features/gestures/GesturesView";
import { HotkeysView } from "../features/hotkeys/HotkeysView";
import { CommandsView } from "../features/commands/CommandsView";
import { PopupMenusView } from "../features/popupMenus/PopupMenusView";
import { SettingsView } from "../features/settings/SettingsView";
import { BackupSection } from "../features/settings/BackupView";
import { DEFAULT_CONFIG } from "../domain/defaults";
import { AppConfig, Target, Gesture, Action, PopupMenu } from "../domain/types";
import { isKeyboardTemplate, isScreenTemplate, getTriggerCategory } from "../domain/triggerTypes";
import { migrateConfig } from "../domain/configNormalization";
import {
  applyConfig,
  type ConfigLoadError,
  type RuntimeStatus,
  loadConfig,
  recoverConfig,
  readAutostartEnabled,
  readRuntimeStatus,
  writeAutostartEnabled,
} from "./configService";

const useStyles = makeStyles({
  root: {
    display: "flex",
    height: "100vh",
    width: "100vw",
    overflow: "hidden",
    backgroundColor: tokens.colorNeutralBackground2,
  },
  mainArea: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    height: "100%",
    backgroundColor: tokens.colorNeutralBackground1,
    overflow: "hidden",
  },
  recovery: {
    padding: "24px",
    overflowWrap: "anywhere",
  },
  recoveryActions: {
    display: "flex",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: "8px",
  },
  content: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    backgroundColor: tokens.colorNeutralBackground1,
    overflowX: "hidden",
    overflowY: "auto",
  },
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const App: React.FC = () => {
  const styles = useStyles();
  const { t, i18n } = useTranslation();
  const [selectedTab, setSelectedTab] = useState<NavTabId>("targets");
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [savedConfig, setSavedConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [startup, setStartup] = useState<
    { state: "loading" | "ready" } | { state: "failed"; error: ConfigLoadError }
  >({ state: "loading" });

  const isDirty = useMemo(
    () => JSON.stringify(config) !== JSON.stringify(savedConfig),
    [config, savedConfig],
  );

  const configRef = useRef(config);
  const applySeqRef = useRef(0);
  const statusSeqRef = useRef(0);
  const initStartedRef = useRef(false);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const refreshRuntimeStatus = useCallback(async () => {
    const request = ++statusSeqRef.current;
    const status = await readRuntimeStatus();
    if (request === statusSeqRef.current) setRuntimeStatus(status);
  }, []);

  useEffect(() => {
    if (startup.state !== "ready") return;
    void refreshRuntimeStatus();
    const onFocus = () => void refreshRuntimeStatus();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshRuntimeStatus, startup.state]);

  const runApply = useCallback(async (target: AppConfig) => {
    const applyId = ++applySeqRef.current;
    setIsApplying(true);
    setApplyError(null);
    try {
      const result = await applyConfig(target);
      if (applyId !== applySeqRef.current) {
        return;
      }
      if (!result.success) {
        setApplyError(
          result.msg || t("app.applyFailed", { err: "Engine failed to apply" }),
        );
      } else {
        setSavedConfig(target);
      }
    } catch (error) {
      if (applyId !== applySeqRef.current) {
        return;
      }
      setApplyError(t("app.applyFailed", { err: errorMessage(error) }));
    } finally {
      if (applyId === applySeqRef.current) {
        setIsApplying(false);
        void refreshRuntimeStatus();
      }
    }
  }, [refreshRuntimeStatus, t]);

  const loadAutostart = useCallback(async () => {
    const autostart = await readAutostartEnabled();
    if (autostart !== null) {
      setAutostartEnabled(autostart);
    }
  }, []);

  const initialize = useCallback(async () => {
    setStartup({ state: "loading" });
    const result = await loadConfig();
    if (result.state === "failed") {
      setStartup(result);
      return;
    }
    if (result.state === "loaded") {
      const activeConfig = migrateConfig(result.config);
      setConfig(activeConfig);
      setSavedConfig(activeConfig);
      if (activeConfig.language) {
        void i18n.changeLanguage(activeConfig.language);
      }
      await runApply(activeConfig);
      void loadAutostart();
    }
    setStartup({ state: "ready" });
  }, [i18n, loadAutostart, runApply]);

  useEffect(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    void initialize();
  }, [initialize]);

  const handleRecoverConfig = async (backup: AppConfig) => {
    setIsApplying(true);
    try {
      const result = await recoverConfig(backup);
      if (!result.success) throw result.msg;
      setConfig(backup);
      setSavedConfig(backup);
      setApplyError(null);
      if (backup.language) {
        void i18n.changeLanguage(backup.language);
      }
      setStartup({ state: "ready" });
      void loadAutostart();
    } finally {
      setIsApplying(false);
    }
  };

  const handleToggleAutostart = async (enabled: boolean) => {
    setAutostartEnabled(enabled);
    const ok = await writeAutostartEnabled(enabled);
    if (!ok) {
      setAutostartEnabled(!enabled);
    }
  };

  const handleReload = () => {
    void runApply(configRef.current);
  };

  const handleDiscardChanges = () => {
    setConfig(savedConfig);
    setApplyError(null);
    if (savedConfig.language) {
      i18n.changeLanguage(savedConfig.language);
    }
  };

  const handleUpdateTargets = (targets: Target[]) => {
    setConfig((previous) => ({ ...previous, targets }));
  };

  const handleUpdateGestures = (gestures: Gesture[]) => {
    setConfig((previous) => ({
      ...previous,
      gestureTemplates: [
        ...gestures,
        ...previous.gestureTemplates.filter(
          (template) => getTriggerCategory(template) !== "gestures",
        ),
      ],
    }));
  };

  const handleUpdateScreenTemplates = (templates: Gesture[]) => {
    setConfig((previous) => ({
      ...previous,
      gestureTemplates: [
        ...previous.gestureTemplates.filter(
          (template) => !isScreenTemplate(template),
        ),
        ...templates,
      ],
    }));
  };

  const handleUpdateMouseButtons = (templates: Gesture[]) => {
    setConfig((previous) => ({ ...previous, gestureTemplates: [
      ...previous.gestureTemplates.filter((template) => getTriggerCategory(template) !== "mouseButtons"),
      ...templates,
    ] }));
  };

  const handleUpdateHotkeys = (hotkeys: Gesture[]) => {
    setConfig((previous) => ({
      ...previous,
      gestureTemplates: [
        ...previous.gestureTemplates.filter(
          (template) => !isKeyboardTemplate(template),
        ),
        ...hotkeys,
      ],
    }));
  };

  const handleAddGestureTemplate = (template: Gesture) => {
    setConfig((previous) => {
      const duplicate = previous.gestureTemplates.some(
        (existing) =>
          existing.trigger === template.trigger &&
          existing.steps.join(",") === template.steps.join(","),
      );
      return duplicate
        ? previous
        : { ...previous, gestureTemplates: [...previous.gestureTemplates, template] };
    });
  };

  const handleUpdateActions = (actions: Action[]) => {
    setConfig((previous) => ({ ...previous, actionTemplates: actions }));
  };

  const handleUpdatePopupMenus = (popupMenus: PopupMenu[]) => {
    setConfig((previous) => ({ ...previous, popupMenus }));
  };

  if (startup.state === "loading") {
    return <Spinner className={styles.recovery} label={t("app.loadingSettings")} />;
  }

  if (startup.state === "failed") {
    const { kind, path, detail } = startup.error;
    const message = kind === "parse" ? t("app.invalidSettings") : t("app.unreadableSettings");
    return (
      <main className={styles.recovery}>
        <div role="alert">
          <h1>{t("app.settingsLoadFailed")}</h1>
          <p>{message}</p>
          {path && <p><code>{path}</code></p>}
          {detail && <p>{detail}</p>}
        </div>
        <div className={styles.recoveryActions}>
          <Button appearance="primary" disabled={isApplying} onClick={() => void initialize()}>
            {t("app.reloadSettings")}
          </Button>
          <BackupSection onRecoverConfig={handleRecoverConfig} recovering={isApplying} />
          {isApplying && <Spinner label={t("applyBar.applying")} />}
        </div>
      </main>
    );
  }

  return (
    <div className={styles.root}>
      <Sidebar selectedTab={selectedTab} onTabSelect={setSelectedTab} />
      <div className={styles.mainArea}>
        <main className={styles.content}>
          {selectedTab === "targets" && (
            <ScopesView
              targets={config.targets}
              gestureTemplates={config.gestureTemplates}
              actionTemplates={config.actionTemplates}
              popupMenus={config.popupMenus ?? []}
              onUpdateTargets={handleUpdateTargets}
              onAddGestureTemplate={handleAddGestureTemplate}
            />
          )}
          {selectedTab === "excluded" && (
            <ExcludedView
              targets={config.targets}
              onUpdateTargets={handleUpdateTargets}
            />
          )}
          {selectedTab === "gestures" && (
            <GesturesView
              gestures={config.gestureTemplates.filter(
                (template) => getTriggerCategory(template) === "gestures",
              )}
              onUpdateGestures={handleUpdateGestures}
            />
          )}
          {selectedTab === "mouseButtons" && (
            <GesturesView
              buttonMode
              gestures={config.gestureTemplates.filter((template) => getTriggerCategory(template) === "mouseButtons")}
              onUpdateGestures={handleUpdateMouseButtons}
            />
          )}
          {selectedTab === "screen" && (
            <GesturesView
              screenMode
              gestures={config.gestureTemplates.filter(isScreenTemplate)}
              onUpdateGestures={handleUpdateScreenTemplates}
            />
          )}
          {selectedTab === "hotkeys" && (
            <HotkeysView
              hotkeys={config.gestureTemplates.filter(isKeyboardTemplate)}
              onUpdateHotkeys={handleUpdateHotkeys}
            />
          )}
          {(selectedTab === "keyboardCommands" || selectedTab === "systemCommands" || selectedTab === "scriptCommands") && (
            <CommandsView
              key={selectedTab}
              category={selectedTab}
              actions={config.actionTemplates}
              onUpdateActions={handleUpdateActions}
            />
          )}
          {selectedTab === "popup-menu" && (
            <PopupMenusView
              popupMenus={config.popupMenus ?? []}
              actionTemplates={config.actionTemplates}
              onUpdatePopupMenus={handleUpdatePopupMenus}
            />
          )}
          {selectedTab === "settings" && (
            <SettingsView
              config={config}
              autostartEnabled={autostartEnabled}
              runtimeStatus={runtimeStatus}
              onUpdateConfig={setConfig}
              onToggleAutostart={handleToggleAutostart}
            />
          )}
        </main>
        <ApplyBar
          isDirty={isDirty}
          isApplying={isApplying}
          errorMsg={applyError}
          onDiscard={handleDiscardChanges}
          onApply={handleReload}
        />
      </div>
    </div>
  );
};
