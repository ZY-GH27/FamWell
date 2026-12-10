param([switch] $ResetDemo)
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
$Deploy = Join-Path $Repo 'deploy'
$EnvFile = Join-Path $Deploy '.env.stage07'
if (-not (Test-Path -LiteralPath $EnvFile)) {
    throw "Copy deploy/.env.stage07.example to $EnvFile and set the local credentials."
}
$ViteValues = @{VITE_API_BASE_URL = '/api/v1'; VITE_USE_MOCK = 'false'}
$SavedValues = @{}
Push-Location (Join-Path $Repo 'frontend')
try {
    foreach ($Key in $ViteValues.Keys) {
        $SavedValues[$Key] = [Environment]::GetEnvironmentVariable($Key)
        [Environment]::SetEnvironmentVariable($Key, $ViteValues[$Key])
    }
    if (-not (Test-Path -LiteralPath 'node_modules/.bin/vite')) {
        pnpm install --frozen-lockfile
        if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    }
    pnpm build
    if ($LASTEXITCODE -ne 0) { throw 'Production frontend build failed.' }
} finally {
    foreach ($Key in $SavedValues.Keys) {
        [Environment]::SetEnvironmentVariable($Key, $SavedValues[$Key])
    }
    Pop-Location
}
$Compose = @('compose', '-p', 'famwell-stage07', '--env-file', $EnvFile,
    '-f', (Join-Path $Deploy 'docker-compose.dev.yml'), '-f', (Join-Path $Deploy 'docker-compose.stage07.yml'))
& docker @Compose up -d --build --wait --wait-timeout 180
if ($LASTEXITCODE -ne 0) { throw 'Stage 7 Compose startup failed.' }
$SeedMode = if ($ResetDemo) { '--reset-demo' } else { '--init-demo' }
& docker @Compose exec -T backend python /workspace/scripts/seed_demo.py $SeedMode
if ($LASTEXITCODE -ne 0) { throw 'Demo data initialization failed.' }
& docker @Compose port web 80
exit $LASTEXITCODE
