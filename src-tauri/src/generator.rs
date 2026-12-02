use std::collections::HashSet;

use crate::config::{
    normalize_double_tap_ms, normalize_osd_duration_ms, normalize_osd_font_size_px,
    normalize_osd_opacity_pct, Action, AppConfig, Binding, PopupMenuItem, Target,
};

const ACTION_RUNTIME_HELPERS: &str = r#"
; ------------------------------------------------------------------------------
; Built-in Action Runtime Helpers
; ------------------------------------------------------------------------------
GeneratedSendKeys(keys) {
    previousLevel := SendLevel(0)
    try Send(keys)
    finally SendLevel(previousLevel)
}

GeneratedPasteText(text) {
    hasNonText := !DllCall("User32\IsClipboardFormatAvailable", "UInt", 13) && DllCall("User32\CountClipboardFormats") > 0
    previousLevel := SendLevel(0)
    try {
        if (hasNonText) {
            SendText(text)
            return
        }
        savedClip := ClipboardAll()
        A_Clipboard := ""
        A_Clipboard := text
        if ClipWait(0.3) {
            Send("^v")
            SetTimer(() => (A_Clipboard := savedClip), -150)
        } else {
            A_Clipboard := savedClip
            SendText(text)
        }
    } finally {
        SendLevel(previousLevel)
    }
}

GeneratedCopySelectedText() {
    savedClip := ClipboardAll()
    A_Clipboard := ""
    previousLevel := SendLevel(0)
    try {
        Send("^c")
    } finally {
        SendLevel(previousLevel)
    }
    if !ClipWait(0.4) {
        A_Clipboard := savedClip
        return ""
    }
    return Trim(A_Clipboard, " `t`r`n")
}

GeneratedUrlEncode(str) {
    size := StrPut(str, "UTF-8") - 1
    if (size <= 0)
        return ""
    buf := Buffer(size + 1, 0)
    StrPut(str, buf, "UTF-8")
    out := ""
    Loop size {
        b := NumGet(buf, A_Index - 1, "UChar")
        if ((b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A) || b = 0x2D || b = 0x2E || b = 0x5F || b = 0x7E) {
            out .= Chr(b)
        } else {
            out .= Format("%{:02X}", b)
        }
    }
    return out
}

GeneratedOpenSelectedWithUrl(urlTemplate) {
    text := GeneratedCopySelectedText()
    if (text = "")
        return
    encoded := GeneratedUrlEncode(text)
    Run(StrReplace(urlTemplate, "{q}", encoded))
}

GeneratedOpenSelectedAndPaste(url, delayMs := 2500) {
    text := GeneratedCopySelectedText()
    if (text = "")
        return
    Run(url)
    SetTimer(() => GeneratedSendKeys("^v"), -delayMs)
}

GeneratedOpenSelectedUrl() {
    text := GeneratedCopySelectedText()
    if (text = "")
        return
    if RegExMatch(text, "i)^https?://") {
        Run(text)
    } else if RegExMatch(text, "i)^www\.") || RegExMatch(text, "i)^[a-z0-9-]+(\.[a-z0-9-]+)+(/.*)?$") {
        Run("https://" text)
    }
}

GeneratedOpenConductorSettings() {
    prevDHW := DetectHiddenWindows(true)
    try {
        hwnd := WinExist("Conductor ahk_exe conductor.exe")
        if !hwnd {
            hwnd := WinExist("Conductor")
        }
        if hwnd {
            WinShow(hwnd)
            WinRestore(hwnd)
            WinActivate(hwnd)
        }
    } finally {
        DetectHiddenWindows(prevDHW)
    }
}

GeneratedAdjustBrightness(delta) {
    ; Try DDC/CI for the monitor under cursor first (external displays), then fall back to WMI (laptop internal panel).
    try {
        pt := Buffer(8, 0)
        DllCall("User32\GetCursorPos", "Ptr", pt)
        hMon := DllCall("User32\MonitorFromPoint", "Int64", NumGet(pt, 0, "Int64"), "UInt", 2, "Ptr")
        cnt := 0
        if (hMon && DllCall("Dxva2\GetNumberOfPhysicalMonitorsFromHMONITOR", "Ptr", hMon, "UInt*", &cnt) && cnt > 0) {
            structSize := A_PtrSize + 256
            mons := Buffer(structSize * cnt, 0)
            if DllCall("Dxva2\GetPhysicalMonitorsFromHMONITOR", "Ptr", hMon, "UInt", cnt, "Ptr", mons) {
                adjusted := false
                try {
                    Loop cnt {
                        hPhys := NumGet(mons, (A_Index - 1) * structSize, "Ptr")
                        minB := 0, curB := 0, maxB := 0
                        if DllCall("Dxva2\GetMonitorBrightness", "Ptr", hPhys, "UInt*", &minB, "UInt*", &curB, "UInt*", &maxB) {
                            nextB := Min(maxB, Max(minB, curB + delta))
                            if DllCall("Dxva2\SetMonitorBrightness", "Ptr", hPhys, "UInt", nextB) {
                                adjusted := true
                            }
                        }
                    }
                } finally {
                    DllCall("Dxva2\DestroyPhysicalMonitors", "UInt", cnt, "Ptr", mons)
                }
                if (adjusted) {
                    return
                }
            }
        }
    }
    try {
        wmi := ComObjGet("winmgmts:\\.\root\WMI")
        curLevel := -1
        for item in wmi.ExecQuery("SELECT CurrentBrightness FROM WmiMonitorBrightness") {
            curLevel := item.CurrentBrightness
            break
        }
        if (curLevel >= 0) {
            nextLevel := Min(100, Max(0, curLevel + delta))
            for method in wmi.ExecQuery("SELECT * FROM WmiMonitorBrightnessMethods") {
                method.WmiSetBrightness(1, nextLevel)
            }
        }
    }
}
"#;

const KEYBOARD_RUNTIME_HELPERS: &str = r#"global gGeneratedRemapState := Map()
global gGeneratedRemapDestinationCounts := Map()
global gGeneratedLastTapTick := Map()

GeneratedCheckDoubleTap(keyName) {
    global gGeneratedLastTapTick, gDoubleTapMs, gIsPaused
    if (gIsPaused)
        return false
    fullKey := GetKeyName(keyName)
    if (A_PriorKey != keyName && (fullKey = "" || A_PriorKey != fullKey)) {
        gGeneratedLastTapTick[keyName] := 0
        return false
    }
    now := A_TickCount
    prevTick := gGeneratedLastTapTick.Get(keyName, 0)
    if (prevTick > 0 && (now - prevTick) <= gDoubleTapMs) {
        gGeneratedLastTapTick[keyName] := 0
        return true
    }
    gGeneratedLastTapTick[keyName] := now
    return false
}

GeneratedRemapKeyDown(source, destination) {
    global gGeneratedRemapState, gGeneratedRemapDestinationCounts
    if (destination = "")
        return
    if !gGeneratedRemapState.Has(source) {
        gGeneratedRemapState[source] := destination
        count := gGeneratedRemapDestinationCounts.Get(destination, 0) + 1
        gGeneratedRemapDestinationCounts[destination] := count
    }
    activeDestination := gGeneratedRemapState[source]
    previousLevel := SendLevel(0)
    try {
        SetKeyDelay(-1)
        Send("{Blind}{" activeDestination " DownR}")
    } finally {
        SendLevel(previousLevel)
    }
}

GeneratedRemapKeyUp(source) {
    global gGeneratedRemapState, gGeneratedRemapDestinationCounts
    if !gGeneratedRemapState.Has(source)
        return
    destination := gGeneratedRemapState.Delete(source)
    count := gGeneratedRemapDestinationCounts.Get(destination, 1) - 1
    if (count > 0) {
        gGeneratedRemapDestinationCounts[destination] := count
        return
    }
    gGeneratedRemapDestinationCounts.Delete(destination)
    previousLevel := SendLevel(0)
    try {
        SetKeyDelay(-1)
        Send("{Blind}{" destination " Up}")
    } finally {
        SendLevel(previousLevel)
    }
}

"#;

const MOUSE_OR_SPATIAL_TRIGGERS: &[&str] = &[
    "R",
    "RB",
    "RButton",
    "M",
    "MB",
    "MButton",
    "L",
    "LB",
    "LButton",
    "X1",
    "X1B",
    "XButton1",
    "X2",
    "X2B",
    "XButton2",
    "CornerTL",
    "CornerTR",
    "CornerBL",
    "CornerBR",
    "EdgeTop",
    "EdgeBottom",
    "EdgeLeft",
    "EdgeRight",
    "EdgeTopLeftHalf",
    "EdgeTopRightHalf",
    "EdgeBottomLeftHalf",
    "EdgeBottomRightHalf",
    "EdgeLeftTopHalf",
    "EdgeLeftBottomHalf",
    "EdgeRightTopHalf",
    "EdgeRightBottomHalf",
];

