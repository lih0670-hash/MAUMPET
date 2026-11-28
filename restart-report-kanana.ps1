$ErrorActionPreference = 'Stop'
$maumpetExpectedModel = 'kakaocorp/kanana-2-3b-instruct'
$maumpetModels = Invoke-RestMethod 'http://127.0.0.1:18001/v1/models' -TimeoutSec 10
if ($maumpetExpectedModel -notin @($maumpetModels.data.id)) {
    throw 'Kanana is not reachable through the SSH connection on port 18001.'
}

$maumpetUv = (Get-Command uv.exe -ErrorAction Stop).Source
$maumpetLogDir = Join-Path $env:LOCALAPPDATA 'Maumpet\logs'
New-Item -ItemType Directory -Path $maumpetLogDir -Force | Out-Null
$maumpetListeners = @(Get-NetTCPConnection -State Listen -LocalPort 8003 -ErrorAction SilentlyContinue)
foreach ($maumpetProcessId in @($maumpetListeners.OwningProcess | Select-Object -Unique)) {
    $maumpetExisting = Get-CimInstance Win32_Process -Filter "ProcessId=$maumpetProcessId"
    if ($maumpetExisting.CommandLine -notmatch 'uvicorn app\.main:app.+--port 8003') {
        throw 'Unexpected process on port 8003. No process was stopped.'
    }
}
foreach ($maumpetProcessId in @($maumpetListeners.OwningProcess | Select-Object -Unique)) {
    Stop-Process -Id $maumpetProcessId -ErrorAction Stop
}

$env:LLM_PROVIDER = 'openai_compatible'
$env:LLM_MODEL = $maumpetExpectedModel
$env:LLM_BASE_URL = 'http://127.0.0.1:18001/v1'
$env:LLM_API_KEY = ''
$env:ALLOWED_ORIGINS = 'https://fluffy-licorice-ab848d.netlify.app,http://localhost:5174,http://127.0.0.1:5174'
$maumpetStamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$maumpetApi = Start-Process -FilePath $maumpetUv -ArgumentList 'run','--no-project','--with-requirements','requirements.txt','python','-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8003' -WorkingDirectory (Join-Path $PSScriptRoot 'ai') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $maumpetLogDir "kanana-api-$maumpetStamp.out.log") -RedirectStandardError (Join-Path $maumpetLogDir "kanana-api-$maumpetStamp.err.log") -PassThru

$maumpetDeadline = (Get-Date).AddSeconds(45)
$maumpetHealth = $null
do {
    Start-Sleep -Seconds 1
    try { $maumpetHealth = Invoke-RestMethod 'http://127.0.0.1:8003/health' -TimeoutSec 2 }
    catch { $maumpetHealth = $null }
} until (($maumpetHealth.ok -and $maumpetHealth.model -eq $maumpetExpectedModel) -or (Get-Date) -gt $maumpetDeadline)
if (-not ($maumpetHealth.ok -and $maumpetHealth.model -eq $maumpetExpectedModel)) {
    throw "Report server did not start with Kanana. Check $maumpetLogDir"
}

$maumpetStatusPath = Join-Path $env:LOCALAPPDATA 'Maumpet\public-report-status.json'
if (Test-Path -LiteralPath $maumpetStatusPath) {
    $maumpetStatus = Get-Content -LiteralPath $maumpetStatusPath -Raw | ConvertFrom-Json
    $maumpetStatus.ApiPID = $maumpetApi.Id
    $maumpetStatus | Add-Member -NotePropertyName Model -NotePropertyValue $maumpetExpectedModel -Force
    $maumpetStatus | ConvertTo-Json | Set-Content -LiteralPath $maumpetStatusPath -Encoding UTF8
}
Write-Host 'Kanana report server ready. Existing HTTPS tunnel was retained.'
$maumpetHealth | ConvertTo-Json
