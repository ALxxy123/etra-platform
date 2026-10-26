<#
.SYNOPSIS
  Moves the DPAPI-protected backup passphrase into an independent vault WITHOUT printing it,
  and proves afterwards that the vault copy equals the local one.

.DESCRIPTION
  Mode Copy   : decrypts the DPAPI blob in memory, puts it on the clipboard for N seconds, then clears the clipboard.
                You paste it into the vault entry yourself (vault app / browser extension).
  Mode Verify : you copy the value back FROM the vault; the script compares it with the DPAPI value in memory
                (constant-time, prints only MATCH / MISMATCH + the structural checks), then clears the clipboard.

  Never run this in a recorded terminal session with screen sharing on. The script never writes the value to disk,
  the console, the transcript or the event log. Windows clipboard history (Win+V) and cloud clipboard must be OFF:
  the script refuses to run when it can detect them enabled.

.PARAMETER BlobPath  DPAPI file (default: the one created on 2026-10-16).
.PARAMETER Seconds   Clipboard lifetime in Copy mode (default 20).
#>
param(
  [Parameter(Mandatory)][ValidateSet('Copy', 'Verify')][string]$Mode,
  [string]$BlobPath = 'C:\Users\Gamer\.codex\.sandbox-secrets\etra-backup\backup-passphrase.dpapi',
  [ValidateRange(1, 300)][int]$Seconds = 20
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security, System.Windows.Forms

$history = (Get-ItemProperty 'HKCU:\Software\Microsoft\Clipboard' -ErrorAction SilentlyContinue).EnableClipboardHistory
$cloud = (Get-ItemProperty 'HKCU:\Software\Microsoft\Clipboard' -ErrorAction SilentlyContinue).EnableCloudClipboard
if ($history -eq 1 -or $cloud -eq 1) { throw 'Clipboard history/cloud clipboard is ON. Disable it in Settings > System > Clipboard, then retry.' }

$blob = [Convert]::FromBase64String(([IO.File]::ReadAllText($BlobPath)).Trim())
$raw = [Security.Cryptography.ProtectedData]::Unprotect($blob, $null, 'CurrentUser')
$copied = $false
$a = $null; $b = $null; $value = $null; $other = $null
try {
  $value = [Text.Encoding]::UTF8.GetString($raw)
  if ($value -match '[\r\n]') { throw 'The stored value contains a line break. Fix the source before escrow.' }

  if ($Mode -eq 'Copy') {
    [Windows.Forms.Clipboard]::SetText($value)
    $copied = $true
    "Copied. Paste into the vault now; the clipboard is cleared in $Seconds s."
    Start-Sleep -Seconds $Seconds
  }
  else {
    $other = [Windows.Forms.Clipboard]::GetText()
    [Windows.Forms.Clipboard]::Clear()
    if ($other -match '[\r\n]$') { 'Vault value has a trailing line break (this is what breaks gpg: strip it in the vault).' }
    $a = [Text.Encoding]::UTF8.GetBytes($value); $b = [Text.Encoding]::UTF8.GetBytes($other.TrimEnd("`r", "`n"))
    $diff = $a.Length -bxor $b.Length
    for ($i = 0; $i -lt [Math]::Min($a.Length, $b.Length); $i++) { $diff = $diff -bor ($a[$i] -bxor $b[$i]) }
    if ($diff -eq 0) { 'MATCH' } else { 'MISMATCH' }
  }
}
finally {
  try {
    # Clean up even when waiting is interrupted. Do not erase something copied later.
    if ($copied -and [Windows.Forms.Clipboard]::GetText() -ceq $value) {
      [Windows.Forms.Clipboard]::Clear()
      'Clipboard cleared.'
    }
  }
  finally {
    [Array]::Clear($raw, 0, $raw.Length)
    if ($null -ne $a) { [Array]::Clear($a, 0, $a.Length) }
    if ($null -ne $b) { [Array]::Clear($b, 0, $b.Length) }
    $value = $null; $other = $null
  }
}
