import { AppConfig } from "../domain/types";
import { invokeTauri } from "../shared/tauri";

export interface ApplyResult {
  success: boolean;
  msg: string;
}

export interface ConfigLoadError {
  kind: "path" | "read" | "parse";
  path: string | null;
  detail: string;
}

type ConfigLoadResult =
  | { state: "preview" }
  | { state: "loaded"; config: AppConfig }
  | { state: "failed"; error: ConfigLoadError };

export async function loadConfig(): Promise<ConfigLoadResult> {
  if (!("__TAURI_INTERNALS__" in window)) {
    return { state: "preview" };
  }
  try {
    return { state: "loaded", config: await invokeTauri<AppConfig>("load_config") };
  } catch (error) {
    if (error && typeof error === "object" && "kind" in error && "detail" in error &&
        "path" in error && (error.kind === "path" || error.kind === "read" || error.kind === "parse") &&
        typeof error.detail === "string" && (error.path === null || typeof error.path === "string")) {
      return { state: "failed", error: { kind: error.kind, path: error.path, detail: error.detail } };
    }
    return { state: "failed", error: { kind: "read", path: null, detail: String(error) } };
  }
}

export async function recoverConfig(config: AppConfig): Promise<ApplyResult> {
  return invokeTauri<ApplyResult>("recover_config", { config });
}

/**
 * Validates a backup file on the host before it replaces the working config.
 * Rejects malformed JSON, schema mismatches, and newer format versions.
 */
export async function validateImportedConfig(content: string): Promise<AppConfig> {
  return invokeTauri<AppConfig>("validate_imported_config", { content });
}

export async function applyConfig(config: AppConfig): Promise<ApplyResult> {
  return invokeTauri<ApplyResult>("apply_config", { config });
}

export type RuntimeErrorReason =
  | "autohotkey_missing"
  | "engine_template_missing"
  | "inspection_failed"
  | "engine_exited"
  | "apply_failed";

export type RuntimeStatus =
  | { state: "running" | "paused" | "stopped" }
  | { state: "error"; reason: RuntimeErrorReason };

export async function readRuntimeStatus(): Promise<RuntimeStatus | null> {
  if (!("__TAURI_INTERNALS__" in window)) return null;
  try {
    return await invokeTauri<RuntimeStatus>("get_runtime_status");
  } catch {
    return { state: "error", reason: "inspection_failed" };
  }
}

export async function readAutostartEnabled(): Promise<boolean | null> {
  try {
    return await invokeTauri<boolean>("autostart_enabled");
  } catch {
    return null;
  }
}

export async function writeAutostartEnabled(enabled: boolean): Promise<boolean> {
  if (!("__TAURI_INTERNALS__" in window)) {
    return true;
  }
  try {
    await invokeTauri("set_autostart", { enabled });
    return true;
  } catch (error) {
    console.error("Failed to update autostart:", error);
    return false;
  }
}
