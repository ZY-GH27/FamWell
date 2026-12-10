param([string] $Python)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (-not $Python) {
    $venv = Join-Path $repo 'backend/.venv/Scripts/python.exe'
    $Python = if (Test-Path -LiteralPath $venv) { $venv } else { 'python' }
}
Push-Location $repo
try {
    & $Python -m pytest backend/tests @args
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & $Python scripts/generate-mocks.py --check
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
