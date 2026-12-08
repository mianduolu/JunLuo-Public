<#
.SYNOPSIS
  多分辨率破版盘点采集脚本（只读 + 截图）。

.DESCRIPTION
  用 adb 覆盖 wm size / wm density，重启 App，按文字锚点导航到指定页面，
  screencap 存图。结束（含异常）一定执行 wm size reset / wm density reset。

  锚点取不到时不会盲点坐标，只会记录 MISS 并继续下一页。

  环境：ApkStart 模拟器 emulator-5554，专用 adb 端口 5044（不碰 5037 真机）。

.PARAMETER Width
  逻辑宽度像素，例如 720。

.PARAMETER Height
  逻辑高度像素，例如 1280。

.PARAMETER Density
  逻辑密度 dpi，例如 320。

.PARAMETER OutDir
  截图输出目录。相对路径以仓库根目录为基准。

.PARAMETER Screens
  逗号分隔的页面名单。可选：
  home,settings,memory,expense,schedule,focus,period,co-reading,theater,shiying,letter,chat

.EXAMPLE
  pwsh -File app/tools/ratio-matrix.ps1 -Width 1080 -Height 2400 -Density 440 `
    -OutDir screenshots/after-unify/ratio/B-1080x2400
#>
[CmdletBinding()]
param(
  [int]$Width = 720,
  [int]$Height = 1280,
  [int]$Density = 320,
  [string]$OutDir = 'screenshots/after-unify/ratio/A-720x1280',
  [string]$Screens = 'home,settings,memory,expense,schedule,focus,period,co-reading,theater,shiying,letter,chat',
  # 首页问候卡会先按估算高度渲染、onLayout 量到真实高度后再收缩/展开一次；
  # 起 App 后等一小段时间再截，避免拍到中间态。
  [int]$SettleSeconds = 15
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

# ---- 路径 / adb -----------------------------------------------------------
$repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
if (-not [System.IO.Path]::IsPathRooted($OutDir)) {
  $OutDir = Join-Path $repoRoot $OutDir
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$env:ANDROID_ADB_SERVER_PORT = '5044'
$adb = Join-Path $env:APPDATA 'apkstart\runtime\platform-tools\adb.exe'
if (-not (Test-Path $adb)) { $adb = 'adb' }

$serial = 'emulator-5554'
$pkg = 'com.anonymous.junluo.trial'
$activity = 'com.anonymous.junluo.MainActivity'
$remoteXml = '/sdcard/ratio-matrix.xml'
$localXml = Join-Path ([System.IO.Path]::GetTempPath()) 'ratio-matrix.xml'

$script:missCount = 0
$script:results = New-Object System.Collections.Generic.List[object]

function Adb {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Args)
  & $adb -s $serial @Args 2>&1
}

function Write-Note([string]$msg) { Write-Host "  $msg" }

# ---- UI dump --------------------------------------------------------------
function Get-UiXml {
  for ($i = 0; $i -lt 4; $i++) {
    Adb shell rm -f $remoteXml | Out-Null
    Adb shell uiautomator dump $remoteXml | Out-Null
    $exists = Adb shell "[ -f $remoteXml ] && echo OK"
    if ($exists -match 'OK') {
      Adb pull $remoteXml $localXml | Out-Null
      if (Test-Path $localXml) {
        $raw = Get-Content $localXml -Raw -Encoding UTF8
        if ($raw -and $raw.Contains('<hierarchy')) { return $raw }
      }
    }
    Start-Sleep -Milliseconds 900
  }
  return $null
}

function Get-Nodes([string]$xml) {
  if (-not $xml) { return @() }
  $nodes = New-Object System.Collections.Generic.List[object]
  foreach ($m in [regex]::Matches($xml, '<node [^>]*>')) {
    $v = $m.Value
    $t = [regex]::Match($v, 'text="([^"]*)"').Groups[1].Value
    $d = [regex]::Match($v, 'content-desc="([^"]*)"').Groups[1].Value
    $b = [regex]::Match($v, 'bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"')
    if (-not $b.Success) { continue }
    $nodes.Add([pscustomobject]@{
        text      = $t
        desc      = $d
        clickable = ([regex]::Match($v, 'clickable="true"').Success)
        x1        = [int]$b.Groups[1].Value
        y1        = [int]$b.Groups[2].Value
        x2        = [int]$b.Groups[3].Value
        y2        = [int]$b.Groups[4].Value
      })
  }
  return $nodes
}

function Find-Node {
  param($Nodes, [string]$Text, [string]$Desc, [switch]$Regex)
  $hits = @()
  foreach ($n in $Nodes) {
    if ($Text) {
      if ($Regex) {
        if ($n.text -and $n.text -match $Text) { $hits += $n }
      } elseif ($n.text -eq $Text) { $hits += $n }
    }
    if ($Desc -and $n.desc -eq $Desc) { $hits += $n }
  }
  if (-not $hits) { return $null }
  # 优先可点击节点；其次面积最小的命中（通常是图标/按钮本体而不是整块容器）
  $clickable = @($hits | Where-Object { $_.clickable })
  $pick = if ($clickable.Count) { $clickable } else { $hits }
  return ($pick | Sort-Object { ($_.x2 - $_.x1) * ($_.y2 - $_.y1) } | Select-Object -First 1)
}

function Tap-Center($node) {
  $x = [int](($node.x1 + $node.x2) / 2)
  $y = [int](($node.y1 + $node.y2) / 2)
  Adb shell input tap $x $y | Out-Null
  Start-Sleep -Milliseconds 1200
  return @{ x = $x; y = $y }
}

function Wait-Anchor {
  param([string[]]$Texts, [string[]]$Descs, [int]$TimeoutSec = 12)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $xml = Get-UiXml
    $nodes = Get-Nodes $xml
    foreach ($t in $Texts) {
      if ($t -and (Find-Node -Nodes $nodes -Text $t)) { return $nodes }
    }
    foreach ($d in $Descs) {
      if ($d -and (Find-Node -Nodes $nodes -Desc $d)) { return $nodes }
    }
    Start-Sleep -Milliseconds 700
  }
  return $null
}

# ---- 弹窗 -----------------------------------------------------------------
function Clear-Dialogs {
  for ($i = 0; $i -lt 4; $i++) {
    $xml = Get-UiXml
    if (-not $xml) { return }
    $nodes = Get-Nodes $xml
    $btn = Find-Node -Nodes $nodes -Text '稍后处理'
    if (-not $btn) { $btn = Find-Node -Nodes $nodes -Text 'While using the app' }
    if (-not $btn) { $btn = Find-Node -Nodes $nodes -Text 'Only this time' }
    if (-not $btn) { $btn = Find-Node -Nodes $nodes -Text 'Allow' }
    if (-not $btn) { return }
    Tap-Center $btn | Out-Null
    Start-Sleep -Milliseconds 900
  }
}

# ---- 应用生命周期 ---------------------------------------------------------
function Start-App {
  Adb shell am force-stop $pkg | Out-Null
  Adb shell am start -n "$pkg/$activity" | Out-Null
  for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 800
    Clear-Dialogs
    $xml = Get-UiXml
    $nodes = Get-Nodes $xml
    if (Find-Node -Nodes $nodes -Desc '设置') { return $true }
    if (Find-Node -Nodes $nodes -Text '来说说话吧') { return $true }
  }
  return $false
}

function Go-Home {
  for ($i = 0; $i -lt 5; $i++) {
    $xml = Get-UiXml
    $nodes = Get-Nodes $xml
    if (Find-Node -Nodes $nodes -Desc '设置') { return $true }
    Adb shell input keyevent KEYCODE_BACK | Out-Null
    Start-Sleep -Milliseconds 900
  }
  return (Start-App)
}

function Save-Shot([string]$name) {
  $path = Join-Path $OutDir "$name.png"
  # 直接调用 adb：-p 不能被 PowerShell 当成 Adb 函数的命名参数解析
  & $adb -s $serial exec-out screencap -p > $path
  return $path
}

function Add-Result([string]$page, [string]$status, [string]$note, [string]$file) {
  $script:results.Add([pscustomobject]@{ page = $page; status = $status; note = $note; file = $file })
  Write-Host ("  [{0}] {1} {2}" -f $status, $page, $note)
}

function Assert-Anchor {
  param([string]$page, [string[]]$Texts, [string[]]$Descs, [int]$TimeoutSec = 12)
  $nodes = Wait-Anchor -Texts $Texts -Descs $Descs -TimeoutSec $TimeoutSec
  if (-not $nodes) {
    $script:missCount++
    Add-Result $page 'MISS' ("锚点未出现: " + (($Texts + $Descs) -join ' / ')) ''
    return $null
  }
  return $nodes
}

# ---- 页面导航 -------------------------------------------------------------
# 注意：这里的首页锚点（记忆/记账/日程/共读/往来/与你）对应已安装的九宫格首页。
# 分支上的四区首页（d7285f4/eabde00）把入口收进「生活」枢纽；构建后需要把
# Navigate-Grid 改成「先点生活，再点目标」，或直接把锚点换成新首页的入口。
$nav = @{
  home        = '首页'
  settings    = '设置'
  memory      = '记忆'
  expense     = '小账本'
  schedule    = '日程（四象限）'
  focus       = '一起专注'
  period      = '与你 / 身体'
  'co-reading' = '共读'
  theater     = '剧场（小剧场）'
  shiying     = '拾影'
  letter      = '往来'
  chat        = '聊天（含抽屉）'
}

function Navigate-Home { $true }

function Navigate-Settings {
  $xml = Get-UiXml; $nodes = Get-Nodes $xml
  $n = Find-Node -Nodes $nodes -Desc '设置'
  if (-not $n) { return $false }
  Tap-Center $n | Out-Null
  return [bool](Assert-Anchor 'settings' @('设置') @() 12)
}

function Navigate-Grid([string]$label, [string]$page, [string[]]$expect) {
  $xml = Get-UiXml; $nodes = Get-Nodes $xml
  # 首页网格是 ViewGroup，content-desc 与文字标签同名；优先可点击容器
  $n = Find-Node -Nodes $nodes -Desc $label
  if (-not $n) { $n = Find-Node -Nodes $nodes -Text $label }
  if (-not $n) { $script:missCount++; return $null }
  Tap-Center $n | Out-Null
  return (Assert-Anchor $page $expect @() 14)
}

function Navigate-Period {
  return [bool](Navigate-Grid '与你' 'period' @('身体日记', '功能'))
}

function Open-Feature-Drawer {
  $xml = Get-UiXml; $nodes = Get-Nodes $xml
  $n = Find-Node -Nodes $nodes -Desc '打开功能栏'
  if (-not $n) { return $false }
  Tap-Center $n | Out-Null
  return [bool](Wait-Anchor -Texts @('功能') @() -TimeoutSec 6)
}

function Navigate-Feature([string]$itemLabel, [string]$page, [string[]]$expect) {
  # 从当前页（与你）打开功能抽屉，点条目
  if (-not (Open-Feature-Drawer)) { $script:missCount++; return $false }
  $xml = Get-UiXml; $nodes = Get-Nodes $xml
  $n = Find-Node -Nodes $nodes -Text $itemLabel
  if (-not $n) { $script:missCount++; return $false }
  Tap-Center $n | Out-Null
  return [bool](Assert-Anchor $page $expect @() 14)
}

function Navigate-Chat {
  $xml = Get-UiXml; $nodes = Get-Nodes $xml
  $n = Find-Node -Nodes $nodes -Desc '来说说话吧'
  if (-not $n) {
    # 小屏时聊天卡在首屏下方，先上滑
    Adb shell input swipe ($Width / 2) ([int]($Height * 0.78)) ($Width / 2) ([int]($Height * 0.30)) 300 | Out-Null
    Start-Sleep -Milliseconds 1200
    $xml = Get-UiXml; $nodes = Get-Nodes $xml
    $n = Find-Node -Nodes $nodes -Desc '来说说话吧'
  }
  if (-not $n) { $script:missCount++; return $null }
  Tap-Center $n | Out-Null
  return (Assert-Anchor 'chat' @() @('发送消息') 14)
}

# ---- 主流程 ---------------------------------------------------------------
$screenList = $Screens.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ }

function Get-Setting([string]$key) {
  $v = (Adb shell settings get global $key) -join ''
  if ($v -match '^\d+$') { return $v } else { return '1' }
}
$origWin = Get-Setting 'window_animation_scale'
$origTrans = Get-Setting 'transition_animation_scale'
$origAnim = Get-Setting 'animator_duration_scale'

try {
  Write-Host "== ratio-matrix =="
  Write-Host "device=$serial  size=${Width}x${Height}  density=$Density"
  Write-Host "out=$OutDir"

  # 覆盖显示参数
  Adb shell wm size "${Width}x${Height}" | Out-Null
  Adb shell wm density $Density | Out-Null
  # 关动画，减少 uiautomator idle 抖动
  Adb shell settings put global window_animation_scale 0 | Out-Null
  Adb shell settings put global transition_animation_scale 0 | Out-Null
  Adb shell settings put global animator_duration_scale 0 | Out-Null
  Start-Sleep -Seconds 2

  foreach ($page in $screenList) {
    if (-not $nav.ContainsKey($page)) {
      Add-Result $page 'MISS' '未知页面名' ''
      continue
    }
    Write-Host "-- $page"
    if (-not (Start-App)) {
      $script:missCount++
      Add-Result $page 'MISS' 'App 未回到首屏' ''
      continue
    }
    Clear-Dialogs
    if ($SettleSeconds -gt 0) { Start-Sleep -Seconds $SettleSeconds }

    $ok = $false
    switch ($page) {
      'home' { $ok = $true }
      'settings' { $ok = [bool](Navigate-Settings) }
      'memory' { $ok = [bool](Navigate-Grid '记忆' 'memory' @('记忆')) }
      'expense' { $ok = [bool](Navigate-Grid '记账' 'expense' @('小账本')) }
      'schedule' { $ok = [bool](Navigate-Grid '日程' 'schedule' @('四象限模式', '四象限')) }
      'focus' {
        $xml = Get-UiXml; $nodes = Get-Nodes $xml
        $n = Find-Node -Nodes $nodes -Text '^\d{1,2}:\d{2}$' -Regex
        if ($n) { Tap-Center $n | Out-Null; $ok = [bool](Assert-Anchor 'focus' @('一起专注') @() 12) }
        else { $script:missCount++ }
      }
      'period' { $ok = [bool](Navigate-Period) }
      'co-reading' { $ok = [bool](Navigate-Grid '共读' 'co-reading' @('共读')) }
      'letter' { $ok = [bool](Navigate-Grid '往来' 'letter' @('往来')) }
      'theater' {
        if (Navigate-Period) { $ok = [bool](Navigate-Feature '小剧场' 'theater' @('小剧场')) }
      }
      'shiying' {
        if (Navigate-Period) { $ok = [bool](Navigate-Feature '拾荧' 'shiying' @('拾荧')) }
      }
      'chat' {
        $nodes = Navigate-Chat
        if ($nodes) {
          Start-Sleep -Milliseconds 800
          $chatFile = Save-Shot 'chat'
          Add-Result 'chat' 'OK' '' $chatFile
          # 抽屉
          $xml = Get-UiXml; $nodes = Get-Nodes $xml
          $drawerBtn = Find-Node -Nodes $nodes -Desc '打开功能栏'
          if ($drawerBtn) {
            Tap-Center $drawerBtn | Out-Null
            Start-Sleep -Milliseconds 1200
            $drawerFile = Save-Shot 'chat-drawer'
            Add-Result 'chat-drawer' 'OK' '' $drawerFile
          } else {
            $script:missCount++
            Add-Result 'chat-drawer' 'MISS' '未找到“打开功能栏”' ''
          }
          $ok = $true
          $page = 'chat'
        }
      }
    }

    if ($page -ne 'chat' -or -not $ok) {
      if ($ok) {
        Start-Sleep -Milliseconds 900
        $file = Save-Shot $page
        Add-Result $page 'OK' '' $file
      } elseif ($script:results | Where-Object { $_.page -eq $page -and $_.status -eq 'MISS' }) {
        # Assert-Anchor 已记录 MISS
      } else {
        $script:missCount++
        Add-Result $page 'MISS' '导航失败' ''
      }
    }

    # 回首页，准备下一页
    Go-Home | Out-Null
  }
}
finally {
  Write-Host "-- restoring display"
  Adb shell wm size reset | Out-Null
  Adb shell wm density reset | Out-Null
  Adb shell settings put global window_animation_scale $origWin | Out-Null
  Adb shell settings put global transition_animation_scale $origTrans | Out-Null
  Adb shell settings put global animator_duration_scale $origAnim | Out-Null
  Start-Sleep -Seconds 2
  $sizeNow = (Adb shell wm size) -join ' '
  $densityNow = (Adb shell wm density) -join ' '
  Write-Host "wm size now: $sizeNow"
  Write-Host "wm density now: $densityNow"

  $summary = [pscustomobject]@{
    width    = $Width
    height   = $Height
    density  = $Density
    device   = $serial
    captured = ($script:results | Where-Object { $_.status -eq 'OK' -and $_.page -ne 'chat-drawer' }).Count
    ok       = ($script:results | Where-Object { $_.status -eq 'OK' }).Count
    miss     = ($script:results | Where-Object { $_.status -eq 'MISS' }).Count
    results  = $script:results
  }
  $summary | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $OutDir 'results.json') -Encoding UTF8
  Write-Host ("done: OK={0} MISS={1}" -f $summary.ok, $summary.miss)
}
