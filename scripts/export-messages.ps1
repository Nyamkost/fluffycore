param(
    [int]$Months = 0,
    [switch]$Fresh,
    [switch]$All
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$rootDir = (Get-Location).Path
$envPath = Join-Path $rootDir '.env'

$envVars = @{}
if (Test-Path $envPath) {
    foreach ($rawLine in Get-Content -Path $envPath -Encoding UTF8) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        $idx = $line.IndexOf('=')
        if ($idx -lt 1) { continue }
        $k = $line.Substring(0, $idx).Trim()
        $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
        $envVars[$k] = $v
    }
}

$token = if ($envVars['DISCORD_BOT_TOKEN']) { $envVars['DISCORD_BOT_TOKEN'] } else { $env:DISCORD_BOT_TOKEN }
$guildId = if ($envVars['DISCORD_GUILD_ID']) { $envVars['DISCORD_GUILD_ID'] } else { $env:DISCORD_GUILD_ID }

if (-not $token -and -not (Test-Path $envPath)) {
    Write-Error 'Файл .env не найден и переменные окружения DISCORD_BOT_TOKEN / DISCORD_GUILD_ID не заданы.'
    exit 1
}

if (-not $token -or $token -like '*вставь_сюда*') {
    Write-Error 'Не указан DISCORD_BOT_TOKEN в .env'
    exit 1
}
if (-not $guildId -or $guildId -notmatch '^\d{15,22}$') {
    Write-Error 'Не указан корректный DISCORD_GUILD_ID в .env'
    exit 1
}

$outDir = Join-Path $rootDir 'discord-messages'
if ($Fresh -and (Test-Path $outDir)) {
    Remove-Item -Path $outDir -Recurse -Force
}
if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir | Out-Null
}

Add-Type -AssemblyName System.Net.Http
$handler = [System.Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $true
$http = [System.Net.Http.HttpClient]::new($handler)
$http.Timeout = [TimeSpan]::FromSeconds(25)
$http.DefaultRequestHeaders.Add('Authorization', "Bot $token")
$http.DefaultRequestHeaders.Add('User-Agent', 'FluffyCoreExporter/1.0')

$apiBase = 'https://discord.com/api/v10'
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)

function Invoke-DiscordGet {
    param(
        [string]$Endpoint
    )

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
            throw "Сетевая ошибка на ${Endpoint}: $($_.Exception.Message)"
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
            Write-Host ("  [rate-limit] пауза {0} мс..." -f $retryMs)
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
        break
    }

    if ($status -eq 403 -or $status -eq 404 -or $status -eq 400) {
        return @{ ok = $false; status = $status; data = $null }
    }

    if ($status -lt 200 -or $status -ge 300) {
        throw "Discord API ошибка $status на ${Endpoint}: $bodyStr"
    }

    $parsed = $null
    if ($bodyStr) {
        $parsed = $bodyStr | ConvertFrom-Json
    }
    return @{ ok = $true; status = $status; data = $parsed }
}

function Get-ArchivedThreads {
    param(
        [string]$ChannelId,
        [string]$Kind,
        [datetimeoffset]$Cutoff
    )

    $threads = [System.Collections.Generic.List[object]]::new()
    $before = $null

    while ($true) {
        $qs = if ($before) { "?limit=100&before=$([uri]::EscapeDataString($before))" } else { '?limit=100' }
        $res = Invoke-DiscordGet "/channels/$ChannelId/threads/archived/$Kind$qs"
        if (-not $res.ok -or $null -eq $res.data) { break }

        $batch = @($res.data.threads)
        if ($batch.Count -eq 0) { break }

        $hitOlder = $false
        foreach ($t in $batch) {
            $archTs = $t.thread_metadata.archive_timestamp
            if ($archTs) {
                $dt = ConvertTo-DateTimeOffsetSafe $archTs
                if ($dt -lt $Cutoff) {
                    $hitOlder = $true
                    continue
                }
            }
            $threads.Add($t)
        }

        if (-not $res.data.has_more -or $hitOlder) { break }
        $lastTs = $batch[$batch.Count - 1].thread_metadata.archive_timestamp
        if (-not $lastTs -or $lastTs -eq $before) { break }
        $before = $lastTs
    }

    return ,$threads.ToArray()
}

