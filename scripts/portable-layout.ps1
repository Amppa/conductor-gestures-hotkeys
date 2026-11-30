$portableEngineRelativePath = "resources\engine\GestureEngine.ahk"
$portableAhkRelativePath = "resources\vendor\autohotkey\AutoHotkey64.exe"

function Build-PortableExecutable([string]$ProjectRoot) {
    Push-Location -LiteralPath $ProjectRoot
    try {
        & npm.cmd run tauri -- build --no-bundle
        if ($LASTEXITCODE -ne 0) { throw "Conductor build failed." }
    } finally {
        Pop-Location
    }
}

function Copy-PortableEngine([string]$ProjectRoot, [string]$Destination) {
    $engine = Join-Path $Destination $portableEngineRelativePath
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $engine) | Out-Null
    Copy-Item -LiteralPath (Join-Path $ProjectRoot "engine\GestureEngine.ahk") -Destination $engine -Force
}

function Assert-WindowsX64Executable([string]$Path) {
    $reader = New-Object IO.BinaryReader ([IO.File]::OpenRead($Path))
    try {
        if ($reader.ReadUInt16() -ne 0x5A4D) { throw "Invalid Windows executable: $Path" }
        $reader.BaseStream.Position = 0x3C
        $reader.BaseStream.Position = $reader.ReadUInt32()
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {
            throw "Expected an x64 Windows executable: $Path"
        }
    } finally {
        $reader.Dispose()
    }
}

function New-PortableLayout([string]$ProjectRoot, [string]$Destination) {
    $executable = Join-Path $ProjectRoot "src-tauri\target\release\conductor.exe"
    $autoHotkey = Join-Path $ProjectRoot "vendor\autohotkey\AutoHotkey64.exe"
    Assert-WindowsX64Executable $executable
    Assert-WindowsX64Executable $autoHotkey

    $ahkDestination = Join-Path $Destination $portableAhkRelativePath
    $ahkDirectory = Split-Path -Parent $ahkDestination
    New-Item -ItemType Directory -Path $ahkDirectory -Force | Out-Null
    New-Item -ItemType File -Path (Join-Path $Destination "portable.flag") | Out-Null
    Copy-Item -LiteralPath $executable -Destination (Join-Path $Destination "Conductor.exe")
    Copy-Item -LiteralPath $autoHotkey -Destination $ahkDestination
    Copy-Item -LiteralPath (Join-Path $ProjectRoot "vendor\autohotkey\license.txt") -Destination $ahkDirectory
    Copy-Item -LiteralPath (Join-Path $ProjectRoot "docs\PORTABLE.md") -Destination (Join-Path $Destination "README.md")
    Copy-PortableEngine $ProjectRoot $Destination
}

function Remove-PortableScratchDirectory([string]$Path, [string]$Parent, [string]$NamePattern) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $parentPath = (Resolve-Path -LiteralPath $Parent).Path
    $directory = Get-Item -LiteralPath $Path -Force
    if (-not $directory.PSIsContainer -or $directory.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or
        $directory.Parent.FullName -ne $parentPath -or $directory.Name -notmatch $NamePattern) {
        throw "Refusing to remove unexpected portable directory: $Path"
    }
    Remove-Item -LiteralPath $directory.FullName -Recurse -Force
}