const ACTION_NAMES_ZH_TW: &[(&str, &str)] = &[
    ("act-back", "上一頁"),
    ("act-forward", "下一頁"),
    ("act-close-tab", "關閉分頁"),
    ("act-reopen-tab", "回復關閉分頁"),
    ("act-prev-tab", "切換上一分頁"),
    ("act-next-tab", "切換下一分頁"),
    ("act-minimize", "最小化視窗"),
    ("act-show-desktop", "顯示桌面"),
    ("act-prev-window", "切換上一個程式"),
    ("act-next-window", "切換下一個程式"),
    ("act-vol-up", "提高音量"),
    ("act-vol-down", "降低音量"),
    ("act-brightness-up", "增加亮度"),
    ("act-brightness-down", "減少亮度"),
    ("act-noop", "無動作"),
    ("act-cut", "剪下"),
    ("act-copy", "複製"),
    ("act-paste", "貼上"),
    ("act-paste-plain", "純文字貼上"),
    ("act-select-line", "選取整行"),
    ("act-delete-confirm", "刪除確認"),
    ("act-page-top", "移至頁首"),
    ("act-page-bottom", "移至頁尾"),
    ("act-scroll-up-3x", "向上捲動三倍"),
    ("act-scroll-down-3x", "向下捲動三倍"),
    ("act-scroll-left", "左滾動"),
    ("act-scroll-right", "右滾動"),
    ("act-video-speed-up", "影片加速"),
    ("act-video-speed-down", "影片減速"),
    ("act-video-seek-forward", "影片快進 5 秒 (→)"),
    ("act-video-seek-backward", "影片倒退 5 秒 (←)"),
    ("act-video-fullscreen", "影片全螢幕 (F)"),
    ("act-mute", "靜音切換"),
    ("act-play-pause", "播放／暫停"),
    ("act-media-prev", "上一首"),
    ("act-media-next", "下一首"),
    ("act-screenshot-region", "區域截圖"),
    ("act-switch-ime", "切換輸入法"),
    ("act-toggle-ime", "切換中英輸入"),
    ("act-open-calc", "開啟小算盤"),
    ("act-open-notepad", "開啟記事本"),
    ("act-hello", "顯示 Hello 視窗"),
    ("act-clipboard-history", "系統剪貼簿 (Win+V)"),
    ("act-emoji-panel", "表情與符號面板 (Win+.)"),
    ("act-paste-email", "example@gmail.com"),
    ("act-paste-date", "今日日期 (YYYY-MM-DD)"),
    ("act-open-google-search", "Google 搜尋"),
    ("act-open-google-translate", "Google 翻譯"),
    ("act-open-bing-translate", "微軟 Bing 翻譯"),
    ("act-open-chatgpt", "複製到 ChatGPT"),
    ("act-open-gemini", "複製到 Gemini"),
    ("act-open-selected-url", "開啟選取的網址"),
    ("act-open-conductor-settings", "開啟 Conductor 設定"),
];

const ACTION_NAMES_EN: &[(&str, &str)] = &[
    ("act-back", "Back"),
    ("act-forward", "Forward"),
    ("act-close-tab", "Close Tab"),
    ("act-reopen-tab", "Reopen Closed Tab"),
    ("act-prev-tab", "Previous Tab"),
    ("act-next-tab", "Next Tab"),
    ("act-minimize", "Minimize Window"),
    ("act-show-desktop", "Show Desktop"),
    ("act-prev-window", "Previous App"),
    ("act-next-window", "Next App"),
    ("act-vol-up", "Volume Up"),
    ("act-vol-down", "Volume Down"),
    ("act-brightness-up", "Brightness Up"),
    ("act-brightness-down", "Brightness Down"),
    ("act-noop", "No-op (Mute)"),
    ("act-cut", "Cut"),
    ("act-copy", "Copy"),
    ("act-paste", "Paste"),
    ("act-paste-plain", "Paste Plain Text"),
    ("act-select-line", "Select Line"),
    ("act-delete-confirm", "Delete & Confirm"),
    ("act-page-top", "Go to Top"),
    ("act-page-bottom", "Go to Bottom"),
    ("act-scroll-up-3x", "Scroll Up 3x"),
    ("act-scroll-down-3x", "Scroll Down 3x"),
    ("act-scroll-left", "Scroll Left"),
    ("act-scroll-right", "Scroll Right"),
    ("act-video-speed-up", "Video Speed Up"),
    ("act-video-speed-down", "Video Speed Down"),
    ("act-video-seek-forward", "Video Seek Forward 5s (→)"),
    ("act-video-seek-backward", "Video Seek Backward 5s (←)"),
    ("act-video-fullscreen", "Video Fullscreen (F)"),
    ("act-mute", "Toggle Mute"),
    ("act-play-pause", "Play / Pause"),
    ("act-media-prev", "Previous Track"),
    ("act-media-next", "Next Track"),
    ("act-screenshot-region", "Region Screenshot"),
    ("act-switch-ime", "Switch Input Method"),
    ("act-toggle-ime", "Toggle IME (Ctrl+Space)"),
    ("act-open-calc", "Open Calculator"),
    ("act-open-notepad", "Open Notepad"),
    ("act-hello", "Show Hello Dialog"),
    ("act-clipboard-history", "Clipboard History (Win+V)"),
    ("act-emoji-panel", "Emoji & Symbol Panel (Win+.)"),
    ("act-paste-email", "example@gmail.com"),
    ("act-paste-date", "Today's Date (YYYY-MM-DD)"),
    ("act-open-google-search", "Google Search"),
    ("act-open-google-translate", "Google Translate"),
    ("act-open-bing-translate", "Microsoft Bing Translate"),
    ("act-open-chatgpt", "Copy to ChatGPT"),
    ("act-open-gemini", "Copy to Gemini"),
    ("act-open-selected-url", "Open Selected URL"),
    ("act-open-conductor-settings", "Open Conductor Settings"),
];

pub fn trigger_to_ahk_name(t: &str) -> String {
    if is_mouse_combo(t) {
        return crate::config::normalize_trigger(t)
            .split('+')
            .map(trigger_to_ahk_name)
            .collect::<Vec<_>>()
            .join("+");
    }
    match t {
        "RB" | "R" => "RButton",
        "R*2" | "RB*2" | "RButton*2" => "RButton*2",
        "MB" | "M" => "MButton",
        "LB" | "L" => "LButton",
        "X1" | "X1B" => "XButton1",
        "X1*2" | "X1B*2" | "XButton1*2" => "XButton1*2",
        "X2" | "X2B" => "XButton2",
        "X2*2" | "X2B*2" | "XButton2*2" => "XButton2*2",
        other => other,
    }
    .to_string()
}

fn is_mouse_combo(trigger: &str) -> bool {
    trigger.contains('+')
        && trigger
            .split('+')
            .all(|key| ["L", "M", "R", "X1", "X2"].contains(&key))
}

fn is_mouse_double_tap(trigger: &str) -> bool {
    matches!(
        trigger,
        "R*2" | "RB*2" | "RButton*2" | "X1*2" | "X2*2" | "X1B*2" | "X2B*2" | "XButton1*2" | "XButton2*2"
    )
}

pub fn is_mouse_or_spatial_trigger(trig: &str) -> bool {
    MOUSE_OR_SPATIAL_TRIGGERS.contains(&trig) || is_mouse_combo(trig) || is_mouse_double_tap(trig)
}

pub fn ahk_quote(s: &str) -> String {
    // AutoHotkey v2 uses backtick as the escape character inside double-quoted strings.
    s.replace('`', "``")
        .replace('"', "`\"")
        .replace('\r', "`r")
        .replace('\n', "`n")
}

fn is_keyboard_binding(binding: &Binding) -> bool {
    let trigger = binding.gesture.trigger.trim();
    binding.enabled && !trigger.is_empty() && !is_mouse_or_spatial_trigger(trigger)
}

fn is_gesture_binding(binding: &Binding) -> bool {
    binding.enabled && is_mouse_or_spatial_trigger(&binding.gesture.trigger)
}

fn localized<'a>(language: &str, zh_tw: &'a str, en: &'a str) -> &'a str {
    if language == "zh-TW" {
        zh_tw
    } else {
        en
    }
}

fn bool_literal(value: bool) -> &'static str {
    if value {
        "true"
    } else {
        "false"
    }
}

fn parse_double_tap_key(trigger: &str) -> Option<&str> {
    trigger
        .trim()
        .strip_suffix("*2")
        .map(str::trim)
        .filter(|base| !base.is_empty())
}