function ConvertTo-DateTimeOffsetSafe {
    param($Value)
    if ($Value -is [datetimeoffset]) { return $Value }
    if ($Value -is [datetime]) { return [datetimeoffset]::new($Value.ToUniversalTime(), [TimeSpan]::Zero) }
    return [datetimeoffset]::Parse([string]$Value, [System.Globalization.CultureInfo]::InvariantCulture)
}

function Format-ShortDateSafe {
    param($Value)
    if (-not $Value) { return '' }
    if ($Value -is [datetime] -or $Value -is [datetimeoffset]) { return $Value.ToString('yyyy-MM-dd') }
    $s = [string]$Value
    return $s.Substring(0, [Math]::Min(10, $s.Length))
}

function Convert-RawMessage {
    param([object]$m)

    $authorName = if ($m.author.global_name) { $m.author.global_name } elseif ($m.author.username) { $m.author.username } else { 'Unknown' }

    $atts = [System.Collections.Generic.List[object]]::new()
    if ($m.attachments) {
        foreach ($a in $m.attachments) {
            $atts.Add([ordered]@{
                filename    = $a.filename
                contentType = $a.content_type
            })
        }
    }

    $embeds = [System.Collections.Generic.List[object]]::new()
    if ($m.embeds) {
        foreach ($e in $m.embeds) {
            $embeds.Add([ordered]@{
                title       = $e.title
                description = $e.description
            })
        }
    }

    $reactions = [System.Collections.Generic.List[object]]::new()
    if ($m.reactions) {
        foreach ($r in $m.reactions) {
            $emojiName = if ($r.emoji.name) { $r.emoji.name } else { $r.emoji.id }
            $reactions.Add([ordered]@{
                emoji = $emojiName
                count = $r.count
            })
        }
    }

    $replyToId = $null
    if ($m.message_reference -and $m.message_reference.message_id) {
        $replyToId = $m.message_reference.message_id
    }

    return [ordered]@{
        id          = $m.id
        authorId    = $m.author.id
        authorName  = $authorName
        authorBot   = [bool]$m.author.bot
        timestamp   = $m.timestamp
        type        = if ($null -ne $m.type) { [int]$m.type } else { 0 }
        content     = if ($m.content) { $m.content } else { '' }
        replyToId   = $replyToId
        attachments = $atts.ToArray()
        embeds      = $embeds.ToArray()
        reactions   = $reactions.ToArray()
    }
}

