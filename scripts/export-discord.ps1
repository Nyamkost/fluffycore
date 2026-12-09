$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$rootDir = (Get-Location).Path
$envPath = Join-Path $rootDir '.env'

if (-not (Test-Path $envPath)) {
    Write-Error 'Файл .env не найден.'
    exit 1
}

$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
$envVars = @{}
foreach ($rawLine in [System.IO.File]::ReadAllLines($envPath, $utf8NoBom)) {
    $line = $rawLine.Trim().TrimStart([char]0xFEFF)
    if (-not $line -or $line.StartsWith('#')) { continue }
    $idx = $line.IndexOf('=')
    if ($idx -lt 1) { continue }
    $k = $line.Substring(0, $idx).Trim()
    $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
    $envVars[$k] = $v
}

$token = $envVars['DISCORD_BOT_TOKEN']
$guildId = $envVars['DISCORD_GUILD_ID']
$infoIdsRaw = $envVars['INFO_CHANNEL_IDS']

if (-not $token -or $token -like '*вставь_сюда*') {
    Write-Error 'Не указан DISCORD_BOT_TOKEN в .env'
    exit 1
}
if (-not $guildId -or $guildId -like '*вставь_сюда*') {
    Write-Error 'Не указан DISCORD_GUILD_ID в .env'
    exit 1
}
if ($guildId -notmatch '^\d{15,22}$') {
    Write-Error "DISCORD_GUILD_ID должен состоять только из цифр (15-22 знака, сейчас длина: $($guildId.Length)). Проверь, что в .env скопирован именно ID сервера."
    exit 1
}

