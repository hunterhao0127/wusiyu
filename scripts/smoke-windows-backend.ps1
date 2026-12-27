param(
    [Parameter(Mandatory = $true)]
    [string]$BackendPath
)

$ErrorActionPreference = 'Stop'
$packagePath = Join-Path $PSScriptRoot '../01-Windows版/package.json'
$expectedVersion = (Get-Content -LiteralPath $packagePath -Raw -Encoding UTF8 | ConvertFrom-Json).version
if (Get-NetTCPConnection -State Listen -LocalPort 5980 -ErrorAction SilentlyContinue) {
    throw '5980 端口已被占用，未启动或结束任何已有进程。'
}
$tempRoot = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }
$backendId = [Guid]::NewGuid().ToString()
$dataDir = Join-Path $tempRoot "wusiyu-smoke-$backendId"
$booksDir = Join-Path $dataDir 'books'
$backupPath = Join-Path $dataDir 'backup.zip'
New-Item -ItemType Directory -Force -Path $booksDir | Out-Null
[IO.File]::WriteAllText((Join-Path $booksDir 'sample.txt'), 'A shared Windows backend smoke test.', [Text.Encoding]::UTF8)

$env:WUSIYU_ELECTRON = '1'
$env:WUSIYU_BACKEND_ID = $backendId
$env:WUSIYU_DATA_DIR = $dataDir
$process = Start-Process -FilePath $BackendPath -WindowStyle Hidden -PassThru

try {
    $version = $null
    for ($attempt = 0; $attempt -lt 80; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri 'http://127.0.0.1:5980/api/version' -TimeoutSec 2 -UseBasicParsing
            if ($response.Headers['X-Wusiyu-Backend'] -ne $backendId) { throw '响应不是本次启动的后端' }
            $version = $response.Content | ConvertFrom-Json
            break
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    if (-not $version.success -or $version.version -ne $expectedVersion) {
        throw '后端版本接口未就绪或版本不匹配'
    }

    $books = Invoke-RestMethod -Uri 'http://127.0.0.1:5980/api/books'
    if (-not $books.success -or $books.books.Count -ne 1) {
        throw '共享书库接口冒烟测试失败'
    }

    $record = @{
        id = 'word:windows-smoke'
        type = 'vocabulary'
        updatedAt = 1
        deviceId = 'windows-runner'
        deletedAt = $null
        payload = @{ id = 'word:windows-smoke'; type = 'word'; text = 'smoke' }
    }
    $backup = @{
        format = 'wusiyu-learning-backup'
        version = 2
        exportedAt = '2026-09-09T00:00:00.000Z'
        sourceDeviceId = 'windows-runner'
        records = @($record)
    }
    $body = @{ backup = $backup; filenames = @('sample.txt') } | ConvertTo-Json -Depth 8
    Invoke-WebRequest -Uri 'http://127.0.0.1:5980/api/backup/export' -Method Post -ContentType 'application/json' -Body $body -OutFile $backupPath
    if ((Get-Item $backupPath).Length -le 0) {
        throw 'ZIP 导出产物为空'
    }

    $syncBody = @{ records = @($record) } | ConvertTo-Json -Depth 6
    Invoke-RestMethod -Uri 'http://127.0.0.1:5980/api/sync-records' -Method Put -ContentType 'application/json' -Body $syncBody | Out-Null
    $saved = Invoke-RestMethod -Uri 'http://127.0.0.1:5980/api/sync-records'
    if ($saved.records.Count -ne 1 -or $saved.records[0].payload.text -ne 'smoke') {
        throw '同步记录往返失败'
    }

    Write-Host 'Windows backend smoke test: OK'
} finally {
    if ($process -and -not $process.HasExited) {
        & taskkill.exe /PID $process.Id /T /F | Out-Null
        if ($LASTEXITCODE -ne 0) { throw '未能结束本次冒烟测试的后端进程树' }
    }
}