fn write_double_tap_hotkey_action(
    script: &mut String,
    base_key: &str,
    action: &Action,
    has_remap_up: bool,
) {
    let prefix = if has_remap_up { "*" } else { "~*" };
    script.push_str(&format!("{}{} up::\n{{\n", prefix, base_key));
    if has_remap_up {
        script.push_str(&format!(
            "    GeneratedRemapKeyUp(\"{}\")\n",
            ahk_quote(base_key)
        ));
    }
    if action.action_type == "noop"
        || action.id == "act-noop"
        || action.value.eq_ignore_ascii_case("none")
    {
        script.push_str("    return\n}\n");
        return;
    }
    script.push_str(&format!(
        "    if !GeneratedCheckDoubleTap(\"{}\")\n        return\n",
        ahk_quote(base_key)
    ));
    match action.action_type.as_str() {
        "keys" => script.push_str(&format!(
            "    GeneratedSendKeys(\"{}\")\n",
            ahk_quote(&action.value)
        )),
        "run" => script.push_str(&format!("    Run(\"{}\")\n", ahk_quote(&action.value))),
        "remap" => script.push_str(&format!(
            "    GeneratedSendKeys(\"{{{}}}\")\n",
            ahk_quote(action.value.trim())
        )),
        "menu" => script.push_str(&format!(
            "    GeneratedShowPopupMenu(\"{}\")\n",
            ahk_quote(action.value.trim())
        )),
        "ahk" => {
            script.push_str("    previousLevel := SendLevel(0)\n");
            script.push_str("    try {\n");
            for line in action.value.lines() {
                script.push_str(&format!("        {}\n", line));
            }
            script.push_str("    } finally {\n");
            script.push_str("        SendLevel(previousLevel)\n");
            script.push_str("    }\n");
        }
        _ => {}
    }
    script.push_str("}\n");
}

fn write_hotkey_action(
    script: &mut String,
    binding: &Binding,
    remap_trigger_keys: &HashSet<String>,
) {
    let trigger = binding.gesture.trigger.trim();
    if let Some(base_key) = parse_double_tap_key(trigger) {
        let has_remap_up = remap_trigger_keys.contains(&base_key.to_ascii_lowercase());
        write_double_tap_hotkey_action(script, base_key, &binding.action, has_remap_up);
        return;
    }
    let action = &binding.action;

    if action.action_type == "noop"
        || action.id == "act-noop"
        || action.value.eq_ignore_ascii_case("none")
    {
        script.push_str(&format!("*{}::return\n", trigger));
        return;
    }

    match action.action_type.as_str() {
        "remap" => script.push_str(&format!(
            "*{}::GeneratedRemapKeyDown(\"{}\", \"{}\")\n",
            trigger,
            ahk_quote(trigger),
            ahk_quote(action.value.trim())
        )),
        "keys" => script.push_str(&format!(
            "*{}::GeneratedSendKeys(\"{}\")\n",
            trigger,
            ahk_quote(&action.value)
        )),
        "run" => script.push_str(&format!(
            "*{}::Run(\"{}\")\n",
            trigger,
            ahk_quote(&action.value)
        )),
        "menu" => script.push_str(&format!(
            "*{}::GeneratedShowPopupMenu(\"{}\")\n",
            trigger,
            ahk_quote(action.value.trim())
        )),
        "ahk" => {
            script.push_str(&format!("*{}::\n{{\n", trigger));
            script.push_str("    previousLevel := SendLevel(0)\n");
            script.push_str("    try {\n");
            for line in action.value.lines() {
                script.push_str(&format!("        {}\n", line));
            }
            script.push_str("    } finally {\n");
            script.push_str("        SendLevel(previousLevel)\n");
            script.push_str("    }\n");
            script.push_str("}\n");
        }
        _ => {}
    }
}

fn write_target_hotkeys(
    script: &mut String,
    target: &Target,
    emitted_triggers: &mut HashSet<String>,
    emitted_up_keys: &mut HashSet<String>,
    remap_trigger_keys: &HashSet<String>,
) {
    for binding in target
        .bindings
        .iter()
        .filter(|binding| is_keyboard_binding(binding))
    {
        let raw_trigger = binding.gesture.trigger.trim();
        let trigger = raw_trigger.to_ascii_lowercase();
        if emitted_triggers.insert(trigger) {
            if let Some(base_key) = parse_double_tap_key(raw_trigger) {
                emitted_up_keys.insert(base_key.to_ascii_lowercase());
            }
            write_hotkey_action(script, binding, remap_trigger_keys);
        }
    }
}

fn write_keyboard_helpers(script: &mut String) {
    script.push_str(KEYBOARD_RUNTIME_HELPERS);
}

pub fn resolve_action_display_name(action_id: &str, fallback_name: &str, lang: &str) -> String {
    let table = if lang == "zh-TW" {
        ACTION_NAMES_ZH_TW
    } else {
        ACTION_NAMES_EN
    };

    table
        .iter()
        .find(|(id, _)| *id == action_id)
        .map(|(_, name)| (*name).to_string())
        .unwrap_or_else(|| fallback_name.to_string())
}

fn enabled_targets<'a>(config: &'a AppConfig, kind: &str) -> Vec<&'a Target> {
    config
        .targets
        .iter()
        .filter(|target| target.kind == kind && target.enabled)
        .collect()
}

fn target_executables(target: &Target) -> Vec<String> {
    target
        .executables
        .iter()
        .map(|executable| executable.trim().to_ascii_lowercase())
        .filter(|executable| !executable.is_empty())
        .collect()
}

fn app_condition(executables: &[String]) -> String {
    executables
        .iter()
        .map(|executable| format!("pLower = \"{}\"", ahk_quote(executable)))
        .collect::<Vec<_>>()
        .join(" || ")
}

fn write_header(script: &mut String, config: &AppConfig, revision: u64) {
    script.push_str("#Requires AutoHotkey v2.0\n");
    script.push_str("#SingleInstance Force\n\n");
    script.push_str(&format!("; Revision: {}\n", revision));

    // Include the core gesture engine located in the same runtime directory
    script.push_str("#Include \"GestureEngine.ahk\"\n\n");

    script.push_str(&format!(
        "global gThreshold := {}\n",
        config.engine.threshold_px
    ));
    script.push_str(&format!(
        "global gDoubleTapMs := {}\n",
        normalize_double_tap_ms(config.engine.double_tap_ms)
    ));
    script.push_str(&format!(
        "global gOsdDurationMs := {}\n",
        normalize_osd_duration_ms(config.engine.osd_duration_ms)
    ));
    script.push_str(&format!(
        "global gOsdFontSizePx := {}\n",
        normalize_osd_font_size_px(config.engine.osd_font_size_px)
    ));
    script.push_str(&format!(
        "global gOsdOpacityPct := {}\n",
        normalize_osd_opacity_pct(config.engine.osd_opacity_pct)
    ));
    script.push_str(&format!(
        "global gOsdUnknownGestureLabel := \"{}\"\n",
        localized(&config.language, "未知手勢", "Unknown Gesture")
    ));
    script.push_str(&format!(
        "global gEdgeScrollEnabled := {}\n",
        bool_literal(config.edge_scroll.enabled)
    ));
    script.push_str(&format!(
        "global gDebugLogEnabled := {}\n",
        bool_literal(config.engine.debug)
    ));
    script.push_str(&format!(
        "global gIgnoreFullscreen := {}\n\n",
        bool_literal(config.engine.ignore_fullscreen)
    ));

    // Connect function hooks
    script.push_str(&format!(
        "global gWheelLabel := \"{}\"\n",
        localized(&config.language, "滾輪", "Wheel")
    ));
    script.push_str("global gFnIsProcessDisabled := GeneratedIsProcessDisabled\n");
    script.push_str("global gFnDispatchGestureAction := GeneratedDispatchGestureAction\n");
    script.push_str("global gFnGetGestureActionName := GeneratedGetGestureActionName\n\n");
    let mut triggers = Vec::new();
    for target in config
        .targets
        .iter()
        .filter(|target| target.enabled && target.kind != "disabled")
    {
        for binding in target.bindings.iter().filter(|binding| binding.enabled) {
            let trigger = crate::config::normalize_trigger(&binding.gesture.trigger);
            let base = if is_mouse_double_tap(&trigger) {
                trigger.strip_suffix("*2").unwrap_or(&trigger)
            } else {
                trigger.as_str()
            };
            if ["M", "R", "X1", "X2"].contains(&base) || is_mouse_combo(&trigger) {
                let name = trigger_to_ahk_name(base);
                if !triggers.contains(&name) {
                    triggers.push(name);
                }
            }
        }
    }
    script.push_str(&format!(
        "SetMouseTriggers([{}])\n",
        triggers
            .iter()
            .map(|trigger| format!("\"{}\"", ahk_quote(trigger)))
            .collect::<Vec<_>>()
            .join(", ")
    ));
}

