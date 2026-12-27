# Puts a new version of Uniroof in the place of the one in use, with nobody at the computer. Windows PowerShell 5.1.
#   powershell -NoProfile -ExecutionPolicy Bypass -File <new folder>\resources\app\swap\swap.ps1 -Folder <folder in use> -New <new folder> -List <sum that build.cjs printed> [-First <paired computer>]
# It starts a copy of itself that lives on when Uniroof closes, prints where the log is, and returns. That copy then does this:
#   1 checks, with nothing changed: the new folder is whole, there is room, and with -First: that computer already answers with the new version
#     Then it says which chats have something running that ends with Uniroof, and what, here in the log and in waiting.json beside it (again before each time it asks to close, so the last one counts).
#     -Look: only that, nothing else is done. -Wake: those chats get a message when Uniroof runs again; it puts them into after-update.json, beside what stands there
#   2 asks Uniroof to close, as its close button does, and waits. Uniroof does not close while a chat works; it is never forced. Not closed in time: nothing is changed
#   3 copies the data folder beside itself; the data folder itself is only read, but for -Wake
#   4 renames the old folder (it stays), gives the new one its place and starts it
#   5 looks for two minutes whether it is really up: its window, its port if it was open before, its version. If not: the old one gets its place back and is started
#     What the new one wrote into the data folder meanwhile is put aside with it, and the copy from step 3 takes its place: the old version never meets data it does not know
# The last line of the log starts with RESULT: new version | old version | nothing changed | not running.
param(
  [Parameter(Mandatory = $true)][string]$Folder, [Parameter(Mandatory = $true)][string]$New, [Parameter(Mandatory = $true)][string]$List,
  [string]$First = '', [int]$WaitMinutes = 30, [int]$UpSeconds = 120, [int]$Delay = 20, [double]$FreeGB = 2,
  [string]$Data = '', [int]$Port = 47616, # another data folder and port: only for trying this out with copies
  [string]$Work = '', [switch]$Look, [switch]$Wake, [switch]$Go
)
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; $utf8 = New-Object Text.UTF8Encoding $false
$Folder = [IO.Path]::GetFullPath($Folder).TrimEnd('\'); $New = [IO.Path]::GetFullPath($New).TrimEnd('\')

if (-not $Go) { # the starter
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'; if (-not $Work) { $Work = Join-Path $env:LOCALAPPDATA "Uniroof-swap\$stamp" }
  New-Item -ItemType Directory -Force $Work | Out-Null; $me = Join-Path $Work 'swap.ps1'; Copy-Item -LiteralPath $PSCommandPath $me; $log = Join-Path $Work 'swap.log'
  $q = { param($s) '"' + $s + '"' }; $line = 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ' + (& $q $me) + ' -Go -Folder ' + (& $q $Folder) + ' -New ' + (& $q $New) + ' -List ' + (& $q $List) + ' -Work ' + (& $q $Work)
  if ($Look) { $line += ' -Look' }; if ($Wake) { $line += ' -Wake' }; if ($First) { $line += ' -First ' + (& $q $First) }; if ($Data) { $line += ' -Data ' + (& $q ([IO.Path]::GetFullPath($Data).TrimEnd('\'))) }
  $line += " -WaitMinutes $WaitMinutes -UpSeconds $UpSeconds -Delay $Delay -Port $Port -FreeGB " + $FreeGB.ToString([Globalization.CultureInfo]::InvariantCulture)
  # Started by Windows and not by this program, so it does not end together with Uniroof, which ends all it has started.
  $how = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
  $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $line; CurrentDirectory = $env:SystemRoot; ProcessStartupInformation = $how }
  if ($r.ReturnValue -ne 0) { "It could not be started ($($r.ReturnValue)). Nothing was changed."; exit 1 }
  $until = (Get-Date).AddSeconds(30); while (-not (Test-Path -LiteralPath $log) -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 300 }
  if (-not (Test-Path -LiteralPath $log)) { Stop-Process -Id $r.ProcessId -Force -ErrorAction SilentlyContinue; 'It did not begin within 30 seconds. Nothing was changed.'; exit 1 }
  "Started. Log: $log"; exit 0
}

$log = Join-Path $Work 'swap.log'; $stamp = Split-Path $Work -Leaf; if ($stamp -notmatch '^\d{8}-\d{6}$') { $stamp = Get-Date -Format 'yyyyMMdd-HHmmss' }
function Write-Step([string]$s) { $l = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $s + "`r`n"; for ($i = 0; $i -lt 20; $i++) { try { [IO.File]::AppendAllText($log, $l, $utf8); return } catch { Start-Sleep -Milliseconds 100 } } } # somebody may be reading it
function Stop-Here([string]$result, [int]$code) { Write-Step "RESULT: $result"; if ($script:lock) { $script:lock.Dispose() }; exit $code }

Write-Step "Swap of $Folder for $New"
try { Add-Type -Namespace Uniroof -Name Win -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct Box { public int L, T, R, B; }
public delegate bool Each(IntPtr w, IntPtr x);
[DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr x);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
[DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Box b);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);
// The main window: titled Uniroof and no small notice, which has that title too.
public static IntPtr Window(uint pid) {
  IntPtr found = IntPtr.Zero;
  EnumWindows(delegate(IntPtr w, IntPtr x) {
    uint p; GetWindowThreadProcessId(w, out p); if (p != pid || !IsWindowVisible(w)) return true;
    var s = new System.Text.StringBuilder(64); GetWindowText(w, s, 64); if (s.ToString() != "Uniroof") return true;
    Box b; GetWindowRect(w, out b); if (IsIconic(w) || (b.R - b.L >= 600 && b.B - b.T >= 300)) { found = w; return false; } return true;
  }, IntPtr.Zero); return found;
}
public static void Close(IntPtr w) { PostMessage(w, 0x10, IntPtr.Zero, IntPtr.Zero); }
'@ } catch { Stop-Here "nothing changed: $($_.Exception.Message)" 2 }

$exe = Join-Path $Folder 'Uniroof.exe'
function Get-All { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($Folder + '\', [StringComparison]::OrdinalIgnoreCase) }) }
function Get-Main { Get-All | Where-Object { $_.ExecutablePath -eq $exe -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'ask\.cjs' } | Select-Object -First 1 }
function Get-Version([string]$dir) { try { (Get-Content -LiteralPath (Join-Path $dir 'resources\app\build.json') -Raw | ConvertFrom-Json).build } catch { 'an older version' } }
function Test-Listens([int]$id) { @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -eq $id }).Count -gt 0 }
function Get-Answer([string]$dir, [string[]]$what, [int]$ms = 30000) { # asked by Uniroof's own program, used as Node.js
  $box = Join-Path ([IO.Path]::GetTempPath()) ('uniroof-' + [Guid]::NewGuid().ToString('N')); New-Item -ItemType Directory $box | Out-Null; $out = Join-Path $box 'answer.txt'; $env:ELECTRON_RUN_AS_NODE = '1'
  try { $p = Start-Process -FilePath (Join-Path $dir 'Uniroof.exe') -ArgumentList (@((Join-Path $dir 'resources\app\swap\ask.cjs')) + $what | ForEach-Object { '"' + $_ + '"' }) -PassThru -NoNewWindow -RedirectStandardOutput $out; if (-not $p.WaitForExit($ms)) { $p.Kill(); $p.WaitForExit(); return 'no answer' }; $p.WaitForExit(); return ([string](Get-Content -LiteralPath $out -Raw -Encoding UTF8)).Trim() }
  finally { Remove-Item Env:\ELECTRON_RUN_AS_NODE; Remove-Item -LiteralPath $box -Recurse -Force -ErrorAction SilentlyContinue }
}
# What the chats have left running, see waiting.cjs. A file that something still writes into cannot be opened without letting others write. Says it only when it has changed; a fault here never stops the swap.
function Show-Waiting([string]$dir) {
  try {
    $temp = [IO.Path]::GetTempPath(); $said = Join-Path $env:USERPROFILE '.claude\projects'; if ($Data) { $temp = "$dataFolder-temp"; $said = "$dataFolder-projects" }
    $held = @(foreach ($f in Get-ChildItem (Join-Path $temp 'claude\*\*\tasks\*.output') -File -ErrorAction SilentlyContinue) { try { [IO.File]::Open($f.FullName, 'Open', 'Read', 'Read').Dispose() } catch { if ($_.Exception.InnerException -is [IO.IOException] -and $_.Exception.InnerException -isnot [IO.FileNotFoundException]) { $f.Directory.Parent.Name + ' ' + $f.BaseName + ' ' + ([DateTimeOffset]$f.CreationTimeUtc).ToUnixTimeMilliseconds() } } })
    $all = @(Get-CimInstance Win32_Process); $ai = @($all | Where-Object { $_.Name -eq 'claude.exe' } | ForEach-Object { $_.ProcessId }); $began = @($all | Where-Object { $_.ParentProcessId -in $ai } | ForEach-Object { '- - ' + ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() })
    $names = Join-Path $Work 'held.txt'; [IO.File]::WriteAllText($names, (($held + $began) -join "`n"), $utf8); $file = Join-Path $Work 'waiting.json'
    $a = (Get-Answer $dir @('waiting', $dataFolder, $said, $names, $file) 90000) -split "\r?\n"; if ($a[0] -ne 'ok') { throw $a[0] }
    $now = ($a -notlike 'works now*') -join "`n"; if ($script:waited -ne $now) { $script:waited = $now; foreach ($l in $a | Select-Object -Skip 1) { Write-Step "  $l" }; if ($a.Count -eq 1) { Write-Step 'No chat has anything running that would be lost.' } else { Write-Step "The list: $file" } }
  } catch { Write-Step "What the chats have running could not be found out: $($_.Exception.Message)" }
}
function Move-Folder([string]$from, [string]$to) { # something may still hold a file in it for a moment
  for ($i = 0; ; $i++) { try { [IO.Directory]::Move($from, $to); return } catch { if ($i -ge 60) { throw }; Start-Sleep -Seconds 1 } }
}
function Start-Uniroof {
  $names = 'UNIROOF_DATA', 'UNIROOF_PORT', 'UNIROOF_SHARED', 'UNIROOF_HISTORY', 'ELECTRON_RUN_AS_NODE'; foreach ($n in $names) { Remove-Item "Env:\$n" -ErrorAction SilentlyContinue }
  if ($Data) { $env:UNIROOF_DATA = $dataFolder; $env:UNIROOF_PORT = "$Port"; $env:UNIROOF_SHARED = "$dataFolder-shared"; $env:UNIROOF_HISTORY = "$dataFolder-none" }
  Start-Process -FilePath $exe -WorkingDirectory $Folder
}
# Whether Uniroof is really up, for ten seconds without a break. '' or what is missing.
function Wait-Up([string]$version) {
  $until = (Get-Date).AddSeconds($UpSeconds); $since = $null; $was = 0; $miss = 'it does not run'
  while ((Get-Date) -lt $until) {
    $m = Get-Main; $miss = ''
    if (-not $m) { $miss = 'it does not run' } elseif ([Uniroof.Win]::Window($m.ProcessId) -eq [IntPtr]::Zero) { $miss = 'it has no window' }
    elseif ($listened -and -not (Test-Listens $m.ProcessId)) { $miss = "port $Port is not open" } elseif ($version -and (Get-Version $Folder) -ne $version) { $miss = 'it is another version' }
    if ($miss) { $since = $null } elseif ($null -eq $since -or $was -ne $m.ProcessId) { $since = Get-Date; $was = $m.ProcessId; $miss = 'it is not up for ten seconds yet' }
    elseif (((Get-Date) - $since).TotalSeconds -lt 10) { $miss = 'it is not up for ten seconds yet' }
    else { if (-not $listened -or -not $version) { return '' }; $a = Get-Answer $Folder @('port', "$Port"); if ($a -eq 'up') { return '' }; $miss = "port $Port gives $a"; $since = $null }
    Start-Sleep -Seconds 1
  }
  return $miss
}
function Use-Folder([string]$dir) { $script:Folder = $dir; $script:exe = Join-Path $dir 'Uniroof.exe' }
# Gives the old version the data as it was before the new one started. What the new one left stays beside it. Done once; when it does not work, the data folder stays as it is.
function Restore-Data {
  if (-not $script:ran) { return }; $script:ran = $false; $aside = "$dataFolder-failed-$stamp"
  try {
    if (-not (Test-Path -LiteralPath $copy)) { throw 'the copy is not there' }; Move-Folder $dataFolder $aside
    try {
      # The list of the commands that paired computers have started here goes on, so that none of them runs a second time.
      $taken = Join-Path $aside 'computers\started.txt'; if (Test-Path -LiteralPath $taken) { Copy-Item -LiteralPath $taken -Destination (Join-Path $copy 'computers\started.txt') -Force }
      # Links of the accounts to shared folders are not in a copy. Uniroof makes most of them again by itself, but not those of an account that was removed.
      foreach ($a in Get-ChildItem -LiteralPath (Join-Path $aside 'accounts') -Directory -Force -ErrorAction SilentlyContinue) { foreach ($l in Get-ChildItem -LiteralPath $a.FullName -Directory -Force) { $to = Join-Path $copy "accounts\$($a.Name)\$($l.Name)"; if ($l.LinkType -eq 'Junction' -and (Test-Path -LiteralPath (Split-Path $to)) -and -not (Test-Path -LiteralPath $to)) { New-Item -ItemType Junction -Path $to -Target @($l.Target)[0] | Out-Null } } }
      Move-Folder $copy $dataFolder
    } catch { if (-not (Test-Path -LiteralPath $dataFolder)) { Move-Folder $aside $dataFolder }; throw }
    Write-Step "The data is as it was before the new version started. What that one left is in $aside"
  } catch { Write-Step "The data folder could not be put back ($($_.Exception.Message)). It is as the new version left it; the copy from before is $copy" }
}
function Restore-Old([string]$why) {
  $where = ''; Write-Step "Going back to the old version: $why"
  if ($script:swapped) { # the new one is ended first; it was started a moment ago by this script
    $m = Get-Main; if ($m) { $w = [Uniroof.Win]::Window($m.ProcessId); if ($w -ne [IntPtr]::Zero) { [Uniroof.Win]::Close($w) }; $t = (Get-Date).AddSeconds(15); while ((Get-Main) -and (Get-Date) -lt $t) { Start-Sleep -Milliseconds 500 } }
    foreach ($p in Get-All) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Seconds 1; Restore-Data
  }
  try {
    if ($script:swapped) { Move-Folder $Folder "$Folder-failed-$stamp"; $script:swapped = $false; Write-Step "The new version was put aside: $Folder-failed-$stamp" }
    if (-not (Test-Path -LiteralPath $Folder)) { Move-Folder $old $Folder; Write-Step 'The old version has its place again.' }
  } catch { Write-Step "The old version cannot have its place again ($($_.Exception.Message)). It is started from where it is: $old"; $where = ", but from $old"; Use-Folder $old }
  for ($i = 0; $i -lt 2; $i++) { if (-not (Get-Main)) { Start-Uniroof; Write-Step 'The old version was started.' }; $miss = Wait-Up ''; if (-not $miss) { Stop-Here "old version (it runs again as before$where)" 3 }; Write-Step "Not up: $miss" }
  Stop-Here "not running: the old version is in $Folder, but $miss" 4
}

$asked = $false; $old = ''; $swapped = $false; $listened = $false; $lock = $null; $copy = ''; $ran = $false # ran: the new version was started, so it may have written into the data folder
try {
  # --- 1: checks
  $me = Get-Process -Id $PID; $dataFolder = $Data; if (-not $Data) { $dataFolder = Join-Path $env:USERPROFILE '.uniroof'; if (-not (Test-Path -LiteralPath $dataFolder) -and (Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.switchboard'))) { $dataFolder = Join-Path $env:USERPROFILE '.switchboard' } }
  New-Item -ItemType Directory -Force (Join-Path $env:LOCALAPPDATA 'Uniroof-swap') | Out-Null; $sha = [Security.Cryptography.SHA256]::Create(); $name = ([BitConverter]::ToString($sha.ComputeHash($utf8.GetBytes($Folder.ToLower()))) -replace '-').Substring(0, 16)
  try { $lock = [IO.File]::Open((Join-Path $env:LOCALAPPDATA "Uniroof-swap\$name.lock"), 'OpenOrCreate', 'ReadWrite', 'None') } catch { Stop-Here 'nothing changed: another swap of this folder is under way' 2 }
  if (-not (Test-Path -LiteralPath $exe)) { Stop-Here 'nothing changed: there is no Uniroof in the folder in use' 2 }
  if (-not (Test-Path -LiteralPath $dataFolder)) { Stop-Here 'nothing changed: there is no data folder' 2 }
  if ($Look) { Show-Waiting $New; Stop-Here 'nothing changed: only looked' 0 }
  if ([IO.Path]::GetPathRoot($New) -ne [IO.Path]::GetPathRoot($Folder)) { Stop-Here 'nothing changed: the new folder has to be on the same drive' 2 }
  if (($New + '\').StartsWith($Folder + '\', 'OrdinalIgnoreCase') -or ($Folder + '\').StartsWith($New + '\', 'OrdinalIgnoreCase')) { Stop-Here 'nothing changed: one folder lies in the other' 2 }
  $sums = Join-Path $New 'files.sha256'; if (-not (Test-Path -LiteralPath $sums)) { Stop-Here 'nothing changed: the new folder has no list of its files' 2 }
  $hash = { param($f) $s = [IO.File]::OpenRead($f); try { ([BitConverter]::ToString($sha.ComputeHash($s)) -replace '-').ToLower() } finally { $s.Dispose() } }
  if ((& $hash $sums) -ne $List.ToLower()) { Stop-Here 'nothing changed: the list in the new folder is not the one that was named' 2 }
  $want = @{}; foreach ($l in [IO.File]::ReadAllLines($sums, $utf8)) { if ($l) { $want[$l.Substring(65).Replace('/', '\')] = $l.Substring(0, 64) } }
  # The first reading of a fresh copy can take minutes, because the virus scanner looks at every file
  Write-Step "Checking $($want.Count) files in the new folder. Uniroof goes on meanwhile"; $told = Get-Date
  $wrong = New-Object Collections.ArrayList; $have = 0; foreach ($f in [IO.Directory]::GetFiles($New, '*', 'AllDirectories')) { if (((Get-Date) - $told).TotalSeconds -ge 30) { Write-Step "$have checked"; $told = Get-Date }; $r = $f.Substring($New.Length + 1); if ($r -eq 'files.sha256') { continue }; if (-not $want.ContainsKey($r)) { [void]$wrong.Add("not on the list: $r") } else { $have++; if ((& $hash $f) -ne $want[$r]) { [void]$wrong.Add("damaged: $r") } } }
  if ($have -lt $want.Count) { [void]$wrong.Add("missing: $($want.Count - $have) files") }; if ($wrong.Count) { Write-Step ('In the new folder: ' + (($wrong | Select-Object -First 5) -join '; ')); Stop-Here "nothing changed: the new folder is not whole ($($wrong.Count) faults)" 2 }
  $version = Get-Version $New; Write-Step "The new folder is whole: $have files, version $version. In use now: $(Get-Version $Folder)"
  if ((Get-Version $Folder) -eq $version) { Stop-Here 'nothing changed: that version is in place already' 2 }
  $size = 0; foreach ($f in Get-ChildItem -LiteralPath $dataFolder -Recurse -File -Force -ErrorAction SilentlyContinue) { $size += $f.Length }
  foreach ($p in @(@($Folder, 0), @($dataFolder, $size))) { $d = New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($p[0])); $need = $p[1] + $FreeGB * 1GB; if ($d.AvailableFreeSpace -lt $need) { Stop-Here ("nothing changed: drive $($d.Name) has {0:n1} GB free, {1:n1} GB are needed" -f ($d.AvailableFreeSpace / 1GB), ($need / 1GB)) 2 } }
  Write-Step ('There is room. The data folder has {0:n0} MB.' -f ($size / 1MB))
  $main = Get-Main; if ($main) { $listened = Test-Listens $main.ProcessId; if ($me.SessionId -ne $main.SessionId) { Stop-Here 'nothing changed: this does not run in the session Uniroof is shown in' 2 }; Write-Step "Uniroof runs (process $($main.ProcessId), port $Port $(if ($listened) { 'open' } else { 'not open, as set there' }))" }
  elseif ($me.SessionId -eq 0) { Stop-Here 'nothing changed: nobody is signed in on the desktop here' 2 } else { Write-Step 'Uniroof does not run now.' }
  if ($First) {
    $until = (Get-Date).AddMinutes(3); do { $a = Get-Answer $New @('computer', $dataFolder, $First); if ($a -eq $version) { break }; Write-Step "$First answers: $a"; if ($a -notlike 'no answer*' -or (Get-Date) -ge $until) { break }; Start-Sleep -Seconds 10 } while ($true)
    if ($a -ne $version) { Stop-Here "nothing changed: $First does not answer with the new version" 2 }; Write-Step "$First answers with the new version."
  }
  if ($main) { Show-Waiting $New }
  # --- 2: close
  if ($main) {
    Start-Sleep -Seconds $Delay; $until = (Get-Date).AddMinutes($WaitMinutes); $told = $null
    while ($m = Get-Main) {
      if ((Get-Date) -ge $until) { Stop-Here "nothing changed: Uniroof did not close within $WaitMinutes minutes. A chat still works there, or waits for an answer; its window now shows the question about that" 2 }
      Show-Waiting $New; $w = [Uniroof.Win]::Window($m.ProcessId); $asked = $true; if ($w -ne [IntPtr]::Zero) { [Uniroof.Win]::Close($w) } # from here on it may be gone
      if ($null -eq $told -or ((Get-Date) - $told).TotalMinutes -ge 5) { Write-Step $(if ($told) { 'Still open: a chat works there. Asked again, every 20 seconds.' } else { 'Uniroof was asked to close.' }); $told = Get-Date }
      $t = (Get-Date).AddSeconds(20); while ((Get-Main) -and (Get-Date) -lt $t) { Start-Sleep -Milliseconds 500 }
    }
    $t = (Get-Date).AddSeconds(60); while (($left = @(Get-All)).Count -and (Get-Date) -lt $t) { Start-Sleep -Milliseconds 500 }
    if ($left.Count) { Restore-Old ('programs of it still run: ' + (($left | Select-Object -First 5 | ForEach-Object { $_.Name }) -join ', ')) }; Write-Step 'Uniroof is closed.'
  }
  $asked = $true
  if ($main -and $Wake) { try { $a = Get-Answer $New @('wake', $dataFolder, (Join-Path $Work 'waiting.json')) } catch { $a = $_.Exception.Message }; Write-Step "Chats added to those that get a message at the next start: $($a -replace '^ok ')" }
  # --- 3: a copy of the data
  $copy = "$dataFolder-before-$stamp"; robocopy $dataFolder $copy /E /XJ /R:3 /W:2 /MT:8 /NFL /NDL /NJH /NJS /NP | Out-Null; if ($LASTEXITCODE -ge 8) { Restore-Old "the data folder could not be copied ($LASTEXITCODE)" }; Write-Step "The data folder was copied to $copy"
  # --- 4: the new one in its place
  $old = "$Folder-old-$stamp"; Move-Folder $Folder $old; Write-Step "The old version is now $old"
  Move-Folder $New $Folder; $swapped = $true; Write-Step 'The new version has its place.'; $ran = $true; Start-Uniroof; Write-Step 'The new version was started.'
  # --- 5: is it up
  $miss = Wait-Up $version; if ($miss) { Restore-Old "after $UpSeconds seconds $miss" }
  Stop-Here "new version $version (window$(if ($listened) { ", port $Port" }) and version checked)" 0
} catch {
  $why = "$($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))"
  if (-not $asked) { Stop-Here "nothing changed: $why" 2 }
  try { Restore-Old $why } catch { # last: the old one is started from where it is, and only looked for by its path
    $why = $_.Exception.Message; $runs = { @(Get-Process Uniroof -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) }
    if ($old -and (Test-Path -LiteralPath $old)) { & $runs | Stop-Process -Force -ErrorAction SilentlyContinue; if ($ran) { Start-Sleep -Seconds 1; Restore-Data }; Use-Folder $old }
    for ($i = 0; $i -lt 2; $i++) { if (-not (& $runs).Count) { Start-Uniroof; Write-Step "The old version was started from $Folder" }; Start-Sleep -Seconds 10 }
    if ((& $runs).Count) { Stop-Here "old version (it runs from $Folder; its window and port could not be checked: $why)" 3 }; Stop-Here "not running: $why. Old version: $Folder" 4
  }
}
