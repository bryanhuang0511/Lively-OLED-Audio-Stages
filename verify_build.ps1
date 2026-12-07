# verify_build.ps1 - Automated stage audit, Edge smoke tests, and 5-ZIP integrity verification (ASCII only)
param(
    [string]$StageVersion = "1.0.0"
)

$ErrorActionPreference = "Stop"
Push-Location -Path $PSScriptRoot
try {

Add-Type -AssemblyName System.IO.Compression.FileSystem

function Assert-ZipIntegrity {
    param(
        [string]$ArchivePath,
        [string[]]$RequiredEntries,
        [string[]]$ForbiddenSubstrings
    )
    if (-not (Test-Path $ArchivePath)) {
        throw "Packaged ZIP not found at $ArchivePath. Run .\build.ps1 -PackageZip -StageVersion $StageVersion first."
    }
    $zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path $ArchivePath).Path)
    try {
        $entries = $zip.Entries | ForEach-Object { $_.FullName -replace '\\', '/' }
        foreach ($req in $RequiredEntries) {
            if ($entries -notcontains $req) {
                throw "Required runtime file '$req' missing from ZIP: $ArchivePath"
            }
        }
        foreach ($entry in $entries) {
            foreach ($bad in $ForbiddenSubstrings) {
                if ($entry.Contains($bad)) {
                    throw "Forbidden dev/temp entry '$entry' inside ZIP: $ArchivePath"
                }
            }
        }
        Write-Host "ZIP verification OK: $ArchivePath ($($entries.Count) entries)"
    } finally {
        $zip.Dispose()
    }
}

Write-Host "== [1/4] Verify all 5 stage manifests =="
$stageTargets = @(
    @{ Category = "stages"; Name = "illit" },
    @{ Category = "stages"; Name = "babymonster_bm" },
    @{ Category = "stages"; Name = "babymonster_full" },
    @{ Category = "stages"; Name = "rainbow_lattice_gpu" },
    @{ Category = "special"; Name = "babymonster_full_choom" }
)
foreach ($target in $stageTargets) {
    $cat = $target.Category
    $name = $target.Name
    $stageInfo = Get-Content -Path (Join-Path $PSScriptRoot "$cat\$name\LivelyInfo.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $stageInfo.AppVersion.StartsWith($StageVersion)) {
        throw "$cat/$name/LivelyInfo.json AppVersion '$($stageInfo.AppVersion)' does not match '$StageVersion'"
    }
    if ($stageInfo.Arguments -ne "--audio") {
        throw "$cat/$name/LivelyInfo.json Arguments unexpected: '$($stageInfo.Arguments)'"
    }
}
Write-Host "All 5 stage manifest versions OK (StageVersion=$StageVersion)"

Write-Host "== [2/4] Run Headless Edge smoke tests for 3 Logo Stages + Rainbow Lattice GPU =="
& node "tests\test_logo_stages.js"
if ($LASTEXITCODE -ne 0) {
    throw "Logo stages smoke test failed (exit code $LASTEXITCODE)"
}
& node "tests\test_rainbow_lattice_gpu.js"
if ($LASTEXITCODE -ne 0) {
    throw "Rainbow Lattice GPU stage smoke test failed (exit code $LASTEXITCODE)"
}

Write-Host "== [3/4] Run Headless Edge smoke test for special scripted stages =="
& node "tests\test_special_stages.js"
if ($LASTEXITCODE -ne 0) {
    throw "Special stage smoke test failed (exit code $LASTEXITCODE)"
}

Write-Host "== [4/4] Verify all 5 packaged ZIPs integrity =="
$forbidden = @("tests/", "docs/", "releases/", "stages/", "special/", "build/", "scratch/", ".git/", "node_modules/", ".log", ".bak", ".tmp")
$zipPrefixes = @(
    "Lively_ILLIT_Logo_Stage",
    "Lively_BABYMONSTER_BM_Stage",
    "Lively_BABYMONSTER_Full_Stage",
    "Lively_Rainbow_Lattice_GPU_Stage",
    "Lively_BABYMONSTER_Full_CHOOM_Special"
)
foreach ($prefix in $zipPrefixes) {
    $stageZip = Join-Path $PSScriptRoot "releases\${prefix}_v${StageVersion}.zip"
    Assert-ZipIntegrity -ArchivePath $stageZip `
        -RequiredEntries @("LivelyInfo.json", "index.html", "assets/preview.png") `
        -ForbiddenSubstrings $forbidden
}

Write-Host "ALL LIVELY OLED AUDIO STAGES VERIFICATION CHECKS PASSED"
} finally {
    Pop-Location
}