fn collect_disabled_executables(config: &AppConfig) -> Vec<String> {
    let mut executables = Vec::new();
    for target in config
        .targets
        .iter()
        .filter(|target| target.kind == "disabled" && target.enabled)
    {
        for executable in &target.executables {
            let trimmed = executable.trim().to_ascii_lowercase();
            if !trimmed.is_empty() {
                executables.push(trimmed);
            }
        }
    }

    // Always include the app itself so it never intercepts gestures while
    // the user is editing or recording.
    executables
}

fn write_disabled_process_function(script: &mut String, executables: &[String]) {
    script.push_str("; Priority 3: Blacklist (Disabled apps)\n");
    script.push_str("GeneratedIsProcessDisabled(procName) {\n");
    script.push_str("    switch StrLower(procName) {\n");
    let cases = executables
        .iter()
        .map(|executable| format!("\"{}\"", ahk_quote(executable)))
        .collect::<Vec<_>>()
        .join(", ");
    script.push_str(&format!(
        "        case {}:\n            return true\n",
        cases
    ));
    script.push_str("        default:\n            return false\n");
    script.push_str("    }\n");
    script.push_str("}\n\n");
}

fn ordered_gesture_bindings(target: &Target) -> Vec<&Binding> {
    let mut bindings = target
        .bindings
        .iter()
        .filter(|binding| is_gesture_binding(binding))
        .collect::<Vec<_>>();
    bindings.sort_by_key(|binding| !binding.gesture.trigger.ends_with("Half"));
    bindings
}

fn write_dispatch_action(script: &mut String, action: &Action, indent: &str) {
    match action.action_type.as_str() {
        "keys" | "wheel" => {
            script.push_str(&format!("{indent}Send(\"{}\")\n", ahk_quote(&action.value)))
        }
        "run" => script.push_str(&format!("{indent}Run(\"{}\")\n", ahk_quote(&action.value))),
        "mouse" => script.push_str(&format!(
            "{indent}Click(\"{}\")\n",
            ahk_quote(&action.value)
        )),
        "menu" => script.push_str(&format!(
            "{indent}GeneratedShowPopupMenu(\"{}\")\n",
            ahk_quote(action.value.trim())
        )),
        "ahk" => {
            for line in action.value.lines() {
                script.push_str(&format!("{indent}{line}\n"));
            }
        }
        _ => {}
    }
}

fn write_gesture_matches(
    script: &mut String,
    group_targets: &[&Target],
    global_targets: &[&Target],
    write_group_comment: impl Fn(&mut String, &Target),
    global_comment: &str,
    write_match_body: impl Fn(&mut String, &Action, &str, &str),
) {
    let write_target_matches = |script: &mut String, target: &Target, indent: &str| {
        for binding in ordered_gesture_bindings(target) {
            let trigger = trigger_to_ahk_name(&binding.gesture.trigger);
            let steps = binding.gesture.steps.join(",");
            script.push_str(&format!(
                "{indent}if (GestureTriggerMatches(trigger, \"{trigger}\") && stepStr = \"{steps}\")",
            ));
            write_match_body(script, &binding.action, &trigger, indent);
        }
    };

    for target in group_targets {
        let executables = target_executables(target);
        if executables.is_empty() || target.bindings.is_empty() {
            continue;
        }
        write_group_comment(script, target);
        script.push_str(&format!("    if ({}) {{\n", app_condition(&executables)));
        write_target_matches(script, target, "        ");
        script.push_str("    }\n\n");
    }

    for target in global_targets {
        script.push_str(global_comment);
        write_target_matches(script, target, "    ");
    }
}

fn write_action_dispatcher(
    script: &mut String,
    group_targets: &[&Target],
    global_targets: &[&Target],
) {
    script.push_str("; Action Dispatcher (3. Disabled > 2. Groups > 1. Global)\n");
    script.push_str("GeneratedDispatchGestureAction(trigger, stepStr, procName) {\n");
    script.push_str("    pLower := StrLower(procName)\n\n");

    write_gesture_matches(
        script,
        group_targets,
        global_targets,
        |script, target| script.push_str(&format!("    ; Group: {}\n", target.name)),
        "    ; Priority 1: Global Fallback\n",
        |script, action, _, indent| {
            script.push_str(" {\n");
            write_dispatch_action(script, action, &format!("{indent}    "));
            script.push_str(&format!("{indent}    return true\n{indent}}}\n"));
        },
    );

    script.push_str("    return false\n");
    script.push_str("}\n\n");
}

fn write_action_name_getter(
    script: &mut String,
    config: &AppConfig,
    group_targets: &[&Target],
    global_targets: &[&Target],
) {
    script.push_str("; Action Name Query for OSD Tip\n");
    script.push_str("GeneratedGetGestureActionName(trigger, stepStr, procName) {\n");
    script.push_str("    global gMatchedGestureTrigger\n");
    script.push_str("    gMatchedGestureTrigger := \"\"\n");
    script.push_str("    pLower := StrLower(procName)\n\n");

    write_gesture_matches(
        script,
        group_targets,
        global_targets,
        |_, _| {},
        "",
        |script, action, matched_trigger, indent| {
            let name = resolve_action_display_name(&action.id, &action.name, &config.language);
            script.push_str(&format!(
                " {{\n{indent}    gMatchedGestureTrigger := \"{}\"\n{indent}    return \"{}\"\n{indent}}}\n",
                ahk_quote(matched_trigger),
                ahk_quote(&name)
            ));
        },
    );

    script.push_str("    return \"\"\n");
    script.push_str("}\n");
}

fn write_keyboard_rules(
    script: &mut String,
    config: &AppConfig,
    group_targets: &[&Target],
    global_targets: &[&Target],
    disabled_executables: &[String],
) {
    let mut keyboard_triggers = Vec::new();
    let mut keyboard_trigger_keys = HashSet::new();
    let mut double_tap_base_keys = Vec::new();
    let mut double_tap_key_set = HashSet::new();
    let mut remap_trigger_keys = HashSet::new();
    for target in group_targets.iter().chain(global_targets.iter()) {
        for binding in target
            .bindings
            .iter()
            .filter(|binding| is_keyboard_binding(binding))
        {
            let trigger = binding.gesture.trigger.trim();
            if let Some(base_key) = parse_double_tap_key(trigger) {
                if double_tap_key_set.insert(base_key.to_ascii_lowercase()) {
                    double_tap_base_keys.push(base_key.to_string());
                }
                continue;
            }
            let trigger_key = trigger.to_ascii_lowercase();
            if binding.action.action_type == "remap" {
                remap_trigger_keys.insert(trigger_key.clone());
            }
            if keyboard_trigger_keys.insert(trigger_key) {
                keyboard_triggers.push(trigger.to_string());
            }
        }
    }
    for remap in config.key_remaps.iter().filter(|remap| remap.enabled) {
        let trigger = remap.src_key.trim();
        let destination = remap.dst_key.trim();
        let trigger_key = trigger.to_ascii_lowercase();
        if !destination.is_empty()
            && !destination.eq_ignore_ascii_case("none")
            && !destination.eq_ignore_ascii_case("disabled")
        {
            remap_trigger_keys.insert(trigger_key.clone());
        }
        if !trigger.is_empty() && keyboard_trigger_keys.insert(trigger_key) {
            keyboard_triggers.push(trigger.to_string());
        }
    }

    if keyboard_triggers.is_empty() && double_tap_base_keys.is_empty() {
        return;
    }

    script.push_str(
        "\n; ------------------------------------------------------------------------------\n",
    );
    script.push_str("; Context-sensitive keyboard rules\n");
    script.push_str(
        "; ------------------------------------------------------------------------------\n",
    );
    write_keyboard_helpers(script);

    for executable in disabled_executables {
        script.push_str(&format!(
            "GroupAdd(\"GeneratedDisabledApps\", \"ahk_exe {}\")\n",
            ahk_quote(executable)
        ));
    }
    script.push('\n');

    for (index, target) in group_targets.iter().enumerate() {
        if !target.bindings.iter().any(is_keyboard_binding) {
            continue;
        }
        for executable in target
            .executables
            .iter()
            .map(|executable| executable.trim())
            .filter(|executable| !executable.is_empty())
        {
            script.push_str(&format!(
                "GroupAdd(\"GeneratedKeyboardGroup{}\", \"ahk_exe {}\")\n",
                index,
                ahk_quote(executable)
            ));
        }
    }
    script.push('\n');
    script.push_str("#InputLevel 1\n");

    script.push_str("#HotIf WinActive(\"ahk_group GeneratedDisabledApps\")\n");
    for trigger in &keyboard_triggers {
        script.push_str(&format!("~*{}::return\n", trigger));
        if remap_trigger_keys.contains(&trigger.to_ascii_lowercase()) {
            // Pass native key-up through to disabled apps while still releasing any active remap.
            script.push_str(&format!(
                "~*{} up::GeneratedRemapKeyUp(\"{}\")\n",
                trigger,
                ahk_quote(trigger)
            ));
        }
    }
    for base_key in &double_tap_base_keys {
        if !remap_trigger_keys.contains(&base_key.to_ascii_lowercase()) {
            script.push_str(&format!("~*{} up::return\n", base_key));
        }
    }

    for (index, target) in group_targets.iter().enumerate() {
        if !target.bindings.iter().any(is_keyboard_binding) {
            continue;
        }
        script.push_str(&format!(
            "#HotIf WinActive(\"ahk_group GeneratedKeyboardGroup{}\")\n",
            index
        ));
        let mut emitted_triggers = HashSet::new();
        let mut group_up_keys = HashSet::new();
        write_target_hotkeys(
            script,
            target,
            &mut emitted_triggers,
            &mut group_up_keys,
            &remap_trigger_keys,
        );
    }

    script.push_str("#HotIf\n");
    let mut global_triggers = HashSet::new();
    let mut global_up_keys = HashSet::new();
    for target in global_targets {
        write_target_hotkeys(
            script,
            target,
            &mut global_triggers,
            &mut global_up_keys,
            &remap_trigger_keys,
        );
    }

    for remap in config.key_remaps.iter().filter(|remap| remap.enabled) {
        let source = remap.src_key.trim();
        let destination = remap.dst_key.trim();
        if source.is_empty() || !global_triggers.insert(source.to_ascii_lowercase()) {
            continue;
        }
        if destination.eq_ignore_ascii_case("none") || destination.eq_ignore_ascii_case("disabled")
        {
            script.push_str(&format!("*{}::return\n", source));
        } else if !destination.is_empty() {
            script.push_str(&format!(
                "*{}::GeneratedRemapKeyDown(\"{}\", \"{}\")\n",
                source,
                ahk_quote(source),
                ahk_quote(destination)
            ));
        }
    }

    for trigger in keyboard_triggers.iter().filter(|trigger| {
        let lower = trigger.to_ascii_lowercase();
        remap_trigger_keys.contains(&lower) && !global_up_keys.contains(&lower)
    }) {
        script.push_str(&format!(
            "*{} up::GeneratedRemapKeyUp(\"{}\")\n",
            trigger,
            ahk_quote(trigger)
        ));
    }
    script.push_str("#InputLevel 0\n");
}

