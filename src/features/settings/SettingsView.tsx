import React from "react";
import {
  makeStyles,
  tokens,
  Switch,
  Slider,
  Select,
  Link,
} from "@fluentui/react-components";
import { Open16Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { AppConfig, Language } from "../../domain/types";
import type { RuntimeErrorReason, RuntimeStatus } from "../../app/configService";
import { BackupSection } from "./BackupView";
import { PageHeader, usePageStyles } from "../../shared/pageStyles";

const useStyles = makeStyles({
  settingsList: {
    width: "100%",
    maxWidth: "680px",
  },
  row: {
    display: "grid",
    gridTemplateColumns: "minmax(180px, 220px) minmax(300px, 1fr)",
    columnGap: "24px",
    alignItems: "center",
    justifyContent: "start",
    minHeight: "40px",
    padding: "4px 0",
    borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
    ":last-child": {
      borderBottom: "none",
    },
  },
  sliderGroup: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    width: "240px",
    minWidth: 0,
  },
  slider: {
    flexGrow: 1,
    minWidth: 0,
    "& .fui-Slider__rail::before": {
      display: "none",
    },
  },
  select: {
    width: "200px",
    maxWidth: "100%",
  },
  switch: {
    justifySelf: "start",
  },
  itemLabel: {
    fontSize: tokens.fontSizeBase300,
    fontWeight: tokens.fontWeightRegular,
    color: tokens.colorNeutralForeground1,
  },
  valueLabel: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    fontVariantNumeric: "tabular-nums",
    width: "56px",
    textAlign: "right",
  },
  repoLink: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    width: "fit-content",
  },
});

const GITHUB_REPO_URL = "https://github.com/Amppa/conductor-gestures-hotkeys";

const runtimeLabels = {
  running: "settings.engineRunning",
  paused: "settings.enginePaused",
  stopped: "settings.engineStopped",
} as const;

const runtimeErrors: Record<RuntimeErrorReason, string> = {
  autohotkey_missing: "settings.engineAutoHotkeyMissing",
  engine_template_missing: "settings.engineTemplateMissing",
  inspection_failed: "settings.engineInspectionFailed",
  engine_exited: "settings.engineExited",
  apply_failed: "settings.engineApplyFailed",
};

interface SettingsViewProps {
  config: AppConfig;
  autostartEnabled: boolean;
  runtimeStatus: RuntimeStatus | null;
  onUpdateConfig: (newConfig: AppConfig) => void;
  onToggleAutostart: (enabled: boolean) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  config,
  autostartEnabled,
  runtimeStatus,
  onUpdateConfig,
  onToggleAutostart,
}) => {
  const page = usePageStyles();
  const styles = useStyles();
  const { t, i18n } = useTranslation();

  const handleLanguageChange = (lang: Language) => {
    i18n.changeLanguage(lang);
    onUpdateConfig({
      ...config,
      language: lang,
    });
  };

  const updateEngine = (patch: Partial<AppConfig["engine"]>) => {
    onUpdateConfig({
      ...config,
      engine: {
        ...config.engine,
        ...patch,
      },
    });
  };

  return (
    <div className={page.container}>
      <PageHeader title={t("nav.settings")} />
      <div className={styles.settingsList}>
        {runtimeStatus && (
          <div className={styles.row}>
            <span className={styles.itemLabel}>{t("settings.engineStatusTitle")}</span>
            <span role="status">
              {t(runtimeStatus.state === "error"
                ? runtimeErrors[runtimeStatus.reason]
                : runtimeLabels[runtimeStatus.state])}
            </span>
          </div>
        )}
        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.languageTitle")}</span>
          <Select
            className={styles.select}
            aria-label={t("settings.languageTitle")}
            value={config.language}
            onChange={(_, data) => handleLanguageChange(data.value as Language)}
          >
            <option value="zh-TW">繁體中文</option>
            <option value="en">English (US)</option>
          </Select>
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.autostartTitle")}</span>
          <Switch
            className={styles.switch}
            aria-label={t("settings.autostartTitle")}
            checked={autostartEnabled}
            onChange={(_, data) => onToggleAutostart(data.checked)}
          />
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.thresholdTitle")}</span>
          <div className={styles.sliderGroup}>
            <Slider
              className={styles.slider}
              aria-label={t("settings.thresholdTitle")}
              min={10}
              max={100}
              step={5}
              value={config.engine.thresholdPx}
              onChange={(_, data) => updateEngine({ thresholdPx: data.value })}
            />
            <span className={styles.valueLabel}>{config.engine.thresholdPx} px</span>
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.doubleTapTitle")}</span>
          <div className={styles.sliderGroup}>
            <Slider
              className={styles.slider}
              aria-label={t("settings.doubleTapTitle")}
              min={150}
              max={500}
              step={50}
              value={config.engine.doubleTapMs}
              onChange={(_, data) => updateEngine({ doubleTapMs: data.value })}
            />
            <span className={styles.valueLabel}>{config.engine.doubleTapMs} ms</span>
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.osdDurationTitle")}</span>
          <div className={styles.sliderGroup}>
            <Slider
              className={styles.slider}
              aria-label={t("settings.osdDurationTitle")}
              min={0}
              max={2000}
              step={500}
              value={config.engine.osdDurationMs}
              onChange={(_, data) => updateEngine({ osdDurationMs: data.value })}
            />
            <span className={styles.valueLabel}>
              {config.engine.osdDurationMs === 0
                ? t("settings.osdDurationOff")
                : t("settings.osdDurationValue", {
                    seconds: config.engine.osdDurationMs / 1000,
                  })}
            </span>
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.osdFontSizeTitle")}</span>
          <div className={styles.sliderGroup}>
            <Slider
              className={styles.slider}
              aria-label={t("settings.osdFontSizeTitle")}
              min={15}
              max={25}
              step={5}
              value={config.engine.osdFontSizePx}
              onChange={(_, data) => updateEngine({ osdFontSizePx: data.value })}
            />
            <span className={styles.valueLabel}>{config.engine.osdFontSizePx} px</span>
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>
            {t("settings.osdOpacityTitle")}
          </span>
          <div className={styles.sliderGroup}>
            <Slider
              className={styles.slider}
              aria-label={t("settings.osdOpacityTitle")}
              min={0}
              max={100}
              step={10}
              value={config.engine.osdOpacityPct}
              onChange={(_, data) => updateEngine({ osdOpacityPct: data.value })}
            />
            <span className={styles.valueLabel}>
              {config.engine.osdOpacityPct}%
            </span>
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.ignoreFullscreenTitle")}</span>
          <Switch
            className={styles.switch}
            aria-label={t("settings.ignoreFullscreenTitle")}
            checked={config.engine.ignoreFullscreen}
            onChange={(_, data) => updateEngine({ ignoreFullscreen: data.checked })}
          />
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.debugTitle")}</span>
          <Switch
            className={styles.switch}
            aria-label={t("settings.debugTitle")}
            checked={config.engine.debug}
            onChange={(_, data) => updateEngine({ debug: data.checked })}
          />
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.backupTitle")}</span>
          <BackupSection config={config} onUpdateConfig={onUpdateConfig} />
        </div>

        <div className={styles.row}>
          <span className={styles.itemLabel}>{t("settings.githubTitle")}</span>
          <Link
            className={styles.repoLink}
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer"
          >
            <span>{GITHUB_REPO_URL}</span>
            <Open16Regular />
          </Link>
        </div>
      </div>
    </div>
  );
};