function Get-ChannelMessages {
    param(
        [string]$ChannelId,
        [string]$ChannelName,
        [datetimeoffset]$Cutoff,
        [string]$AfterId = $null
    )

    $messages = [System.Collections.Generic.List[object]]::new()
    $nextLogAt = 1000

    if ($AfterId) {
        $after = $AfterId
        while ($true) {
            $qs = "?limit=100&after=$after"
            $res = Invoke-DiscordGet "/channels/$ChannelId/messages$qs"
            if (-not $res.ok) {
                return @{ ok = $false; status = $res.status; messages = @() }
            }

            $batch = @($res.data)
            if ($batch.Count -eq 0) { break }

            # Discord returns newest-first even with ?after=; reverse to keep chronological order
            $newestIdInBatch = [string]$batch[0].id
            [array]::Reverse($batch)
            foreach ($m in $batch) {
                $messages.Add((Convert-RawMessage $m))
            }

            if ($messages.Count -ge $nextLogAt) {
                $lastBatchTs = $batch[$batch.Count - 1].timestamp
                $shortDate = Format-ShortDateSafe $lastBatchTs
                Write-Host ("  ... #{0}: +{1} новых сообщ. (до {2})" -f $ChannelName, $messages.Count, $shortDate)
                $nextLogAt += 1000
            }

            if ($batch.Count -lt 100 -or $newestIdInBatch -eq $after) { break }
            $after = $newestIdInBatch
        }

        return @{ ok = $true; status = 200; messages = $messages.ToArray() }
    }

    $before = $null

    while ($true) {
        $qs = if ($before) { "?limit=100&before=$before" } else { '?limit=100' }
        $res = Invoke-DiscordGet "/channels/$ChannelId/messages$qs"
        if (-not $res.ok) {
            return @{ ok = $false; status = $res.status; messages = @() }
        }

        $batch = @($res.data)
        if ($batch.Count -eq 0) { break }

        $reachedCutoff = $false
        $lastBatchTs = $null
        foreach ($m in $batch) {
            $lastBatchTs = $m.timestamp
            $ts = ConvertTo-DateTimeOffsetSafe $m.timestamp
            if ($ts -lt $Cutoff) {
                $reachedCutoff = $true
                continue
            }

            $messages.Add((Convert-RawMessage $m))
        }

        if ($messages.Count -ge $nextLogAt) {
            $shortDate = Format-ShortDateSafe $lastBatchTs
            Write-Host ("  ... #{0}: {1} сообщ. (до {2})" -f $ChannelName, $messages.Count, $shortDate)
            $nextLogAt += 1000
        }

        if ($reachedCutoff -or $batch.Count -lt 100) { break }
        $before = $batch[$batch.Count - 1].id
    }

    $arr = $messages.ToArray()
    [array]::Reverse($arr)
    return @{ ok = $true; status = 200; messages = $arr }
}

