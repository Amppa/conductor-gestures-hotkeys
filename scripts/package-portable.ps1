#Requires -Version 5.1
[CmdletBinding()]
param([switch]$SkipBuild)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "portable-layout.ps1")

$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$version = (Get-Content -LiteralPath (Join-Path $projectRoot "package.json") -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$') {
    throw "Invalid version in package.json: $version"
}
if (-not $SkipBuild) { Build-PortableExecutable $projectRoot }

$release = New-Item -ItemType Directory -Path (Join-Path $projectRoot "release") -Force
if ($release.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw "The release directory must be a regular directory."
}
$artifacts = New-Item -ItemType Directory -Path (Join-Path $release.FullName "artifacts") -Force
if ($artifacts.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw "The artifact directory must be a regular directory."
}
$archive = Join-Path $artifacts.FullName "Conductor-v$version-windows-x64-portable.zip"
$stage = Join-Path $artifacts.FullName ("staging-" + [guid]::NewGuid().ToString("N"))
$layout = Join-Path $stage "Conductor"
$stagedArchive = Join-Path $stage "Conductor.zip"

try {
    New-PortableLayout $projectRoot $layout
    Compress-Archive -LiteralPath $layout -DestinationPath $stagedArchive
    if (Test-Path -LiteralPath $archive) {
        $existing = Get-Item -LiteralPath $archive -Force
        if ($existing.PSIsContainer -or $existing.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
            throw "The existing artifact must be a regular file: $archive"
        }
        [IO.File]::Replace($stagedArchive, $archive, (Join-Path $stage "previous.zip"))
    } else {
        [IO.File]::Move($stagedArchive, $archive)
    }
} finally {
    Remove-PortableScratchDirectory $stage $artifacts.FullName '^staging-[0-9a-f]{32}$'
}

Write-Output "Created portable package: $archive"
