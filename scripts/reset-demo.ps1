param([string] $Python, [switch] $Stage07)
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
if ($Python -and $Stage07) { throw 'Specify either -Python or -Stage07.' }
if ($Python) {
    & $Python (Join-Path $PSScriptRoot 'seed_demo.py') --reset-demo
} else {
    $Deploy = Join-Path $Repo 'deploy'
    $Compose = @('-f', (Join-Path $Deploy 'docker-compose.dev.yml'))
    $EnvFile = Join-Path $Deploy '.env'
    if ($Stage07) {
        $Compose += @('-p', 'famwell-stage07', '-f', (Join-Path $Deploy 'docker-compose.stage07.yml'))
        $EnvFile = Join-Path $Deploy '.env.stage07'
    }
    & docker compose --env-file $EnvFile @Compose exec -T backend python /workspace/scripts/seed_demo.py --reset-demo
}
exit $LASTEXITCODE