if ($All -or $Months -le 0) {
    $cutoffDate = [datetimeoffset]::new(2015, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
    Write-Host 'Выгрузка сообщений за ВСЁ время существования сервера'
} else {
    $cutoffDate = [datetimeoffset]::UtcNow.AddMonths(-$Months)
    Write-Host ("Выгрузка сообщений за последние {0} мес. (с {1})" -f $Months, $cutoffDate.ToString('o'))
}

$guildRes = Invoke-DiscordGet "/guilds/${guildId}?with_counts=true"
if (-not $guildRes.ok) { throw "Не удалось получить сервер ($($guildRes.status))" }
$guild = $guildRes.data

$channelsRes = Invoke-DiscordGet "/guilds/${guildId}/channels"
if (-not $channelsRes.ok) { throw "Не удалось получить каналы ($($channelsRes.status))" }
$rawChannels = @($channelsRes.data)

$channelTypes = @{
    0  = 'text'
    2  = 'voice'
    4  = 'category'
    5  = 'announcement'
    10 = 'announcement_thread'
    11 = 'public_thread'
    12 = 'private_thread'
    13 = 'stage'
    15 = 'forum'
    16 = 'media'
}
$messageableTypes = @(0, 2, 5, 10, 11, 12, 13)
$threadParentTypes = @(0, 5, 15, 16)

$channelNameById = @{}
foreach ($ch in $rawChannels) {
    $channelNameById[$ch.id] = $ch.name
}

$activeThreads = @()
$activeRes = Invoke-DiscordGet "/guilds/${guildId}/threads/active"
if ($activeRes.ok -and $activeRes.data.threads) {
    $activeThreads = @($activeRes.data.threads)
}

$archivedThreads = [System.Collections.Generic.List[object]]::new()
foreach ($ch in $rawChannels) {
    if ($threadParentTypes -contains [int]$ch.type) {
        foreach ($t in (Get-ArchivedThreads -ChannelId $ch.id -Kind 'public' -Cutoff $cutoffDate)) {
            $archivedThreads.Add($t)
        }
        foreach ($t in (Get-ArchivedThreads -ChannelId $ch.id -Kind 'private' -Cutoff $cutoffDate)) {
            $archivedThreads.Add($t)
        }
    }
}

$targetsMap = [ordered]@{}
foreach ($ch in $rawChannels) {
    $tInt = [int]$ch.type
    if ($messageableTypes -contains $tInt) {
        $pName = if ($ch.parent_id -and $channelNameById.ContainsKey($ch.parent_id)) { $channelNameById[$ch.parent_id] } else { $null }
        $targetsMap[$ch.id] = [ordered]@{
            id            = $ch.id
            name          = $ch.name
            type          = if ($channelTypes.ContainsKey($tInt)) { $channelTypes[$tInt] } else { "$tInt" }
            parentId      = $ch.parent_id
            parentName    = $pName
            isThread      = $false
            lastMessageId = if ($ch.last_message_id) { [string]$ch.last_message_id } else { $null }
        }
    }
}

foreach ($t in (@($activeThreads) + $archivedThreads.ToArray())) {
    if (-not $targetsMap.Contains($t.id)) {
        $tInt = [int]$t.type
        $pName = if ($t.parent_id -and $channelNameById.ContainsKey($t.parent_id)) { $channelNameById[$t.parent_id] } else { $null }
        $targetsMap[$t.id] = [ordered]@{
            id            = $t.id
            name          = $t.name
            type          = if ($channelTypes.ContainsKey($tInt)) { $channelTypes[$tInt] } else { "$tInt" }
            parentId      = $t.parent_id
            parentName    = $pName
            isThread      = $true
            lastMessageId = if ($t.last_message_id) { [string]$t.last_message_id } else { $null }
        }
    }
}

$targets = @($targetsMap.Values)
Write-Host ("Найдено каналов и веток для проверки: {0}" -f $targets.Count)

$mergeHelper = Join-Path $rootDir 'scripts\merge-channel-messages.mjs'
$savedById = @{}
if (-not $Fresh) {
    $metaFile = Join-Path $outDir '_meta.json'
    $needsScan = $true
    if (Test-Path $metaFile) {
        try {
            $prevMeta = [System.IO.File]::ReadAllText($metaFile, $utf8NoBom) | ConvertFrom-Json
            if ($prevMeta.channels) {
                $hasAnyLastId = $false
                foreach ($c in $prevMeta.channels) {
                    $hasLastProp = $c.PSObject.Properties.Name -contains 'lastMessageId'
                    if ($hasLastProp) { $hasAnyLastId = $true }
                    $savedById[[string]$c.id] = @{
                        lastMessageId = if ($hasLastProp -and $c.lastMessageId) { [string]$c.lastMessageId } else { $null }
                        messageCount  = [int]$c.messageCount
                        accessError   = $c.accessError
                    }
                }
                if ($hasAnyLastId) { $needsScan = $false }
            }
        } catch {}
    }

    if ($needsScan -and (Test-Path $mergeHelper)) {
        $existingJsonFiles = @(Get-ChildItem -Path $outDir -Filter '*.json' -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne '_meta.json' })
        if ($existingJsonFiles.Count -gt 0) {
            Write-Host 'Индексация уже сохранённых каналов (первый инкрементальный запуск)...'
            $scanOut = & node $mergeHelper scan $outDir
            if ($LASTEXITCODE -eq 0 -and $scanOut) {
                $scanned = $scanOut | ConvertFrom-Json
                foreach ($prop in $scanned.PSObject.Properties) {
                    $savedById[$prop.Name] = @{
                        lastMessageId = if ($prop.Value.lastMessageId) { [string]$prop.Value.lastMessageId } else { $null }
                        messageCount  = [int]$prop.Value.messageCount
                        accessError   = $prop.Value.accessError
                    }
                }
            }
        }
    }
}

