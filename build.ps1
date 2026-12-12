# build.ps1 - Clean isolated Lively Wallpaper stage ZIP packager (ASCII only)
param(
    [switch]$PackageZip,
    [string]$StageVersion = ""
)

$ErrorActionPreference = "Stop"
Push-Location -Path $PSScriptRoot
try {

Add-Type -AssemblyName System.IO.Compression.FileSystem

function Audit-ReleaseZip {
    param(
        [string]$ZipPath,
        [string[]]$RequiredEntries,
        [string[]]$ForbiddenSubstrings
    )
    $zip = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        $entries = $zip.Entries | ForEach-Object { $_.FullName -replace '\\', '/' }
        foreach ($req in $RequiredEntries) {
            if ($entries -notcontains $req) {
                throw "ZIP missing required entry '$req': $ZipPath"
            }
        }
        foreach ($entry in $entries) {
            foreach ($bad in $ForbiddenSubstrings) {
                if ($entry.Contains($bad)) {
                    throw "Forbidden dev/temp entry '$entry' found inside release ZIP: $ZipPath"
                }
            }
        }
        $sizeKB = [math]::Round((Get-Item $ZipPath).Length / 1KB, 1)
        Write-Host "PACKAGED CLEAN RELEASE ZIP: $ZipPath ($($entries.Count) entries, $sizeKB KB)"
    } finally {
        $zip.Dispose()
    }
}

function Resolve-StageVersion {
    param(
        [string]$ManifestPath,
        [string]$OverrideVersion
    )
    $stageInfo = Get-Content -Path $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($stageInfo.FileName -ne "index.html") { throw "$ManifestPath FileName must be 'index.html', got '$($stageInfo.FileName)'" }
    if ($stageInfo.Arguments -ne "--audio") { throw "$ManifestPath Arguments must be '--audio', got '$($stageInfo.Arguments)'" }
    if ($OverrideVersion) {
        if (-not $stageInfo.AppVersion.StartsWith($OverrideVersion)) {
            throw "Version mismatch in ${ManifestPath}: '$($stageInfo.AppVersion)' does not start with '$OverrideVersion'"
        }
        return $OverrideVersion
    }
    $parts = ($stageInfo.AppVersion -split '\.')
    if ($parts.Count -lt 3) {
        throw "Unexpected AppVersion format in ${ManifestPath}: '$($stageInfo.AppVersion)'"
    }
    return "$($parts[0]).$($parts[1]).$($parts[2])"
}

function Package-Stage {
    param(
        [string]$CategoryDir,
        [string]$Name,
        [string]$ZipPrefix,
        [string]$Version,
        [string]$ReleasesDir
    )
    $stageSrc = Join-Path $PSScriptRoot (Join-Path $CategoryDir $Name)
    $manifestPath = Join-Path $stageSrc "LivelyInfo.json"
    $indexPath = Join-Path $stageSrc "index.html"
    $previewPath = Join-Path $stageSrc "assets\preview.png"
    $licensePath = Join-Path $PSScriptRoot "LICENSE"

    foreach ($reqFile in @($manifestPath, $indexPath, $previewPath)) {
        if (-not (Test-Path $reqFile)) { throw "Missing stage runtime file: $reqFile" }
    }

    $resolvedVer = Resolve-StageVersion -ManifestPath $manifestPath -OverrideVersion $Version
    $zipPath = Join-Path $ReleasesDir "${ZipPrefix}_v${resolvedVer}.zip"
    Remove-Item -Force $zipPath -ErrorAction SilentlyContinue

    $stageDir = Join-Path $PSScriptRoot "build\_stage_${CategoryDir}_${Name}"
    if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
    New-Item -ItemType Directory -Path (Join-Path $stageDir "assets") -Force | Out-Null

    Copy-Item -Force $manifestPath (Join-Path $stageDir "LivelyInfo.json")
    Copy-Item -Force $indexPath (Join-Path $stageDir "index.html")
    Copy-Item -Force $previewPath (Join-Path $stageDir "assets\preview.png")
    if (Test-Path $licensePath) {
        Copy-Item -Force $licensePath (Join-Path $stageDir "LICENSE")
    }

    Compress-Archive -Path "$stageDir\*" -DestinationPath $zipPath -CompressionLevel Optimal -Force
    Audit-ReleaseZip -ZipPath $zipPath `
        -RequiredEntries @("LivelyInfo.json", "index.html", "assets/preview.png") `
        -ForbiddenSubstrings @("tests/", "docs/", "releases/", "stages/", "special/", "build/", "scratch/", ".git/", "node_modules/", ".log", ".bak", ".tmp")
}

$releasesDir = Join-Path $PSScriptRoot "releases"
New-Item -ItemType Directory -Path $releasesDir -Force | Out-Null

Write-Host "== [1/2] Package & audit 4 universal OLED audio stages =="
Package-Stage -CategoryDir "stages" -Name "illit" -ZipPrefix "Lively_ILLIT_Logo_Stage" -Version $StageVersion -ReleasesDir $releasesDir
Package-Stage -CategoryDir "stages" -Name "babymonster_bm" -ZipPrefix "Lively_BABYMONSTER_BM_Stage" -Version $StageVersion -ReleasesDir $releasesDir
Package-Stage -CategoryDir "stages" -Name "babymonster_full" -ZipPrefix "Lively_BABYMONSTER_Full_Stage" -Version $StageVersion -ReleasesDir $releasesDir
Package-Stage -CategoryDir "stages" -Name "rainbow_lattice" -ZipPrefix "Lively_Rainbow_Lattice_Stage" -Version $StageVersion -ReleasesDir $releasesDir

Write-Host "== [2/2] Package & audit special scripted stage =="
Package-Stage -CategoryDir "special" -Name "babymonster_full_choom" -ZipPrefix "Lively_BABYMONSTER_Full_CHOOM_Special" -Version $StageVersion -ReleasesDir $releasesDir

Remove-Item -Recurse -Force (Join-Path $PSScriptRoot "build") -ErrorAction SilentlyContinue

} finally {
    Pop-Location
}
