$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$zipPath = Join-Path (Get-Location).Path 'backups\fluffycore-pre-newyear.zip'
if (-not (Test-Path $zipPath)) {
    Write-Error "Бэкап не найден: $zipPath"
    exit 1
}
Write-Host 'Откатываю проект к версии до Новогоднего режима...'
Expand-Archive -Path $zipPath -DestinationPath (Get-Location).Path -Force
$nyDir = Join-Path (Get-Location).Path 'src\newyear'
if (Test-Path $nyDir) {
    Remove-Item -Recurse -Force $nyDir
}
Write-Host 'Готово! Теперь выполни: npm run build'
