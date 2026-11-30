# DEVELOPMENT.md - RD Workflow & Guidelines

> Note: Sections 1-3 are project-agnostic engineering standards reusable across any project.

## 1. Core Principles
- **Agile**: 1 atomic change at a time. State pros, impact, and side effects.
- **Ambiguity**: Do not guess. Present 2-3 options with pros/cons (`Decision 1/2/3`).
- **Code Style**: Google/Java style, CamelCase (TS) / snake_case (Rust/AHK). Concise naming (`cnt`, `msg`, `del`, `getState()`). English comments on complex logic only.

## 2. Git & Commit Protocol
- **Branches**: `feat/*`, `fix/*`, `refactor/*`, `docs/*`, `test/*`. Never commit directly to `main`.
- **Commits**: Conventional Commits in English (1-3 lines):
  `<type>(<scope>): <concise subject>`
- **Workflow**: Create branch -> Test & Verify -> Commit -> Merge to main.

## 3. Communication Standards
- Traditional Chinese (繁體中文), strictly NO EMOJIS, enthusiastic & technical tone.
- Command execution: User executes shell commands; AI performs read-only checks only.

## 4. CLI Toolchain & Quality Gates (Project-Specific)
```bash
# Quality Gates (Must 100% pass before merge)
npm run verify                                     # Run all gates below
npm run lint                                       # React Hooks rules and dependency checks
npm run test:engine                                # Gate 1: AHK engine suite (engine/tests, runs in temp dir)
npm run test:i18n                                  # Gate 2: Translation key validation
npm run build                                      # Gate 3: Frontend TS build
npm run test:rust                                  # Gate 4: Rust unit and doc tests
npm run check:rust                                 # Gate 5: Rust compilation check

# Local Dev
npm run dev                                        # UI-only fast dev (Vite HMR)
npm run tauri:dev                                  # Full desktop dev
```
## 建置 Windows x64 免安裝版

在具備 Windows x64 開發工具鏈的環境，先執行 npm ci 安裝相依套件。正式 ZIP 從乾淨的暫存目錄組裝，不讀取自用資料夾。

```powershell
npm run package:portable
```

預設會編譯 Tauri release 執行檔，再將 ZIP 寫入 release/artifacts。檔名為 Conductor-v<版本>-windows-x64-portable.zip，版本取自 package.json。需要重打同版本時，舊 ZIP 會在新 ZIP 完成後才替換。若已用相同版本完成編譯，可略過重編。

```powershell
npm run package:portable -- -SkipBuild
```

ZIP 最外層固定為 Conductor。解壓後在沒有專案原始碼與獨立 AutoHotkey 安裝的 Windows 環境啟動，確認使用 resources 內的引擎。再確認套用設定與覆蓋升級能保留 data。

## 開發者自用更新

以下指令會更新固定位置 release/Conductor-portable 的自用副本，保留原有 data。新版程式和隨附引擎成功啟動後，腳本會清除本次的暫存資料夾。啟動失敗時會還原上一份副本。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/rebuild-portable.ps1
```

- -EngineOnly 只更新 AHK 引擎並重啟，適合修改 engine/GestureEngine.ahk 時使用。
- -ConfigPath 可指定要在這次更新後使用的 config.json。
- -EnableStartup 為固定自用路徑建立目前使用者的 Windows 登入啟動捷徑。

## 發版

在乾淨的專用分支上執行版本升級、驗證、打包及建立本機版本 commit 和 tag。

```powershell
npm run release -- -Version 0.1.7
```

發版只會將 ZIP 寫入 release/artifacts。分享或上傳前，先完成解壓與啟動驗收。