$totalMessages = 0
$totalNewMessages = 0
$updatedChannels = 0
$skippedChannels = 0
$accessibleCount = 0
$inaccessibleCount = 0
$normalHumanMessages = 0
$emptyHumanMessages = 0
$indexList = [System.Collections.Generic.List[object]]::new()

for ($i = 0; $i -lt $targets.Count; $i++) {
    $target = $targets[$i]
    $prefix = "[{0}/{1}] #{2}" -f ($i + 1), $targets.Count, $target.name
    $chFile = Join-Path $outDir ("{0}.json" -f $target.id)

    $useCacheBranch = Test-Path $chFile
    $saved = $null
    if ($useCacheBranch) {
        $saved = $savedById[[string]$target.id]
        if ($null -eq $saved) {
            try {
                $rawCh = [System.IO.File]::ReadAllText($chFile, $utf8NoBom).TrimStart([char]0xFEFF)
                $existing = $rawCh | ConvertFrom-Json
                $exMsgs = @($existing.messages)
                $exLast = if ($existing.PSObject.Properties.Name -contains 'lastMessageId' -and $existing.lastMessageId) {
                    [string]$existing.lastMessageId
                } elseif ($exMsgs.Count -gt 0) {
                    [string]$exMsgs[$exMsgs.Count - 1].id
                } else {
                    $null
                }
                $saved = @{
                    lastMessageId = $exLast
                    messageCount  = [int]$existing.messageCount
                    accessError   = $existing.accessError
                }
            } catch {
                Write-Warning ("{0} -> повреждённый кэш ({1}), выгружаю заново." -f $prefix, $_.Exception.Message)
                $saved = $null
                $useCacheBranch = $false
            }
        }
    }

    if ($useCacheBranch -and $null -ne $saved -and $null -ne $saved.accessError) {
        if (-not $target.lastMessageId) {
            $inaccessibleCount++
            $skippedChannels++
            $indexList.Add([ordered]@{
                id            = $target.id
                name          = $target.name
                type          = $target.type
                parentName    = $target.parentName
                isThread      = $target.isThread
                messageCount  = 0
                lastMessageId = $null
                accessError   = $saved.accessError
            })
            continue
        }
        Write-Host ("{0} -> повторная проверка доступа (ранее {1})..." -f $prefix, $saved.accessError)
        $useCacheBranch = $false
    }

    if ($useCacheBranch -and $null -ne $saved) {

        $targetLast = $target.lastMessageId
        $savedLast = $saved.lastMessageId
        $isUpToDate = $false
        if (-not $targetLast -and $saved.messageCount -eq 0) {
            $isUpToDate = $true
        } elseif ($targetLast -and $savedLast) {
            try {
                if ([UInt64]$targetLast -le [UInt64]$savedLast) {
                    $isUpToDate = $true
                }
            } catch {
                if ($targetLast -eq $savedLast) { $isUpToDate = $true }
            }
        }

        if ($isUpToDate) {
            $accessibleCount++
            $skippedChannels++
            $totalMessages += [int]$saved.messageCount
            $indexList.Add([ordered]@{
                id            = $target.id
                name          = $target.name
                type          = $target.type
                parentName    = $target.parentName
                isThread      = $target.isThread
                messageCount  = [int]$saved.messageCount
                lastMessageId = $savedLast
                accessError   = $null
            })
            continue
        }

        # Incremental fetch: only messages after savedLast
        $msgRes = if ($savedLast) {
            Get-ChannelMessages -ChannelId $target.id -ChannelName $target.name -Cutoff $cutoffDate -AfterId $savedLast
        } else {
            Get-ChannelMessages -ChannelId $target.id -ChannelName $target.name -Cutoff $cutoffDate
        }

        if ($msgRes.ok) {
            $accessibleCount++
            $newMsgs = @($msgRes.messages)

            foreach ($m in $newMsgs) {
                if (-not $m.authorBot -and $m.type -eq 0) {
                    $normalHumanMessages++
                    if (-not $m.content -and $m.attachments.Count -eq 0 -and $m.embeds.Count -eq 0) {
                        $emptyHumanMessages++
                    }
                }
            }

            if ($newMsgs.Count -gt 0) {
                $deltaFile = [System.IO.Path]::GetTempFileName()
                try {
                    $deltaPayload = [ordered]@{
                        name           = $target.name
                        parentName     = $target.parentName
                        fallbackLastId = $targetLast
                        messages       = @($newMsgs)
                    }
                    $deltaJson = $deltaPayload | ConvertTo-Json -Depth 8 -Compress
                    [System.IO.File]::WriteAllText($deltaFile, $deltaJson, $utf8NoBom)
                    $mergeOut = & node $mergeHelper merge $chFile $deltaFile
                    if ($LASTEXITCODE -ne 0) { throw "Ошибка merge-channel-messages.mjs для #$($target.name)" }
                    $merged = $mergeOut | ConvertFrom-Json
                } finally {
                    Remove-Item -Path $deltaFile -Force -ErrorAction SilentlyContinue
                }

                $updatedChannels++
                $totalNewMessages += [int]$merged.added
                $totalMessages += [int]$merged.messageCount
                $indexList.Add([ordered]@{
                    id            = $target.id
                    name          = $target.name
                    type          = $target.type
                    parentName    = $target.parentName
                    isThread      = $target.isThread
                    messageCount  = [int]$merged.messageCount
                    lastMessageId = $merged.lastMessageId
                    accessError   = $null
                })
                Write-Host ("{0} -> +{1} новых (всего {2})" -f $prefix, $merged.added, $merged.messageCount)
            } else {
                $skippedChannels++
                $resolvedLast = if ($targetLast) { $targetLast } else { $savedLast }
                $totalMessages += [int]$saved.messageCount
                $indexList.Add([ordered]@{
                    id            = $target.id
                    name          = $target.name
                    type          = $target.type
                    parentName    = $target.parentName
                    isThread      = $target.isThread
                    messageCount  = [int]$saved.messageCount
                    lastMessageId = $resolvedLast
                    accessError   = $null
                })
            }
        } else {
            $accessibleCount++
            $skippedChannels++
            $totalMessages += [int]$saved.messageCount
            $indexList.Add([ordered]@{
                id            = $target.id
                name          = $target.name
                type          = $target.type
                parentName    = $target.parentName
                isThread      = $target.isThread
                messageCount  = [int]$saved.messageCount
                lastMessageId = $savedLast
                accessError   = $null
            })
            Write-Host ("{0} -> не удалось догрузить ({1}), оставлен кэш ({2} сообщ.)" -f $prefix, $msgRes.status, $saved.messageCount)
        }
        continue
    }

    $msgRes = Get-ChannelMessages -ChannelId $target.id -ChannelName $target.name -Cutoff $cutoffDate

    if ($msgRes.ok) {
        $accessibleCount++
        $updatedChannels++
        $msgs = @($msgRes.messages)
        $totalMessages += $msgs.Count
        $totalNewMessages += $msgs.Count
        $resolvedLast = if ($msgs.Count -gt 0) {
            [string]$msgs[$msgs.Count - 1].id
        } else {
            $target.lastMessageId
        }

        foreach ($m in $msgs) {
            if (-not $m.authorBot -and $m.type -eq 0) {
                $normalHumanMessages++
                if (-not $m.content -and $m.attachments.Count -eq 0 -and $m.embeds.Count -eq 0) {
                    $emptyHumanMessages++
                }
            }
        }

        $chObj = [ordered]@{
            id            = $target.id
            name          = $target.name
            type          = $target.type
            parentId      = $target.parentId
            parentName    = $target.parentName
            isThread      = $target.isThread
            messageCount  = $msgs.Count
            lastMessageId = $resolvedLast
            accessError   = $null
            messages      = $msgs
        }
        $tmpChFile = "$chFile.tmp"
        [System.IO.File]::WriteAllText($tmpChFile, ($chObj | ConvertTo-Json -Depth 7 -Compress), $utf8NoBom)
        Move-Item -Path $tmpChFile -Destination $chFile -Force

        $indexList.Add([ordered]@{
            id            = $target.id
            name          = $target.name
            type          = $target.type
            parentName    = $target.parentName
            isThread      = $target.isThread
            messageCount  = $msgs.Count
            lastMessageId = $resolvedLast
            accessError   = $null
        })
        Write-Host ("{0} -> {1} сообщ." -f $prefix, $msgs.Count)
    } else {
        $inaccessibleCount++
        $chObj = [ordered]@{
            id            = $target.id
            name          = $target.name
            type          = $target.type
            parentId      = $target.parentId
            parentName    = $target.parentName
            isThread      = $target.isThread
            messageCount  = 0
            lastMessageId = $null
            accessError   = $msgRes.status
            messages      = @()
        }
        $tmpChFile = "$chFile.tmp"
        [System.IO.File]::WriteAllText($tmpChFile, ($chObj | ConvertTo-Json -Depth 4 -Compress), $utf8NoBom)
        Move-Item -Path $tmpChFile -Destination $chFile -Force

        $indexList.Add([ordered]@{
            id            = $target.id
            name          = $target.name
            type          = $target.type
            parentName    = $target.parentName
            isThread      = $target.isThread
            messageCount  = 0
            lastMessageId = $null
            accessError   = $msgRes.status
        })
        Write-Host ("{0} -> нет доступа ({1})" -f $prefix, $msgRes.status)
    }
}

