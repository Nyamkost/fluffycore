$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$rootDir = (Get-Location).Path
$snapPath = Join-Path $rootDir 'discord-snapshot.json'

if (-not (Test-Path $snapPath)) {
    Write-Error 'discord-snapshot.json не найден. Сначала запусти export-discord.ps1'
    exit 1
}

$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
$snapRaw = [System.IO.File]::ReadAllText($snapPath, $utf8NoBom).TrimStart([char]0xFEFF)
$snap = $snapRaw | ConvertFrom-Json
$ownGuildId = [string]$snap.guild.id
$partnerChannelIds = @('1492614063195422911', '1507752278860365834')

$invitesMap = [ordered]@{}
$regex = [regex]'discord\.(?:gg|com/invite)/([a-zA-Z0-9-]+)'

foreach ($cid in $partnerChannelIds) {
    $msgs = $snap.infoChannelsContent.$cid
    if (-not $msgs) { continue }
    foreach ($m in $msgs) {
        $textParts = @($m.content)
        if ($m.embeds) {
            foreach ($e in $m.embeds) {
                if ($e) {
                    $textParts += $e.title
                    $textParts += $e.description
                }
            }
        }
        $fullText = ($textParts | Where-Object { $_ }) -join "`n"
        $matches = $regex.Matches($fullText)
        foreach ($match in $matches) {
            $code = $match.Groups[1].Value
            if (-not $invitesMap.Contains($code)) {
                $invitesMap[$code] = $fullText
            }
        }
    }
}

Write-Host "Найдено уникальных инвайтов партнёров: $($invitesMap.Count). Загружаю метаданные (аватарки, баннеры, онлайн)..."

$results = [System.Collections.ArrayList]::new()
$seenGuildIds = [System.Collections.Generic.HashSet[string]]::new()
Add-Type -AssemblyName System.Net.Http
$handler = [System.Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $true
$http = [System.Net.Http.HttpClient]::new($handler)
$http.Timeout = [TimeSpan]::FromSeconds(15)
$http.DefaultRequestHeaders.Add('User-Agent', 'FluffyCoreExporter/1.0')

try {
    foreach ($code in $invitesMap.Keys) {
        $url = "https://discord.com/api/v10/invites/${code}?with_counts=true&with_expiration=true"
        for ($attempt = 0; $attempt -lt 4; $attempt++) {
            try {
                $resp = $http.GetAsync($url).GetAwaiter().GetResult()
                $status = [int]$resp.StatusCode
                $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
                $bodyStr = if ($bytes -and $bytes.Length -gt 0) { $utf8NoBom.GetString($bytes) } else { '' }
                $resp.Dispose()

                if ($status -eq 429) {
                    $retryMs = 2000
                    try {
                        $errJson = $bodyStr | ConvertFrom-Json
                        if ($null -ne $errJson.retry_after) {
                            $parsedRetry = 0.0
                            if ([double]::TryParse([string]$errJson.retry_after, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$parsedRetry)) {
                                $retryMs = [Math]::Min(30000, [int][Math]::Ceiling($parsedRetry * 1000) + 250)
                            }
                        }
                    } catch {}
                    Start-Sleep -Milliseconds $retryMs
                    continue
                }

                if ($status -lt 200 -or $status -ge 300) {
                    Write-Warning "  [SKIP] Инвайт $code недоступен (HTTP $status)"
                    break
                }

                $inv = $bodyStr | ConvertFrom-Json
                $g = $inv.guild
                if ($g) {
                    $gid = [string]$g.id
                    if ($gid -eq $ownGuildId) {
                        Write-Host "  [SKIP] Пропущен инвайт на свой сервер ($($g.name))"
                        break
                    }
                    if (-not $seenGuildIds.Add($gid)) {
                        Write-Host "  [SKIP] Дубликат партнёрского сервера ($($g.name))"
                        break
                    }
                    $iconUrl = if ($g.icon) { "https://cdn.discordapp.com/icons/$($g.id)/$($g.icon).png?size=256" } else { $null }
                    $bannerUrl = if ($g.banner) { "https://cdn.discordapp.com/banners/$($g.id)/$($g.banner).png?size=1024" } elseif ($g.splash) { "https://cdn.discordapp.com/splashes/$($g.id)/$($g.splash).png?size=1024" } else { $null }
                    [void]$results.Add(@{
                        code        = $code
                        inviteUrl   = "https://discord.gg/$code"
                        guildId     = $g.id
                        name        = $g.name
                        description = $g.description
                        iconUrl     = $iconUrl
                        bannerUrl   = $bannerUrl
                        memberCount = $inv.approximate_member_count
                        onlineCount = $inv.approximate_presence_count
                        rawPitch    = $invitesMap[$code]
                    })
                    Write-Host "  [OK] $($g.name) ($($inv.approximate_member_count) уч.)"
                }
                break
            } catch {
                if ($attempt -eq 3) {
                    Write-Warning "  [SKIP] Инвайт $code недействителен или недоступен: $($_.Exception.Message)"
                } else {
                    Start-Sleep -Milliseconds 600
                }
            }
        }
        Start-Sleep -Milliseconds 350
    }
} finally {
    $http.Dispose()
}

$outPath = Join-Path $rootDir 'partner-invites.json'
if ($invitesMap.Count -gt 0 -and $results.Count -eq 0 -and (Test-Path $outPath)) {
    Write-Warning "Не удалось загрузить ни одного инвайта; существующий partner-invites.json сохранён без перезаписи."
    exit 1
}

$tmpOutPath = "$outPath.tmp"
$json = ConvertTo-Json -InputObject @($results) -Depth 6
[System.IO.File]::WriteAllText($tmpOutPath, $json, $utf8NoBom)
Move-Item -Path $tmpOutPath -Destination $outPath -Force
Write-Host "Готово! Сохранено партнёров: $($results.Count) -> $outPath"
