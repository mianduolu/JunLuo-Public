# Screen-ratio matrix capture for the ApkStart emulator (port 5044).
# Usage: pwsh -File ratio-matrix.ps1 -Width 1080 -Height 2400 -Density 440 -OutDir ..\screenshots\ratio\1080x2400
param(
  [int]$Width = 0,
  [int]$Height = 0,
  [int]$Density = 0,
  [string]$OutDir = '',
  [switch]$Reset
)

$ErrorActionPreference = 'Continue'
$dir = 'C:\Users\mozhi\AppData\Local\Temp\opencode\android-build'
$env:ANDROID_ADB_SERVER_PORT = '5044'
$adb = "$dir\sdk\platform-tools\adb.exe"
$dev = 'emulator-5554'
$pkg = 'com.anonymous.junluo.trial'
$act = 'com.anonymous.junluo.MainActivity'

function Sh([string]$cmd) { & $adb -s $dev shell $cmd 2>&1 | Out-String }

function Dump {
  Sh 'rm -f /sdcard/w.xml' | Out-Null
  Sh 'uiautomator dump /sdcard/w.xml' | Out-Null
  $exists = (Sh 'test -f /sdcard/w.xml && echo yes') -match 'yes'
  if (-not $exists) { return $null }
  & $adb -s $dev pull /sdcard/w.xml "$dir\matrix.xml" 2>&1 | Out-Null
  try { return [xml](Get-Content "$dir\matrix.xml" -Raw -Encoding UTF8) } catch { return $null }
}

function TapText([string]$needle) {
  for ($s = 0; $s -lt 4; $s++) {
    $x = Dump
    if ($x) {
      foreach ($node in $x.SelectNodes('//node')) {
        $t = [string]$node.text; $d = [string]$node.'content-desc'
        if (($t -and $t.Contains($needle)) -or ($d -and $d.Contains($needle))) {
          if ([string]$node.bounds -match '\[(\d+),(\d+)\]\[(\d+),(\d+)\]') {
            $cx = [int](([int]$Matches[1] + [int]$Matches[3]) / 2)
            $cy = [int](([int]$Matches[2] + [int]$Matches[4]) / 2)
            if ($cy -gt 0 -and $cx -gt 0) {
              Sh "input tap $cx $cy" | Out-Null
              Start-Sleep -Milliseconds 1400
              return $true
            }
          }
        }
      }
    }
    Start-Sleep -Milliseconds 600
  }
  return $false
}

function TapXY([int]$x, [int]$y) {
  Sh "input tap $x $y" | Out-Null
  Start-Sleep -Milliseconds 1600
}

function HomeReady {
  for ($i = 0; $i -lt 25; $i++) {
    $x = Dump
    if ($x) {
      foreach ($n in $x.SelectNodes('//node')) {
        $t = [string]$n.text; $d = [string]$n.'content-desc'
        if (($t -and $t.Contains('来说说话')) -or ($d -and $d.Contains('来说说话'))) { return $true }
      }
    }
    Start-Sleep -Seconds 1
  }
  return $false
}

function RestartApp {
  Sh "am force-stop $pkg" | Out-Null
  Sh "am start -n $pkg/$act" | Out-Null
  $ok = HomeReady
  if (-not $ok) { Write-Output '  MISS home anchor' }
  Start-Sleep -Milliseconds 800
}

if ($Reset) {
  Sh 'wm size reset' | Out-Null
  Sh 'wm density reset' | Out-Null
  Write-Output 'reset done'
  exit 0
}

if ($Width -gt 0) {
  Sh "wm size ${Width}x${Height}" | Out-Null
  Sh "wm density $Density" | Out-Null
  Start-Sleep -Seconds 2
}
Write-Output ("viewport: " + (Sh 'wm size').Trim().Replace("`n", ' | ') + " density " + (Sh 'wm density').Trim())

if ($OutDir) { New-Item -ItemType Directory -Force -Path $OutDir | Out-Null }

$targets = @(
  @{ n = 'home'; s = @() },
  @{ n = 'settings'; s = @('设置'); gear = $true },
  @{ n = 'memory'; s = @('记忆') },
  @{ n = 'expense'; s = @('记账') },
  @{ n = 'schedule'; s = @('日程') },
  @{ n = 'focus'; s = @('25:00') },
  @{ n = 'period'; s = @('与你') },
  @{ n = 'co-reading'; s = @('共读') },
  @{ n = 'chat'; s = @('来说说话') }
)

foreach ($t in $targets) {
  RestartApp
  $ok = $true
  if ($t.gear) {
    if (-not (TapText '设置')) {
      $sz = (Sh 'wm size') -join ' '
      if ($sz -match '(\d+)x(\d+)') {
        $w = [int]$Matches[1]; $h = [int]$Matches[2]
        TapXY ([int]($w * 0.895)) ([int]($h * 0.077))
      } else { $ok = $false; Write-Output "  MISS $($t.n) gear" }
    }
  } else {
    foreach ($step in $t.s) {
      if (-not (TapText $step)) { $ok = $false; Write-Output "  MISS $($t.n) step [$step]"; break }
    }
  }
  $path = Join-Path $OutDir ("$($t.n).png")
  Sh "screencap -p /sdcard/shot.png" | Out-Null
  & $adb -s $dev pull /sdcard/shot.png $path 2>&1 | Out-Null
  Write-Output ("  saved " + $t.n + " ok=" + $ok)
}
