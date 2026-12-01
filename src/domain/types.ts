export type Language = "zh-TW" | "en";

// Target evaluation priority: 3. disabled > 2. group > 1. global
export type TargetKind = "disabled" | "group" | "global";

export type GestureTrigger =
  | "R"
  | "M"
  | "L"
  | "X1"
  | "X2"
  | "CornerTL"
  | "CornerTR"
  | "CornerBL"
  | "CornerBR"
  | "EdgeTop"
  | "EdgeBottom"
  | "EdgeLeft"
  | "EdgeRight"
  | "Insert"
  | "LAlt"
  | "LWin"
  | (string & {});

export type ActionType = "keys" | "mouse" | "wheel" | "run" | "ahk" | "noop" | "remap" | "menu";

export type PopupMenuItem =
  | { id: string; kind: "command"; label?: string; action: Action }
  | { id: string; kind: "submenu"; label: string; items: PopupMenuItem[] }
  | { id: string; kind: "separator" };

export interface PopupMenu {
  id: string;
  name: string;
  items: PopupMenuItem[];
}

export interface Gesture {
  id: string;
  name?: string;
  trigger: GestureTrigger;
  steps: string[];
}

export interface Action {
  id: string;
  name: string;
  type: ActionType;
  value: string;
}

export interface Binding {
  id: string;
  enabled: boolean;
  gesture: Gesture;
  action: Action;
}

export interface Target {
  id: string;
  name: string;
  enabled: boolean;
  kind: TargetKind;
  executables: string[];
  bindings: Binding[];
}

export interface EdgeScrollConfig {
  enabled: boolean;
  topEdge: boolean;
  action: "volume" | "switch-tab" | "custom";
}

export interface EngineConfig {
  enabled: boolean;
  debug: boolean;
  ignoreFullscreen: boolean;
  thresholdPx: number;
  doubleTapMs: number;
  osdDurationMs: number;
  osdFontSizePx: number;
  osdOpacityPct: number;
}

export interface KeyRemap {
  id: string;
  name: string;
  enabled: boolean;
  srcKey: string;
  dstKey: string;
}

export interface AppConfig {
  version: number;
  language: Language;
  engine: EngineConfig;
  edgeScroll: EdgeScrollConfig;
  gestureTemplates: Gesture[];
  actionTemplates: Action[];
  popupMenus?: PopupMenu[];
  keyRemaps?: KeyRemap[];
  targets: Target[];
}

export interface BackupHeader {
  app: string;
  schemaVersion: number;
  engineType: string;
  exportedAt: string;
}

export interface BackupData {
  header: BackupHeader;
  config: AppConfig;
}