fn escape_menu_label(label: &str) -> String {
    label.replace('&', "&&")
}

fn format_menu_item_label(order: usize, raw_label: &str, seen: &mut HashSet<String>) -> String {
    let escaped = escape_menu_label(raw_label.trim());
    let base = match order {
        1..=9 => format!(" &{order}. {escaped}"),
        10 => format!(" &0. {escaped}"),
        _ => format!(" {escaped}"),
    };
    let mut candidate = base.clone();
    while !seen.insert(candidate.to_ascii_lowercase()) {
        candidate.push(' ');
    }
    candidate
}

fn write_popup_action_fn(actions_out: &mut String, fn_name: &str, action: &Action) {
    actions_out.push_str(&format!("{fn_name}(*) {{\n"));
    if action.action_type == "noop"
        || action.id == "act-noop"
        || action.value.eq_ignore_ascii_case("none")
    {
        actions_out.push_str("    return\n}\n");
        return;
    }
    match action.action_type.as_str() {
        "menu" => {
            actions_out.push_str(&format!(
                "    GeneratedShowPopupMenu(\"{}\")\n",
                ahk_quote(action.value.trim())
            ));
        }
        "run" => {
            actions_out.push_str(&format!("    Run(\"{}\")\n", ahk_quote(&action.value)));
        }
        _ => {
            actions_out.push_str("    previousLevel := SendLevel(0)\n");
            actions_out.push_str("    try {\n");
            match action.action_type.as_str() {
                "keys" | "wheel" => actions_out.push_str(&format!(
                    "        Send(\"{}\")\n",
                    ahk_quote(&action.value)
                )),
                "mouse" => actions_out.push_str(&format!(
                    "        Click(\"{}\")\n",
                    ahk_quote(&action.value)
                )),
                "remap" => actions_out.push_str(&format!(
                    "        Send(\"{{{}}}\")\n",
                    ahk_quote(action.value.trim())
                )),
                "ahk" => {
                    for line in action.value.lines() {
                        actions_out.push_str(&format!("        {line}\n"));
                    }
                }
                _ => {}
            }
            actions_out.push_str("    } finally {\n");
            actions_out.push_str("        SendLevel(previousLevel)\n");
            actions_out.push_str("    }\n");
        }
    }
    actions_out.push_str("}\n\n");
}

fn write_popup_menu_items(
    body: &mut String,
    actions_out: &mut String,
    menu_var: &str,
    items: &[PopupMenuItem],
    language: &str,
    next_var_id: &mut usize,
    next_action_id: &mut usize,
) {
    let empty_label = localized(language, "(空白)", "(Empty)");
    if items.is_empty() {
        let quoted = ahk_quote(empty_label);
        body.push_str(&format!("    {menu_var}.Add(\"{quoted}\", (*) => \"\")\n"));
        body.push_str(&format!("    {menu_var}.Disable(\"{quoted}\")\n"));
        return;
    }

    let mut order = 0usize;
    let mut seen = HashSet::new();
    for item in items {
        match item {
            PopupMenuItem::Separator { .. } => {
                body.push_str(&format!("    {menu_var}.Add()\n"));
            }
            PopupMenuItem::Command { label, action, .. } => {
                order += 1;
                let custom = label
                    .as_deref()
                    .map(str::trim)
                    .filter(|text| !text.is_empty());
                let display = match custom {
                    Some(text) => text.to_string(),
                    None => resolve_action_display_name(&action.id, &action.name, language),
                };
                let formatted = format_menu_item_label(order, &display, &mut seen);
                let fn_name = format!("GeneratedPopupAction_{}", *next_action_id);
                *next_action_id += 1;
                write_popup_action_fn(actions_out, &fn_name, action);
                body.push_str(&format!(
                    "    {menu_var}.Add(\"{}\", {fn_name})\n",
                    ahk_quote(&formatted)
                ));
            }
            PopupMenuItem::Submenu { label, items, .. } => {
                order += 1;
                let sub_var = format!("sub_{}", *next_var_id);
                *next_var_id += 1;
                body.push_str(&format!("    {sub_var} := Menu()\n"));
                body.push_str(&format!("    GeneratedRemoveMenuCheckMargin({sub_var})\n"));
                write_popup_menu_items(
                    body,
                    actions_out,
                    &sub_var,
                    items,
                    language,
                    next_var_id,
                    next_action_id,
                );
                let formatted = format_menu_item_label(order, label, &mut seen);
                body.push_str(&format!(
                    "    {menu_var}.Add(\"{}\", {sub_var})\n",
                    ahk_quote(&formatted)
                ));
            }
        }
    }
}

