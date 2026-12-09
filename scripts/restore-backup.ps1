$ErrorActionPreference = 'Stop'
$zipPath = Join-Path (Get-Location).Path 'backups\fluffycore-pre-winter.zip'
if (-not (Test-Path $zipPath)) {
    Write-Error "Бэкап не найден: $zipPath"
    exit 1
}
Write-Host 'Откатываю проект к состоянию до зимнего обновления...'
Expand-Archive -Path $zipPath -DestinationPath (Get-Location).Path -Force
Write-Host 'Готово! Теперь выполни: npm run build'