$emptyRatio = if ($normalHumanMessages -gt 0) { $emptyHumanMessages / $normalHumanMessages } else { 0 }
$intentWarning = $null
if ($normalHumanMessages -ge 10 -and $emptyRatio -gt 0.7) {
    $intentWarning = 'Похоже, у бота НЕ включён Message Content Intent в Discord Developer Portal (большинство сообщений пришли с пустым текстом).'
}

$meta = [ordered]@{
    exportedAt           = [datetimeoffset]::UtcNow.ToString('o')
    guildId              = $guildId
    guildName            = $guild.name
    months               = if ($All -or $Months -le 0) { 0 } else { $Months }
    allTime              = [bool]($All -or $Months -le 0)
    cutoffDate           = $cutoffDate.ToString('o')
    totalTargets         = $targets.Count
    accessibleChannels   = $accessibleCount
    inaccessibleChannels = $inaccessibleCount
    totalMessages        = $totalMessages
    normalHumanMessages  = $normalHumanMessages
    emptyHumanMessages   = $emptyHumanMessages
    intentWarning        = $intentWarning
    channels             = $indexList.ToArray()
}

$metaPath = Join-Path $outDir '_meta.json'
$tmpMetaPath = "$metaPath.tmp"
[System.IO.File]::WriteAllText($tmpMetaPath, ($meta | ConvertTo-Json -Depth 6), $utf8NoBom)
Move-Item -Path $tmpMetaPath -Destination $metaPath -Force
$http.Dispose()

Write-Host "`n=== Готово ==="
Write-Host ("Сервер: {0}" -f $guild.name)
Write-Host ("Доступно каналов/веток: {0} из {1} (нет доступа: {2})" -f $accessibleCount, $targets.Count, $inaccessibleCount)
Write-Host ("Обновлено каналов: {0}, пропущено без изменений: {1}" -f $updatedChannels, $skippedChannels)
Write-Host ("Добавлено новых сообщений: {0} (всего в базе: {1})" -f $totalNewMessages, $totalMessages)
Write-Host ("Сохранено в: {0}" -f $outDir)
if ($intentWarning) {
    Write-Warning $intentWarning
}
