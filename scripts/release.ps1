#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version,
    [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "portable-layout.ps1")

$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$versionFiles = @(
    "package.json",
    "package-lock.json",
    "src-tauri/tauri.conf.json",
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock"
)

function Invoke-ReleaseGit {
    & git -C $projectRoot @args
    if ($LASTEXITCODE -ne 0) { throw ("git {0} failed." -f ($args -join " ")) }
}

function Set-ManifestVersion([string]$RelativePath, [string]$Pattern) {
    $path = Join-Path $projectRoot $RelativePath
    $source = [IO.File]::ReadAllText($path)
    if ([regex]::Matches($source, $Pattern).Count -ne 1) {
        throw "Could not identify one Conductor version in $RelativePath."
    }
    $updated = [regex]::Replace($source, $Pattern, ('${1}' + $Version + '${2}'))
    [IO.File]::WriteAllText($path, $updated, [Text.UTF8Encoding]::new($false))
}

$branch = Invoke-ReleaseGit branch --show-current
if (-not $branch -or $branch -eq "main") {
    throw "Run the release script on a dedicated branch."
}
if (Invoke-ReleaseGit status --porcelain) {
    throw "Working tree is not clean. Commit or stash changes before releasing."
}
if (Invoke-ReleaseGit tag --list "v$Version") {
    throw "Tag v$Version already exists."
}
$package = Get-Content -LiteralPath (Join-Path $projectRoot "package.json") -Raw | ConvertFrom-Json
if ($package.version -eq $Version) {
    throw "Version $Version is already configured. Use npm run package:portable to rebuild its ZIP."
}

Push-Location -LiteralPath $projectRoot
try {
    & npm.cmd version $Version --no-git-tag-version --ignore-scripts
    if ($LASTEXITCODE -ne 0) { throw "Failed to update package.json and package-lock.json." }

    Set-ManifestVersion "src-tauri/tauri.conf.json" '(?m)^([ \t]*"version"\s*:\s*")[^"]+(")'
    Set-ManifestVersion "src-tauri/Cargo.toml" '(\[package\]\r?\nname = "conductor"\r?\nversion = ")[^"]+(")'
    Set-ManifestVersion "src-tauri/Cargo.lock" '(\[\[package\]\]\r?\nname = "conductor"\r?\nversion = ")[^"]+(")'

    if (-not $SkipVerify) {
        & npm.cmd run verify
        if ($LASTEXITCODE -ne 0) { throw "The verify gate failed." }
    }
    Build-PortableExecutable $projectRoot
    & (Join-Path $PSScriptRoot "package-portable.ps1") -SkipBuild

    Invoke-ReleaseGit add -- @versionFiles
    if (Invoke-ReleaseGit diff --name-only) {
        throw "The release build left unexpected unstaged changes."
    }
    Invoke-ReleaseGit commit -m "chore(release): bump version to $Version"
    if (Invoke-ReleaseGit status --porcelain) {
        throw "The release commit left unexpected working tree changes."
    }
    Invoke-ReleaseGit tag -a "v$Version" -m "Release v$Version"
    Write-Output "Release v$Version complete."
} finally {
    Pop-Location
}
