$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = (Get-Location).Path
$zipPath = Join-Path $root 'backups\fluffycore-pre-upgrade.zip'

if (-not (Test-Path $zipPath)) {
    Write-Error "Бэкап не найден: $zipPath"
    exit 1
}

Write-Host 'Откатываю проект к сохранённому состоянию до мега-апгрейда...'

foreach ($dirName in @('src', 'public')) {
    $dirPath = Join-Path $root $dirName
    if (Test-Path $dirPath) {
        Remove-Item -Recurse -Force $dirPath
    }
}

Expand-Archive -Path $zipPath -DestinationPath $root -Force
Write-Host 'Готово! Состояние до апгрейда полностью восстановлено. Теперь выполни: npm run build'