$apiBase = 'https://discord.com/api/v10'
Add-Type -AssemblyName System.Net.Http
$handler = [System.Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $true
$http = [System.Net.Http.HttpClient]::new($handler)
$http.Timeout = [TimeSpan]::FromSeconds(20)
$http.DefaultRequestHeaders.Add('Authorization', "Bot $token")
$http.DefaultRequestHeaders.Add('User-Agent', 'FluffyCoreExporter/1.0')

function Invoke-DiscordApi {
    param([string]$Endpoint)
    $url = "$apiBase$Endpoint"
    $netAttempt = 0
    $rateAttempt = 0

    while ($true) {
        $resp = $null
        try {
            $resp = $http.GetAsync($url).GetAwaiter().GetResult()
        } catch {
            if ($netAttempt -lt 4) {
                $netAttempt++
                Start-Sleep -Milliseconds (1500 * $netAttempt)
                continue
            }
            throw "Discord API сетевая ошибка на ${Endpoint}: $($_.Exception.Message)"
        }

        $status = [int]$resp.StatusCode
        $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        $bodyStr = if ($bytes -and $bytes.Length -gt 0) { $utf8NoBom.GetString($bytes) } else { '' }

        if ($status -eq 429) {
            $resp.Dispose()
            if ($rateAttempt -ge 8) {
                throw "Discord API 429 limit exceeded on ${Endpoint}"
            }
            $rateAttempt++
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

        if ($status -ge 500 -and $netAttempt -lt 4) {
            $resp.Dispose()
            $netAttempt++
            Start-Sleep -Milliseconds (1000 * $netAttempt)
            continue
        }

        $remVals = $null
        $resetVals = $null
        if ($resp.Headers.TryGetValues('X-RateLimit-Remaining', [ref]$remVals) -and
            $resp.Headers.TryGetValues('X-RateLimit-Reset-After', [ref]$resetVals)) {
            $rem = [string]($remVals | Select-Object -First 1)
            $resetAfter = [string]($resetVals | Select-Object -First 1)
            if ($rem -eq '0' -and $resetAfter) {
                $parsedReset = 0.0
                if ([double]::TryParse($resetAfter, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$parsedReset)) {
                    $waitMs = [int][Math]::Ceiling($parsedReset * 1000) + 100
                    if ($waitMs -gt 0 -and $waitMs -lt 30000) {
                        Start-Sleep -Milliseconds $waitMs
                    }
                }
            }
        }
        $resp.Dispose()

        if ($status -lt 200 -or $status -ge 300) {
            $ex = [System.Exception]::new("Discord API $status на ${Endpoint}: $bodyStr")
            $ex.Data['StatusCode'] = $status
            throw $ex
        }

        if (-not $bodyStr) { return $null }
        return ($bodyStr | ConvertFrom-Json)
    }
}

function Convert-ColorHex {
    param([int]$ColorInt)
    if (-not $ColorInt -or $ColorInt -eq 0) { return $null }
    return ('#{0:x6}' -f $ColorInt)
}

$channelTypes = @{
    0  = 'text'
    2  = 'voice'
    4  = 'category'
    5  = 'announcement'
    13 = 'stage'
    15 = 'forum'
    16 = 'media'
}

Write-Host '1/4 Загружаю информацию о сервере и ролях...'
$guild = Invoke-DiscordApi "/guilds/${guildId}?with_counts=true"

Write-Host '2/4 Загружаю каналы и категории...'
$rawChannels = Invoke-DiscordApi "/guilds/${guildId}/channels"
if ($null -eq $rawChannels) { $rawChannels = @() }
elseif ($rawChannels -isnot [System.Array]) { $rawChannels = @($rawChannels) }

Write-Host '3/4 Загружаю участников сервера...'
$rawMembers = [System.Collections.ArrayList]::new()
$warnings = @()
$batchIndex = 0
try {
    $after = '0'
    while ($true) {
        $batch = Invoke-DiscordApi "/guilds/${guildId}/members?limit=1000&after=${after}"
        $batchIndex++
        if ($null -eq $batch) { break }
        if ($batch -isnot [System.Array]) { $batch = @($batch) }
        if ($batch.Count -eq 0) { break }
        foreach ($item in $batch) { [void]$rawMembers.Add($item) }
        if ($batch.Count -lt 1000) { break }
        $after = $batch[$batch.Count - 1].user.id
    }
} catch {
    $statusCode = $_.Exception.Data['StatusCode']
    if ($batchIndex -eq 0 -and $statusCode -eq 403) {
        $msg = "Не удалось загрузить участников (403): включи Server Members Intent."
        Write-Warning $msg
        $warnings += $msg
    } else {
        throw "Прервана загрузка участников (batch=$batchIndex): $($_.Exception.Message)"
    }
}

$infoChannelsContent = @{}
$infoChannelIds = @()
if ($infoIdsRaw) {
    $infoChannelIds = @($infoIdsRaw.Split(',') | ForEach-Object { $_.Trim() } | Where-Object {
        if (-not $_) { return $false }
        if ($_ -match '^\d{15,22}$') { return $true }
        Write-Warning "Пропускаю некорректный ID инфо-канала: $_"
        return $false
    })
}

if ($infoChannelIds.Count -gt 0) {
    Write-Host "4/4 Загружаю сообщения из инфо-каналов ($($infoChannelIds.Count))..."
    foreach ($cid in $infoChannelIds) {
        try {
            $msgs = Invoke-DiscordApi "/channels/${cid}/messages?limit=50"
            if ($null -eq $msgs) { $msgs = @() }
            elseif ($msgs -isnot [System.Array]) { $msgs = @($msgs) }
            [array]::Reverse($msgs)
            $infoChannelsContent[$cid] = @($msgs | ForEach-Object {
                @{
                    id        = $_.id
                    author    = if ($_.author.global_name) { $_.author.global_name } else { $_.author.username }
                    timestamp = $_.timestamp
                    content   = $_.content
                    embeds    = @($_.embeds | ForEach-Object {
                        @{
                            title       = $_.title
                            description = $_.description
                            fields      = @($_.fields)
                        }
                    })
                }
            })
        } catch {
            Write-Warning "Не удалось прочитать канал ${cid}: $($_.Exception.Message)"
        }
    }
} else {
    Write-Host '4/4 Инфо-каналы не указаны (INFO_CHANNEL_IDS пуст), пропускаю.'
}

$roles = @($guild.roles | Sort-Object -Property position -Descending | ForEach-Object {
    @{
        id           = $_.id
        name         = $_.name
        position     = $_.position
        color        = Convert-ColorHex $_.color
        hoist        = [bool]$_.hoist
        mentionable  = [bool]$_.mentionable
        managed      = [bool]$_.managed
        permissions  = $_.permissions
        iconUrl      = if ($_.icon) { "https://cdn.discordapp.com/role-icons/$($_.id)/$($_.icon).png" } else { $null }
        unicodeEmoji = $_.unicode_emoji
    }
})

$categories = @($rawChannels | Where-Object { $_.type -eq 4 } | Sort-Object -Property position | ForEach-Object {
    @{
        id       = $_.id
        name     = $_.name
        position = $_.position
        channels = [System.Collections.ArrayList]::new()
    }
})

$catMap = @{}
foreach ($cat in $categories) { $catMap[$cat.id] = $cat }
$uncategorized = [System.Collections.ArrayList]::new()

foreach ($c in ($rawChannels | Where-Object { $_.type -ne 4 } | Sort-Object -Property position)) {
    $typeName = if ($channelTypes.ContainsKey([int]$c.type)) { $channelTypes[[int]$c.type] } else { "type_$($c.type)" }
    $chObj = @{
        id       = $c.id
        name     = $c.name
        type     = $typeName
        position = $c.position
        topic    = $c.topic
        nsfw     = [bool]$c.nsfw
    }
    if ($c.parent_id -and $catMap.ContainsKey($c.parent_id)) {
        [void]$catMap[$c.parent_id].channels.Add($chObj)
    } else {
        [void]$uncategorized.Add($chObj)
    }
}

$members = @($rawMembers | ForEach-Object {
    @{
        id         = $_.user.id
        username   = $_.user.username
        globalName = $_.user.global_name
        nick       = $_.nick
        bot        = [bool]$_.user.bot
        avatarUrl  = if ($_.user.avatar) { "https://cdn.discordapp.com/avatars/$($_.user.id)/$($_.user.avatar).png?size=256" } else { $null }
        roles      = @($_.roles)
        joinedAt   = $_.joined_at
    }
})

$snapshot = @{
    exportedAt            = (Get-Date).ToUniversalTime().ToString('o')
    warnings              = $warnings
    guild                 = @{
        id            = $guild.id
        name          = $guild.name
        description   = $guild.description
        iconUrl       = if ($guild.icon) { "https://cdn.discordapp.com/icons/$($guild.id)/$($guild.icon).png?size=512" } else { $null }
        bannerUrl     = if ($guild.banner) { "https://cdn.discordapp.com/banners/$($guild.id)/$($guild.banner).png?size=1024" } else { $null }
        memberCount   = if ($null -ne $guild.approximate_member_count) { $guild.approximate_member_count } else { $members.Count }
        onlineCount   = $guild.approximate_presence_count
        boostLevel    = $guild.premium_tier
        boostCount    = if ($null -ne $guild.premium_subscription_count) { $guild.premium_subscription_count } else { 0 }
        vanityUrlCode = $guild.vanity_url_code
    }
    roles                 = $roles
    categories            = $categories
    uncategorizedChannels = @($uncategorized)
    members               = $members
    infoChannelsContent   = $infoChannelsContent
}

$outPath = Join-Path $rootDir 'discord-snapshot.json'
$tmpOutPath = "$outPath.tmp"
$json = $snapshot | ConvertTo-Json -Depth 10
[System.IO.File]::WriteAllText($tmpOutPath, $json, $utf8NoBom)
Move-Item -Path $tmpOutPath -Destination $outPath -Force
$http.Dispose()

Write-Host ''
Write-Host "Готово! Данные сохранены в: $outPath"
Write-Host "Сервер: `"$($snapshot.guild.name)`" | Ролей: $($roles.Count) | Категорий: $($categories.Count) | Участников: $($members.Count)"