fn write_popup_menus(script: &mut String, config: &AppConfig) {
    script.push_str(
        "\n; ------------------------------------------------------------------------------\n",
    );
    script.push_str("; Native Popup Menus (AHK v2 Menu)\n");
    script.push_str(
        "; ------------------------------------------------------------------------------\n",
    );

    let mut x1_target = String::new();
    let mut x2_target = String::new();
    for target in &config.targets {
        if !target.enabled {
            continue;
        }
        for binding in &target.bindings {
            if !binding.enabled
                || binding.action.action_type != "menu"
                || !binding.gesture.steps.is_empty()
            {
                continue;
            }
            let norm = crate::config::normalize_trigger(&binding.gesture.trigger);
            if norm == "X1" && x1_target.is_empty() {
                x1_target = binding.action.value.trim().to_string();
            } else if norm == "X2" && x2_target.is_empty() {
                x2_target = binding.action.value.trim().to_string();
            }
        }
    }

    script.push_str("global gPopupMenuOpen := false\n");
    script.push_str("global gPendingPopupMenuId := \"\"\n");
    script.push_str(&format!(
        "global gPopupMenuX1Target := \"{}\"\n",
        ahk_quote(&x1_target)
    ));
    script.push_str(&format!(
        "global gPopupMenuX2Target := \"{}\"\n",
        ahk_quote(&x2_target)
    ));
    script.push_str("global gPopupMenuSwallowXUp := 0\n\n");
    script.push_str("GeneratedPopupMouseHook(nCode, wParam, lParam) {\n");
    script.push_str("    global gPendingPopupMenuId, gPopupMenuX1Target, gPopupMenuX2Target, gPopupMenuSwallowXUp\n");
    script.push_str("    if (nCode >= 0) {\n");
    script.push_str("        if (wParam = 0x020B) {\n");
    script.push_str("            xBtn := NumGet(lParam, 10, \"UShort\")\n");
    script.push_str("            nextId := (xBtn = 1) ? gPopupMenuX1Target : (xBtn = 2) ? gPopupMenuX2Target : \"\"\n");
    script.push_str("            if (nextId != \"\") {\n");
    script.push_str("                gPendingPopupMenuId := nextId\n");
    script.push_str("                gPopupMenuSwallowXUp := xBtn\n");
    script.push_str("                DllCall(\"User32\\EndMenu\")\n");
    script.push_str("                return 1\n");
    script.push_str("            }\n");
    script.push_str("        } else if (wParam = 0x020C && gPopupMenuSwallowXUp != 0) {\n");
    script.push_str("            xBtn := NumGet(lParam, 10, \"UShort\")\n");
    script.push_str("            if (xBtn = gPopupMenuSwallowXUp) {\n");
    script.push_str("                gPopupMenuSwallowXUp := 0\n");
    script.push_str("                return 1\n");
    script.push_str("            }\n");
    script.push_str("        }\n");
    script.push_str("    }\n");
    script.push_str("    return DllCall(\"User32\\CallNextHookEx\", \"Ptr\", 0, \"Int\", nCode, \"UPtr\", wParam, \"Ptr\", lParam, \"Ptr\")\n");
    script.push_str("}\n\n");
    script.push_str("GeneratedRemoveMenuCheckMargin(menuObj) {\n");
    script.push_str("    cbSize := (A_PtrSize = 8) ? 40 : 28\n");
    script.push_str("    mi := Buffer(cbSize, 0)\n");
    script.push_str("    NumPut(\"UInt\", cbSize, \"UInt\", 0x10, \"UInt\", 0x80000000, mi, 0)\n");
    script.push_str("    DllCall(\"User32\\SetMenuInfo\", \"Ptr\", menuObj.Handle, \"Ptr\", mi)\n");
    script.push_str("}\n\n");

    let mut actions_out = String::new();
    let mut builders_out = String::new();
    let mut next_var_id = 1usize;
    let mut next_action_id = 1usize;

    for (idx, menu) in config.popup_menus.iter().enumerate() {
        builders_out.push_str(&format!("GeneratedBuildPopupMenu_{idx}() {{\n"));
        builders_out.push_str("    m := Menu()\n");
        builders_out.push_str("    GeneratedRemoveMenuCheckMargin(m)\n");
        write_popup_menu_items(
            &mut builders_out,
            &mut actions_out,
            "m",
            &menu.items,
            &config.language,
            &mut next_var_id,
            &mut next_action_id,
        );
        builders_out.push_str("    return m\n}\n\n");
    }

    script.push_str(&actions_out);
    script.push_str(&builders_out);
    script.push_str("GeneratedShowPopupMenu(menuId) {\n");
    script.push_str("    global gPopupMenuOpen, gPendingPopupMenuId\n");
    script.push_str("    if gPopupMenuOpen {\n");
    script.push_str("        gPendingPopupMenuId := menuId\n");
    script.push_str("        DllCall(\"User32\\EndMenu\")\n");
    script.push_str("        return\n");
    script.push_str("    }\n");
    script.push_str("    SetTimer(() => GeneratedRunPopupMenu(menuId), -1)\n");
    script.push_str("}\n\n");
    script.push_str("GeneratedRunPopupMenu(menuId) {\n");
    script.push_str("    global gPopupMenuOpen, gPendingPopupMenuId\n");
    script.push_str("    if gPopupMenuOpen {\n");
    script.push_str("        gPendingPopupMenuId := menuId\n");
    script.push_str("        DllCall(\"User32\\EndMenu\")\n");
    script.push_str("        return\n");
    script.push_str("    }\n");
    script.push_str("    menuObj := \"\"\n");
    if !config.popup_menus.is_empty() {
        script.push_str("    switch menuId {\n");
        for (idx, menu) in config.popup_menus.iter().enumerate() {
            script.push_str(&format!(
                "        case \"{}\":\n            menuObj := GeneratedBuildPopupMenu_{idx}()\n",
                ahk_quote(&menu.id)
            ));
        }
        script.push_str("    }\n");
    }
    script.push_str("    if !menuObj {\n");
    script.push_str("        return\n");
    script.push_str("    }\n");
    script.push_str("    HideGestureOSD()\n");
    script.push_str("    gPopupMenuOpen := true\n");
    script.push_str("    hookCb := 0\n");
    script.push_str("    hHook := 0\n");
    script.push_str("    if (gPopupMenuX1Target != \"\" || gPopupMenuX2Target != \"\") {\n");
    script.push_str("        hookCb := CallbackCreate(GeneratedPopupMouseHook, \"F\", 3)\n");
    script.push_str("        hMod := DllCall(\"Kernel32\\GetModuleHandle\", \"Ptr\", 0, \"Ptr\")\n");
    script.push_str("        hHook := DllCall(\"User32\\SetWindowsHookExW\", \"Int\", 14, \"Ptr\", hookCb, \"Ptr\", hMod, \"UInt\", 0, \"Ptr\")\n");
    script.push_str("    }\n");
    script.push_str("    try {\n");
    script.push_str("        menuObj.Show()\n");
    script.push_str("    } finally {\n");
    script.push_str("        if hHook {\n");
    script.push_str("            DllCall(\"User32\\UnhookWindowsHookEx\", \"Ptr\", hHook)\n");
    script.push_str("        }\n");
    script.push_str("        if hookCb {\n");
    script.push_str("            CallbackFree(hookCb)\n");
    script.push_str("        }\n");
    script.push_str("        gPopupMenuSwallowXUp := 0\n");
    script.push_str("        gPopupMenuOpen := false\n");
    script.push_str("        if gPendingPopupMenuId != \"\" {\n");
    script.push_str("            nextId := gPendingPopupMenuId\n");
    script.push_str("            gPendingPopupMenuId := \"\"\n");
    script.push_str("            SetTimer(() => GeneratedRunPopupMenu(nextId), -1)\n");
    script.push_str("        }\n");
    script.push_str("    }\n");
    script.push_str("}\n");
}

pub fn generate_ahk_script(config: &AppConfig, revision: u64) -> String {
    let mut script = String::new();
    write_header(&mut script, config, revision);

    let disabled_executables = collect_disabled_executables(config);
    write_disabled_process_function(&mut script, &disabled_executables);

    let group_targets = enabled_targets(config, "group");
    let global_targets = enabled_targets(config, "global");
    script.push_str(ACTION_RUNTIME_HELPERS);
    write_action_dispatcher(&mut script, &group_targets, &global_targets);
    write_action_name_getter(&mut script, config, &group_targets, &global_targets);
    write_popup_menus(&mut script, config);
    write_keyboard_rules(
        &mut script,
        config,
        &group_targets,
        &global_targets,
        &disabled_executables,
    );

    script
}

