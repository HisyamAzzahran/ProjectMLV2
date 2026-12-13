[CmdletBinding()]
param([switch]$Dev)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Web = Join-Path $Root 'apps/web'
$Log = Join-Path $Root 'logs'
$Python = Join-Path $Root '.venv/Scripts/python.exe'
$ApiUrl = 'http://127.0.0.1:8000/api/v1/health'
$WebUrl = 'http://127.0.0.1:3000'
$env:NEXT_TELEMETRY_DISABLED = '1'

function Wait-ServiceUrl([string]$Url, [System.Diagnostics.Process]$Process, [string]$ErrorLog) {
    $deadline = (Get-Date).AddSeconds(45)
    do {
        if ($null -ne $Process -and $Process.HasExited) { throw "Startup exited. Inspect $ErrorLog" }
        try {
            $reply = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
            if ($reply.StatusCode -eq 200) { return }
        } catch {
            Start-Sleep -Milliseconds 550
        }
    } until ((Get-Date) -ge $deadline)
    throw "Timed out waiting for $Url. Inspect $ErrorLog"
}

function Test-Api {
    try {
        $reply = Invoke-RestMethod -Uri $ApiUrl -TimeoutSec 2
        return $reply.status -eq 'ok' -and $null -ne $reply.completed_experiments
    } catch { return $false }
}

function Test-Web {
    try {
        $reply = Invoke-WebRequest -Uri $WebUrl -UseBasicParsing -TimeoutSec 3
        return $reply.StatusCode -eq 200 -and $reply.Content -match 'SAEWS'
    } catch { return $false }
}

if (!(Test-Path -LiteralPath $Python)) { throw 'Create .venv and install requirements.txt first. See README.md.' }
if (!(Test-Path -LiteralPath (Join-Path $Web 'node_modules/next/dist/bin/next'))) { throw 'Run npm.cmd --prefix apps/web ci first.' }
$Node = (Get-Command node.exe -ErrorAction Stop).Source
New-Item -ItemType Directory -Force -Path $Log | Out-Null

if (!(Test-Api)) {
    $apiError = Join-Path $Log 'api.stderr.log'
    $apiRunner = Start-Process -FilePath $Python -ArgumentList @('-m','uvicorn','services.api.main:app','--host','127.0.0.1','--port','8000') -WorkingDirectory $Root -RedirectStandardOutput (Join-Path $Log 'api.stdout.log') -RedirectStandardError $apiError -PassThru -WindowStyle Hidden
    Wait-ServiceUrl $ApiUrl $apiRunner $apiError
}
if (!(Test-Web)) {
    $webError = Join-Path $Log 'web.stderr.log'
    $webMode = if (!$Dev -and (Test-Path -LiteralPath (Join-Path $Web '.next/BUILD_ID'))) { 'start' } else { 'dev' }
    $webRunner = Start-Process -FilePath $Node -ArgumentList @('node_modules/next/dist/bin/next',$webMode,'--hostname','127.0.0.1','--port','3000') -WorkingDirectory $Web -RedirectStandardOutput (Join-Path $Log 'web.stdout.log') -RedirectStandardError $webError -PassThru -WindowStyle Hidden
    Wait-ServiceUrl $WebUrl $webRunner $webError
}
$health = Invoke-RestMethod -Uri "$WebUrl/api/v1/health" -TimeoutSec 10
if ($health.status -ne 'ok') { throw 'The website could not reach the research API.' }
Write-Host "SAEWS        $WebUrl"
Write-Host 'API docs     http://127.0.0.1:8000/docs'
Write-Host "Experiments  $($health.completed_experiments) completed"
