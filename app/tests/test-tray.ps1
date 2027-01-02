# Opens the real tray menu of the built app and presses Mute in it, twice. Own data folder, no main window, and the mouse pointer is not moved.
#   powershell -NoProfile -ExecutionPolicy Bypass -File app/tests/test-tray.ps1
# Windows closes a menu when another window gets the input, so this waits until nobody has touched the PC for 8 seconds (up to -Wait seconds; then it gives up with code 2).
# A small cat and the menu are on the screen for some seconds. The right click is the message Windows sends to a tray icon; Mute is chosen with its letter, as on a keyboard.
param([string]$Exe = (Join-Path $PSScriptRoot '..\dist\windows\Smudgel.exe'), [int]$Wait = 540)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class T { public delegate bool E(IntPtr h, IntPtr l); [DllImport("user32")] static extern bool EnumWindows(E e, IntPtr l); [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n); [DllImport("user32")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  public static IntPtr Find(uint pid, string part, bool seen) { IntPtr o = IntPtr.Zero; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p != pid || (seen && !IsWindowVisible(h))) return true; var s = new StringBuilder(128); GetClassName(h, s, 128); if (s.ToString().Contains(part)) { o = h; return false; } return true; }, IntPtr.Zero); return o; }
  [DllImport("user32")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l); [DllImport("user32")] static extern int GetMenuItemCount(IntPtr m); [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetMenuString(IntPtr m, uint i, StringBuilder s, int n, uint f); [DllImport("user32")] static extern uint GetMenuState(IntPtr m, uint i, uint f);
  [StructLayout(LayoutKind.Sequential)] struct L { public uint s, t; } [DllImport("user32")] static extern bool GetLastInputInfo(ref L l); public static uint Idle() { L l = new L(); l.s = 8; GetLastInputInfo(ref l); return (uint)Environment.TickCount - l.t; }
  // What the open menu shows, read from the menu itself: every line, a star in front of a ticked one.
  public static string[] Lines(IntPtr h) { IntPtr m = SendMessage(h, 0x1E1, IntPtr.Zero, IntPtr.Zero); var o = new List<string>(); for (uint i = 0; i < GetMenuItemCount(m); i++) { var s = new StringBuilder(128); GetMenuString(m, i, s, 128, 0x400); uint f = GetMenuState(m, i, 0x400); if (s.Length > 0) o.Add(((f & 0x10) == 0 && (f & 8) != 0 ? "*" : "") + s); } return o.ToArray(); }
  public static string All(uint pid) { var o = new List<string>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid) { var s = new StringBuilder(128); GetClassName(h, s, 128); o.Add(s.ToString()); } return true; }, IntPtr.Zero); return string.Join(", ", o); } }
'@
$until = (Get-Date).AddSeconds($Wait); while ([T]::Idle() -lt 8000) { if ((Get-Date) -gt $until) { 'not run: the PC was in use all the time'; exit 2 }; Start-Sleep -Milliseconds 500 }
$dir = Join-Path ([IO.Path]::GetTempPath()) ('smudgel-tray-' + [guid]::NewGuid().ToString('N').Substring(0, 8)); New-Item -ItemType Directory $dir | Out-Null; $file = Join-Path $dir 'settings.json'; $script:bad = 0
$set = '{"startWithComputer":false,"autostartAsked":true,"sound":true,"hotkey":"Ctrl+Alt+Shift+F9","hideInFullscreen":true,"hideWhileTyping":false,"showInScreenshots":false,"language":"en","activePetId":"ready:cat","lastAllowedPetId":"ready:cat","firstRunDone":true,"resting":false,"toy":"none"}'
[IO.File]::WriteAllText($file, $set)
function Show-Result($name, $pass, $more = '') { if (-not $pass) { $script:bad++ }; '{0} {1} {2}' -f $(if ($pass) { 'ok  ' } else { 'FAIL' }), $name, $more }
function Read-Sound { (Get-Content $file -Raw | ConvertFrom-Json).sound }
$p = Start-Process $Exe -ArgumentList '--data', $dir, '--no-main' -PassThru
try {
  $icon = [IntPtr]::Zero; foreach ($i in 1..60) { Start-Sleep -Milliseconds 250; $icon = [T]::Find($p.Id, 'tray_icon', $false); if ($icon -ne [IntPtr]::Zero) { break } }; Start-Sleep 2
  Show-Result 'the app has a tray icon' ($icon -ne [IntPtr]::Zero) $(if ($icon -eq [IntPtr]::Zero) { [T]::All($p.Id) })
  foreach ($want in $false, $true) {
    [void][T]::PostMessage($icon, 6002, [IntPtr]0, [IntPtr]0x204); [void][T]::PostMessage($icon, 6002, [IntPtr]0, [IntPtr]0x205) # right button down, up
    $menu = [IntPtr]::Zero; foreach ($i in 1..30) { Start-Sleep -Milliseconds 100; $menu = [T]::Find($p.Id, '#32768', $true); if ($menu -ne [IntPtr]::Zero) { break } }
    if ($menu -eq [IntPtr]::Zero) { Show-Result 'the menu opens' $false; break }
    $lines = @(); foreach ($i in 1..30) { Start-Sleep -Milliseconds 100; $now = [T]::Find($p.Id, '#32768', $true); if ($now -ne [IntPtr]::Zero) { $menu = $now }; $lines = @([T]::Lines($menu)); if ($lines.Count -gt 5) { break } }; Show-Result 'the menu opens' ($lines.Count -gt 5) ($lines -join ' | ')
    Show-Result $(if ($want) { 'Mute is ticked now' } else { 'Mute is there, not ticked' }) ($lines -ccontains $(if ($want) { '*Mute' } else { 'Mute' }))
    if (@($lines | Where-Object { $_ -match '^\*?M' }).Count -ne 1) { Show-Result 'only one line starts with M' $false; break }
    [void][T]::PostMessage($menu, 0x100, [IntPtr]0x4D, [IntPtr]0x00320001); foreach ($i in 1..20) { Start-Sleep -Milliseconds 150; if ((Read-Sound) -eq $want) { break } } # the M key, as on a keyboard
    Show-Result $(if ($want) { 'pressing Mute again brings the sound back' } else { 'pressing Mute switches the sound off' }) ((Read-Sound) -eq $want) ('sound: ' + (Read-Sound)); Start-Sleep -Milliseconds 500
  }
  Show-Result 'the app is still running' (-not $p.HasExited)
} finally { if (-not $p.HasExited) { & taskkill /F /T /PID $p.Id | Out-Null }; Start-Sleep -Milliseconds 700; Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue }
exit $script:bad
