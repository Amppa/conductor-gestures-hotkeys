# TODO: 設定匯入合併模式 (Config Import Merge Mode)

本文件規劃未來在「匯入設定」中支援**增量合併 (Merge & Append)** 模式時的架構設計、邊界情況與衝突處理策略。

---

## 1. 背景與需求動機

目前匯入功能採用「完全覆蓋 (Full Overwrite)」策略：以匯入的檔案完全替換現有設定，並於匯入前提示警告。
未來規劃提供「合併模式 (Merge)」，讓使用者能從社群、同事或官方下載特定的「手勢包 (Gesture Pack)」，並將其融合至自己現有的設定中，而不破壞原有自訂的手勢。

---

## 2. 合併的核心挑戰與衝突情境 (Conflict Scenarios)

### 情況一：完全一致的手勢與動作 (Exact Match)
- **現象**：匯入的手勢軌跡（如 `R + [D, R]`）與對應動作（如 `^w` 關閉分頁）與現有設定完全相同。
- **處理策略**：自動跳過（Skip / No-op），不重複新增。

### 情況二：手勢相同，但動作不同 (Gesture Collision with Different Action)
- **現象**：
  - 現有設定：`R + [D, R]` -> `^w` (關閉分頁)
  - 匯入檔案：`R + [D, R]` -> `#m` (最小化所有視窗)
- **核心困難**：滑鼠觸發時同一目標下同一手勢只能觸發一個動作，系統無法自動判定哪一個是使用者真正想要的。
- **解決方案評估**：
  1. **覆蓋模式 (Incoming Wins)**：以匯入檔案的動作取代目前動作。適合使用者明確想套用新手勢包的場景。
  2. **保留現有模式 (Existing Wins / Skip Conflicts)**：保留目前手勢，僅匯入目前未定義的新手勢。適合保守擴充。
  3. **互動式差異裁決器 (Interactive Conflict Resolver / Diff Modal)**：
     - 彈出對話框，列出所有衝突清單。
     - 每一列提供 Radio / Checkbox 讓使用者逐項勾選使用「目前版本」或「匯入版本」。
     - 顯示雙方的動作名稱、類型與數值對比。

### 情況三：目標群組 (Target Groups) 的合併
- **現象**：匯入檔中包含同名的應用群組（如 `Group 01` 或 `Chrome`）。
- **處理策略**：
  - **執行檔清單 (Executables)**：取聯集 (Union & Deduplicate)。
  - **按鍵綁定 (Bindings)**：依據情況二的衝突規則進行手勢比對。

### 情況四：範本庫 (Templates) 的 ID 碰撞
- **現象**：`gestureTemplates` 或 `actionTemplates` 的 `id` 相同，但內容不同。
- **處理策略**：
  - 為匯入的項目重新產生 UUID 或加上字尾（如 `act-close-tab_imported`），避免關聯參照錯亂。

---

## 3. 建議實作階段 (Phased Implementation)

- **Phase 1 (當前版本)**：完整實作「完全覆蓋模式」，具備警示確認視窗與 Schema 格式校驗。
- **Phase 2**：加入全域合併策略切換開關（「覆蓋衝突」 vs 「略過衝突」）。
- **Phase 3**：實作可視化衝突解決視窗 (Visual Diff & Conflict Resolver UI)。

---

# TODO: 滑鼠放開事件遺漏自癒與 OSD 保底機制 (Lost Mouse-Up & OSD Watchdog)

本項目作為手勢引擎 OSD 顯示穩定度的第二道防線（縱深防禦），待日後視實際使用狀況或遇到跨權限視窗卡頓情境時實作。

## 1. 背景與觸發情境

- 當使用者在一般權限視窗按住滑鼠觸發鍵（如右鍵）拖曳並顯示 OSD 後，若在放開按鍵前前景視窗切換至**以系統管理員身分執行 (Elevated)** 的程式（如工作管理員、管理員終端機、UAC 提示）或系統發生瞬間高負載導致 `LowLevelHooksTimeout`，Windows UIPI 機制可能會使一般權限的 `AutoHotkey64.exe` 漏收 `*Button Up` 放開事件。
- 若漏收放開事件，手勢狀態機 (`gState`) 與 OSD 提示可能停留在顯示狀態，直到使用者回到一般視窗再次觸發手勢才會恢復。

## 2. 規劃實作方向

1. 在 `engine/GestureEngine.ahk` 新增實體按鍵非同步狀態查詢函式 `IsTriggerHeld(trig)`（透過 Win32 `GetAsyncKeyState`，並相容 Windows 系統左右鍵交換設定 `SM_SWAPBUTTON`）。
2. 在 `TrackGesture()` 中，當存在真實捕獲按鍵 (`gCapturedButtons.Count > 0`) 且偵測到實體按鍵已全數放開時，自動清理手勢狀態並呼叫 `ScheduleHideGestureOSD()` 收尾，避免卡鍵與 OSD 殘留。
3. 為 OSD 加入輕量保底檢查機制，確保系統處於 `STATE_IDLE` 時不會殘留未排程隱藏的 OSD 視窗。
