#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$ConfigPath,
    [switch]$EnableStartup,
    [switch]$EngineOnly
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "portable-layout.ps1")

$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$releaseDirectory = New-Item -ItemType Directory -Force -Path (Join-Path $root "release")
if ($releaseDirectory.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw "The release directory must be a regular directory."
}
$release = $releaseDirectory.FullName
$portable = Join-Path $release "Conductor-portable"
$exe = Join-Path $portable "Conductor.exe"
$data = Join-Path $portable "data"
$activeScript = Join-Path $data "runtime\ActiveGestures.ahk"
$bundledAhk = Join-Path $portable $portableAhkRelativePath

function Get-PortableAppProcess {
    Get-CimInstance Win32_Process -Filter "Name='Conductor.exe'" |
        Where-Object { $_.ExecutablePath -eq $exe }
}

function Get-PortableEngineProcess {
    $scriptArgument = '(?:^|\s)"?' + [regex]::Escape($activeScript) + '"?\s*$'
    Get-CimInstance Win32_Process -Filter "Name='AutoHotkey64.exe'" |
        Where-Object { $_.CommandLine -match $scriptArgument }
}

function Stop-PortableProcess($Process) {
    $handle = Get-Process -Id $Process.ProcessId -ErrorAction SilentlyContinue
    if ($handle) {
        $handle.Kill()
        if (-not $handle.WaitForExit(5000)) {
            throw "Process $($Process.ProcessId) did not exit."
        }
    }
}

function Stop-PortableProcesses {
    Get-PortableAppProcess | ForEach-Object { Stop-PortableProcess $_ }
    Get-PortableEngineProcess | ForEach-Object { Stop-PortableProcess $_ }
}

function Wait-PortableStartup([System.Diagnostics.Process]$App) {
    $deadline = (Get-Date).AddSeconds(30)
    $engineId = $null
    while ((Get-Date) -lt $deadline) {
        if ($App.HasExited) { throw "Conductor exited during startup." }
        $engine = Get-PortableEngineProcess | Where-Object {
            $_.ExecutablePath -eq $bundledAhk -and $_.ParentProcessId -eq $App.Id
        } | Select-Object -First 1
        if ($engine -and $engine.ProcessId -eq $engineId) { return }
        $engineId = $engine.ProcessId
        Start-Sleep -Milliseconds 500
    }
    throw "Conductor did not start its bundled AutoHotkey engine."
}

if ($ConfigPath) {
    $ConfigPath = (Resolve-Path -LiteralPath $ConfigPath).Path
    if (-not (Test-Path -LiteralPath $ConfigPath -PathType Leaf)) {
        throw "ConfigPath must point to a file."
    }
}
if ((Test-Path -LiteralPath $portable) -and
    (-not (Test-Path -LiteralPath (Join-Path $portable "portable.flag") -PathType Leaf) -or
     (Get-Item -LiteralPath $portable).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint))) {
    throw "The existing portable directory must be a regular directory with portable.flag."
}
if (Test-Path -LiteralPath $data) {
    $dataItem = Get-Item -LiteralPath $data -Force
    if (-not $dataItem.PSIsContainer -or $dataItem.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw "The existing data directory must be a regular directory."
    }
}

if ($EngineOnly) {
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
        throw "Portable executable not found at $exe. Run a full rebuild first."
    }
    $engineSource = Join-Path $root "engine\GestureEngine.ahk"
    if (-not (Test-Path -LiteralPath $engineSource -PathType Leaf)) {
        throw "Engine script not found at $engineSource."
    }
} else {
    $runId = [guid]::NewGuid().ToString("N")
    $stage = Join-Path $release "staging-$runId"
    $candidate = Join-Path $stage "Conductor-portable"
    $backup = Join-Path $release "previous-$runId"
    Build-PortableExecutable $root
    New-PortableLayout $root $candidate
}

$wasRunning = [bool](@(Get-PortableAppProcess).Count -or @(Get-PortableEngineProcess).Count)
$previousMoved = $false
$candidateInstalled = $false
try {
    Stop-PortableProcesses
    if ($EngineOnly) {
        Copy-PortableEngine $root $portable
        $runtime = Join-Path $data "runtime"
        if (Test-Path -LiteralPath $runtime -PathType Container) {
            Copy-Item -LiteralPath $engineSource -Destination (Join-Path $runtime "GestureEngine.ahk") -Force
        }
        if ($ConfigPath) {
            New-Item -ItemType Directory -Force -Path $data | Out-Null
            Copy-Item -LiteralPath $ConfigPath -Destination (Join-Path $data "config.json") -Force
        }
        Start-Process -FilePath $exe -WorkingDirectory $portable
    } else {
        $candidateData = Join-Path $candidate "data"
        if (Test-Path -LiteralPath $data -PathType Container) {
            New-Item -ItemType Directory -Force -Path $candidateData | Out-Null
            Get-ChildItem -LiteralPath $data -Force | ForEach-Object {
                Copy-Item -LiteralPath $_.FullName -Destination $candidateData -Recurse -Force
            }
        }
        if ($ConfigPath) {
            New-Item -ItemType Directory -Force -Path $candidateData | Out-Null
            Copy-Item -LiteralPath $ConfigPath -Destination (Join-Path $candidateData "config.json") -Force
        }
        if (Test-Path -LiteralPath $portable) {
            Move-Item -LiteralPath $portable -Destination $backup
            $previousMoved = $true
        }
        Move-Item -LiteralPath $candidate -Destination $portable
        $candidateInstalled = $true
        $startedApp = Start-Process -FilePath $exe -WorkingDirectory $portable -PassThru
        Wait-PortableStartup $startedApp
    }
} catch {
    $updateError = $_
    try {
        if ($candidateInstalled) {
            Stop-PortableProcesses
            Move-Item -LiteralPath $portable -Destination $candidate
        }
        if ($previousMoved) {
            Move-Item -LiteralPath $backup -Destination $portable
        }
        if ($wasRunning -and (Test-Path -LiteralPath $exe -PathType Leaf) -and -not (Get-PortableAppProcess)) {
            Start-Process -FilePath $exe -WorkingDirectory $portable
        }
    } catch {
        throw ("Portable update failed: {0} Rollback failed: {1}" -f $updateError, $_)
    }
    throw $updateError
}

if (-not $EngineOnly) {
    Remove-PortableScratchDirectory $stage $release '^staging-[0-9a-f]{32}$'
    Remove-PortableScratchDirectory $backup $release '^previous-[0-9a-f]{32}$'
}

if ($EnableStartup) {
    $startup = [Environment]::GetFolderPath("Startup")
    $shortcutPath = Join-Path $startup "Conductor Portable.lnk"
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $exe
    $shortcut.WorkingDirectory = $portable
    $shortcut.Save()
}