#[cfg(test)]
mod tests {
    #[test]
    fn half_edges_are_gestures_and_precede_whole_edges_within_each_scope() {
        let mut config = crate::config::default_app_config();
        let target = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "group")
            .unwrap();
        let mut whole = keyboard_binding("whole", "EdgeTop", "noop", "");
        whole.gesture.steps = vec!["WU".into()];
        let mut half = keyboard_binding("half", "EdgeTopLeftHalf", "noop", "");
        half.gesture.steps = vec!["WU".into()];
        target.bindings = vec![whole, half];
        let script = super::generate_ahk_script(&config, 1);
        let half_pos = script
            .find("GestureTriggerMatches(trigger, \"EdgeTopLeftHalf\")")
            .unwrap();
        let whole_pos = script
            .find("GestureTriggerMatches(trigger, \"EdgeTop\")")
            .unwrap();
        assert!(half_pos < whole_pos);
        let (_, gesture_functions) = script
            .split_once("GeneratedDispatchGestureAction(trigger, stepStr, procName) {\n")
            .unwrap();
        let (dispatch, osd) = gesture_functions
            .split_once("GeneratedGetGestureActionName(trigger, stepStr, procName) {\n")
            .unwrap();
        let (osd, _) = osd.split_once("\n}\n").unwrap();
        fn scope_and_trigger_conditions(function: &str) -> Vec<&str> {
            function
                .lines()
                .filter(|line| {
                    line.trim_start().starts_with("if (pLower = ")
                        || line.trim_start().starts_with("if (GestureTriggerMatches(")
                })
                .map(|line| line.trim_end_matches(" {"))
                .collect()
        }
        assert_eq!(
            scope_and_trigger_conditions(dispatch),
            scope_and_trigger_conditions(osd)
        );
        assert!(super::is_mouse_or_spatial_trigger("EdgeRightBottomHalf"));
        assert!(!script.contains("*EdgeTopLeftHalf::"));
    }
    #[test]
    fn mouse_double_tap_uses_gesture_dispatcher_and_registers_base_button() {
        let mut config = crate::config::default_app_config();
        let binding = keyboard_binding("x1-double", "X1*2", "keys", "^c");
        config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap()
            .bindings
            .push(binding);
        let script = super::generate_ahk_script(&config, 1);
        assert!(super::is_mouse_or_spatial_trigger("X1*2"));
        assert_eq!(super::trigger_to_ahk_name("X1*2"), "XButton1*2");
        assert!(script.contains("SetMouseTriggers([\"RButton\", \"XButton1\"])"));
        assert!(script.contains("GestureTriggerMatches(trigger, \"XButton1*2\")"));
        assert!(!script.contains("X1 up::"));
    }

    #[test]
    fn mouse_chords_are_canonical_gestures_not_keyboard_hotkeys() {
        let mut config = crate::config::default_app_config();
        let binding = keyboard_binding("chord", "X1+R", "keys", "^w");
        config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap()
            .bindings
            .push(binding);
        let script = super::generate_ahk_script(&config, 1);
        assert!(super::is_mouse_or_spatial_trigger("X1+R"));
        assert_eq!(super::trigger_to_ahk_name("X1+R"), "RButton+XButton1");
        assert!(script.contains("\"RButton+XButton1\""));
        assert!(!script.contains("*X1+R::"));
        assert!(script.contains("SetMouseTriggers(["));
    }
    use super::*;
    use crate::config::{default_app_config, Action, Binding, Gesture};

    fn keyboard_binding(id: &str, trigger: &str, action_type: &str, value: &str) -> Binding {
        Binding {
            id: id.into(),
            enabled: true,
            gesture: Gesture {
                id: format!("key-{id}"),
                name: trigger.into(),
                trigger: trigger.into(),
                steps: vec![],
            },
            action: Action {
                id: format!("action-{id}"),
                name: action_type.into(),
                action_type: action_type.into(),
                value: value.into(),
            },
        }
    }

    #[test]
    fn test_default_key_remaps_not_emitted_when_disabled() {
        let mut cfg = default_app_config();
        for target in &mut cfg.targets {
            target
                .bindings
                .retain(|binding| binding.id != "g-lctrl-2x-popup-menu");
        }
        let script = generate_ahk_script(&cfg, 1);
        assert!(!script.contains("Context-sensitive keyboard rules"));
        assert!(!script.contains("#InputLevel 1"));
    }

    #[test]
    fn test_osd_settings_are_emitted() {
        let mut cfg = default_app_config();
        cfg.engine.osd_duration_ms = 1500;
        cfg.engine.osd_font_size_px = 25;
        cfg.engine.osd_opacity_pct = 60;
        let script = generate_ahk_script(&cfg, 1);

        assert!(script.contains("global gOsdDurationMs := 1500"));
        assert!(script.contains("global gOsdFontSizePx := 25"));
        assert!(script.contains("global gOsdOpacityPct := 60"));
        assert!(script.contains("global gOsdUnknownGestureLabel := \"未知手勢\""));

        cfg.language = "en".into();
        cfg.engine.osd_duration_ms = 0;
        let script = generate_ahk_script(&cfg, 2);

        assert!(script.contains("global gOsdDurationMs := 0"));
        assert!(script.contains("global gOsdUnknownGestureLabel := \"Unknown Gesture\""));
    }

    #[test]
    fn test_target_bindings_with_keyboard_triggers_emitted_when_enabled() {
        let mut cfg = default_app_config();
        if let Some(gt) = cfg.targets.iter_mut().find(|t| t.kind == "global") {
            gt.bindings
                .push(keyboard_binding("insert", "Insert", "noop", ""));
            gt.bindings
                .push(keyboard_binding("lalt", "LAlt", "remap", "LWin"));
            gt.bindings
                .push(keyboard_binding("lwin", "LWin", "remap", "LAlt"));
        }
        let script = generate_ahk_script(&cfg, 2);
        assert!(script.contains("#InputLevel 1"));
        assert!(script.contains("*Insert::return"));
        assert!(script.contains("*LAlt::GeneratedRemapKeyDown(\"LAlt\", \"LWin\")"));
        assert!(script.contains("*LAlt up::GeneratedRemapKeyUp(\"LAlt\")"));
        assert!(script.contains("*LWin::GeneratedRemapKeyDown(\"LWin\", \"LAlt\")"));
        assert!(script.contains("*LWin up::GeneratedRemapKeyUp(\"LWin\")"));
        let global_section = script
            .split("\n#HotIf\n")
            .nth(1)
            .expect("global HotIf section should exist");
        assert!(!global_section.contains("~*LAlt up::"));
        assert!(!global_section.contains("~*LWin up::"));
        assert!(!script.contains("~*Insert up::"));

        let dispatcher_start = script
            .find("GeneratedDispatchGestureAction(trigger")
            .expect("gesture dispatcher should be generated");
        let dispatcher_end = script[dispatcher_start..]
            .find("; Action Name Query")
            .map(|position| position + dispatcher_start)
            .expect("gesture dispatcher should have an end marker");
        assert!(!script[dispatcher_start..dispatcher_end]
            .contains("GestureTriggerMatches(trigger, \"Insert\")"));
    }

    #[test]
    fn test_scoped_hotkeys_emit_disabled_group_then_group_then_global() {
        let mut cfg = default_app_config();
        if let Some(group) = cfg.targets.iter_mut().find(|t| t.kind == "group") {
            group.bindings.push(keyboard_binding(
                "group-insert",
                "Insert",
                "keys",
                "{Insert}",
            ));
        }
        if let Some(global) = cfg.targets.iter_mut().find(|t| t.kind == "global") {
            global
                .bindings
                .retain(|binding| binding.id != "g-lctrl-2x-popup-menu");
            global
                .bindings
                .push(keyboard_binding("global-insert", "Insert", "noop", ""));
        }

        let script = generate_ahk_script(&cfg, 3);
        let disabled_pos = script
            .find("#HotIf WinActive(\"ahk_group GeneratedDisabledApps\")")
            .expect("disabled variant should be generated");
        let group_pos = script
            .find("#HotIf WinActive(\"ahk_group GeneratedKeyboardGroup0\")")
            .expect("group variant should be generated");
        let global_pos = script[group_pos..]
            .find("#HotIf\n*Insert::return")
            .map(|position| position + group_pos)
            .expect("global fallback should be generated");

        assert!(disabled_pos < group_pos);
        assert!(group_pos < global_pos);
        assert!(script.contains("~*Insert::return"));
        assert!(script.contains("*Insert::GeneratedSendKeys(\"{Insert}\")"));
    }

    #[test]
    fn test_generated_key_commands_use_synthetic_input_isolation() {
        let mut cfg = default_app_config();
        if let Some(global) = cfg.targets.iter_mut().find(|t| t.kind == "global") {
            global
                .bindings
                .push(keyboard_binding("alt-tab", "LAlt", "keys", "!{Tab}"));
        }

        let script = generate_ahk_script(&cfg, 4);
        assert!(script.contains("#InputLevel 1"));
        assert!(script.contains("previousLevel := SendLevel(0)"));
        assert!(script.contains("*LAlt::GeneratedSendKeys(\"!{Tab}\")"));
        assert!(!script.contains("*LAlt::Send("));
    }

    #[test]
    fn test_rule_binding_takes_precedence_over_legacy_remap() {
        let mut cfg = default_app_config();
        if let Some(global) = cfg.targets.iter_mut().find(|t| t.kind == "global") {
            global
                .bindings
                .push(keyboard_binding("lalt-rule", "LAlt", "remap", "LWin"));
        }
        if let Some(legacy) = cfg
            .key_remaps
            .iter_mut()
            .find(|remap| remap.src_key == "LAlt")
        {
            legacy.enabled = true;
            legacy.dst_key = "LCtrl".into();
        }

        let script = generate_ahk_script(&cfg, 5);
        assert_eq!(script.matches("*LAlt::GeneratedRemapKeyDown").count(), 1);
        assert!(script.contains("*LAlt::GeneratedRemapKeyDown(\"LAlt\", \"LWin\")"));
        assert!(!script.contains("\"LAlt\", \"LCtrl\""));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_generated_keyboard_script_passes_ahk_validation() {
        use std::fs;
        use std::process::Command;
        use std::time::{SystemTime, UNIX_EPOCH};

        let mut cfg = default_app_config();
        for target in cfg
            .targets
            .iter_mut()
            .filter(|target| target.kind == "global")
        {
            for key in ["-", "=", "[", "]", "\\", ";", "'", ",", ".", "/"] {
                for prefix in ["", "^+"] {
                    let trigger = format!("{prefix}{key}");
                    target
                        .bindings
                        .push(keyboard_binding(&trigger, &trigger, "noop", ""));
                }
            }
        }
        if let Some(group) = cfg.targets.iter_mut().find(|t| t.kind == "group") {
            group.bindings.push(keyboard_binding(
                "group-insert",
                "Insert",
                "keys",
                "{Insert}",
            ));
        }
        if let Some(global) = cfg.targets.iter_mut().find(|t| t.kind == "global") {
            global
                .bindings
                .push(keyboard_binding("lalt", "LAlt", "remap", "LWin"));
            global
                .bindings
                .push(keyboard_binding("lwin", "LWin", "remap", "LAlt"));
            global.bindings.push(keyboard_binding(
                "lctrl-2x",
                "LCtrl*2",
                "ahk",
                "MsgBox('Hello', 'Conductor', 'AlwaysOnTop')",
            ));
            global.bindings.push(keyboard_binding(
                "esc-2x",
                "Esc*2",
                "keys",
                "!{F4}",
            ));
            global.bindings.push(keyboard_binding(
                "f12-2x",
                "F12*2",
                "keys",
                "^c",
            ));
        }

        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!(
            "conductor-keyboard-test-{}-{timestamp}",
            std::process::id()
        ));
        fs::create_dir_all(&temp_dir).expect("temporary directory should be created");

        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let repo_dir = manifest_dir
            .parent()
            .expect("Tauri manifest should have a repository parent");
        fs::copy(
            repo_dir.join("engine/GestureEngine.ahk"),
            temp_dir.join("GestureEngine.ahk"),
        )
        .expect("gesture engine should be copied");
        let script_path = temp_dir.join("ActiveGestures.ahk");
        fs::write(&script_path, generate_ahk_script(&cfg, 6))
            .expect("generated script should be written");

        let output = Command::new(repo_dir.join("vendor/autohotkey/AutoHotkey64.exe"))
            .current_dir(&temp_dir)
            .arg("/ErrorStdOut")
            .arg("/validate")
            .arg(&script_path)
            .output()
            .expect("AutoHotkey validator should run");
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);

        let runtime_test_path = temp_dir.join("RunDoubleTapCheck.ahk");
        fs::write(
            &runtime_test_path,
            "#Requires AutoHotkey v2.0\nSetTimer(() => (GeneratedCheckDoubleTap(\"LCtrl\"), ExitApp(0)), -10)\n#Include \"ActiveGestures.ahk\"\n",
        )
        .expect("runtime check script should be written");
        let runtime_out = Command::new(repo_dir.join("vendor/autohotkey/AutoHotkey64.exe"))
            .current_dir(&temp_dir)
            .arg("/ErrorStdOut")
            .arg(&runtime_test_path)
            .output()
            .expect("AutoHotkey runtime check should run");
        let runtime_stdout = String::from_utf8_lossy(&runtime_out.stdout);
        let runtime_stderr = String::from_utf8_lossy(&runtime_out.stderr);
        let _ = fs::remove_dir_all(&temp_dir);

        assert!(
            output.status.success() && stdout.trim().is_empty() && stderr.trim().is_empty(),
            "generated AHK validation failed:\nstdout: {stdout}\nstderr: {stderr}"
        );
        assert!(
            runtime_out.status.success()
                && runtime_stdout.trim().is_empty()
                && runtime_stderr.trim().is_empty(),
            "generated AHK double-tap runtime check failed:\nstdout: {runtime_stdout}\nstderr: {runtime_stderr}"
        );
    }

    #[test]
    fn ahk_quote_uses_ahk_v2_escape_sequences() {
        assert_eq!(ahk_quote("a\"b`c\r\nd"), "a`\"b``c`r`nd");
    }

    #[test]
    fn disabled_apps_pass_through_remap_key_up_events() {
        let mut cfg = default_app_config();
        let global = cfg
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .expect("global target should exist");
        global
            .bindings
            .retain(|binding| binding.id != "g-lctrl-2x-popup-menu");
        global.bindings.push(Binding {
            id: "remap-lalt".to_string(),
            enabled: true,
            gesture: Gesture {
                id: "g-lalt".to_string(),
                name: String::new(),
                trigger: "LAlt".to_string(),
                steps: vec![],
            },
            action: Action {
                id: "a-lwin".to_string(),
                name: "Remap LWin".to_string(),
                action_type: "remap".to_string(),
                value: "LWin".to_string(),
            },
        });

        let script = generate_ahk_script(&cfg, 7);
        let disabled_idx = script
            .find("#HotIf WinActive(\"ahk_group GeneratedDisabledApps\")")
            .expect("disabled apps HotIf block should exist");
        let disabled_section = &script[disabled_idx..];
        let next_hotif = disabled_section[6..]
            .find("#HotIf")
            .map(|offset| offset + 6)
            .unwrap_or(disabled_section.len());
        let disabled_block = &disabled_section[..next_hotif];

        assert!(disabled_block.contains("~*LAlt::return\n"));
        assert!(disabled_block.contains("~*LAlt up::GeneratedRemapKeyUp(\"LAlt\")\n"));
    }

    #[test]
    fn popup_menu_emits_nested_menus_accelerators_and_disabled_empty_submenu() {
        let mut cfg = default_app_config();
        cfg.popup_menus = vec![crate::config::PopupMenu {
            id: "menu-demo".into(),
            name: "Demo".into(),
            items: vec![
                PopupMenuItem::Submenu {
                    id: "sub-1".into(),
                    label: "A & B".into(),
                    items: vec![],
                },
                PopupMenuItem::Separator {
                    id: "sep-1".into(),
                },
                PopupMenuItem::Command {
                    id: "cmd-1".into(),
                    label: None,
                    action: Action {
                        id: "act-copy".into(),
                        name: "Copy".into(),
                        action_type: "keys".into(),
                        value: "^c".into(),
                    },
                },
                PopupMenuItem::Command {
                    id: "cmd-2".into(),
                    label: Some("Custom Paste".into()),
                    action: Action {
                        id: "act-paste".into(),
                        name: "Paste".into(),
                        action_type: "keys".into(),
                        value: "^v".into(),
                    },
                },
            ],
        }];
        cfg.targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap()
            .bindings
            .push(keyboard_binding("open-menu", "R*2", "menu", "menu-demo"));

        let script = generate_ahk_script(&cfg, 10);
        assert!(script.contains("GeneratedPasteText(text)"));
        assert!(script.contains("GeneratedShowPopupMenu(\"menu-demo\")"));
        assert!(script.contains("GeneratedRemoveMenuCheckMargin(m)"));
        assert!(script.contains("GeneratedRemoveMenuCheckMargin(sub_1)"));
        assert!(script.contains("DllCall(\"User32\\EndMenu\")"));
        assert!(script.contains("sub_1.Add(\"(空白)\", (*) => \"\")"));
        assert!(script.contains("sub_1.Disable(\"(空白)\")"));
        assert!(script.contains("m.Add(\" &1. A && B\", sub_1)"));
        assert!(script.contains("m.Add()\n"));
        assert!(script.contains("m.Add(\" &2. 複製\", GeneratedPopupAction_1)"));
        assert!(script.contains("m.Add(\" &3. Custom Paste\", GeneratedPopupAction_2)"));
    }

    #[test]
    fn double_tap_hotkeys_are_emitted_only_when_enabled() {
        let mut cfg = default_app_config();
        let global = cfg
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .expect("global target should exist");
        global
            .bindings
            .retain(|binding| binding.id != "g-lctrl-2x-popup-menu");
        global.bindings.push(Binding {
            id: "double-lctrl".to_string(),
            enabled: false,
            gesture: Gesture {
                id: "key-lctrl-2x".to_string(),
                name: String::new(),
                trigger: "LCtrl*2".to_string(),
                steps: vec![],
            },
            action: Action {
                id: "act-hello".to_string(),
                name: "Show Hello Dialog".to_string(),
                action_type: "ahk".to_string(),
                value: "MsgBox('Hello', 'Conductor', 'AlwaysOnTop')".to_string(),
            },
        });

        let disabled_script = generate_ahk_script(&cfg, 8);
        assert!(!disabled_script.contains("LCtrl up::"));
        assert!(!disabled_script.contains("GeneratedCheckDoubleTap(\"LCtrl\")"));

        cfg.targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap()
            .bindings
            .iter_mut()
            .find(|binding| binding.id == "double-lctrl")
            .unwrap()
            .enabled = true;

        let enabled_script = generate_ahk_script(&cfg, 9);
        assert!(enabled_script.contains("global gDoubleTapMs := 300\n"));
        assert!(enabled_script.contains("~*LCtrl up::return\n"));
        assert!(enabled_script.contains("~*LCtrl up::\n{"));
        assert!(enabled_script.contains("if !GeneratedCheckDoubleTap(\"LCtrl\")"));
        assert!(enabled_script.contains("MsgBox('Hello', 'Conductor', 'AlwaysOnTop')"));
    }
}
