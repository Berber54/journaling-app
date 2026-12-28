import { execFile } from 'node:child_process';
import { systemPreferences } from 'electron';

/**
 * Fingerprint / face unlock: Windows Hello on Windows, Touch ID on a Mac.
 * Linux has no standard biometric API, so there it's simply unavailable.
 * Every failure resolves to false, so the password always remains the way in.
 */

export async function checkBiometricAvailability(): Promise<boolean> {
  try {
    if (process.platform === 'darwin') return systemPreferences.canPromptTouchID();
    if (process.platform === 'win32') return (await runPowerShell(AVAILABILITY_SCRIPT, 10_000)) === 'Available';
  } catch {
    // Treated as unavailable.
  }
  return false;
}

/** Show the system prompt; true only if the user is verified. */
export async function verifyBiometric(reason = 'Unlock your journal'): Promise<boolean> {
  try {
    if (process.platform === 'darwin') {
      await systemPreferences.promptTouchID(reason);
      return true;
    }
    // A generous timeout: the user has to physically authenticate.
    if (process.platform === 'win32') return (await runPowerShell(verifyScript(reason), 60_000)) === 'VERIFIED';
  } catch {
    // Cancelled or failed.
  }
  return false;
}

// ─── Windows Hello, through PowerShell ───────────────────────
// Electron has no Windows Hello API, so this drives WinRT's UserConsentVerifier
// from PowerShell — the same OS prompt Windows uses everywhere, offering
// whatever the user has enrolled (fingerprint, face or device PIN).

const PRELUDE = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $t) { $m = $asTaskGeneric.MakeGenericMethod($t); $task = $m.Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
[void][Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
`;

const AVAILABILITY_SCRIPT = PRELUDE + `
$avail = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
Write-Output "$avail"
`;

function verifyScript(reason: string): string {
  // Strip characters that could break out of the PowerShell string literal (curly quotes end one too).
  const safeReason = reason.replace(/["“”„`$\r\n]/g, '').slice(0, 120) || 'Unlock your journal';
  // The prompt attaches to the calling process's foreground window, and our
  // PowerShell host is hidden — so an invisible top-most window is brought to
  // the front first, which puts the prompt on top instead of behind.
  return PRELUDE + `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace JNative -Name U32 -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);'
$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.Width = 1; $form.Height = 1
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.Opacity = 0
$form.Show()
$form.Activate()
[void][JNative.U32]::SetForegroundWindow($form.Handle)
[System.Windows.Forms.Application]::DoEvents()
$res = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync("${safeReason}")) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
$form.Close()
if ($res -eq [Windows.Security.Credentials.UI.UserConsentVerificationResult]::Verified) { Write-Output 'VERIFIED' } else { Write-Output "DENIED:$res" }
`;
}

function runPowerShell(script: string, timeoutMs: number): Promise<string> {
  // -EncodedCommand takes UTF-16LE base64, which sidesteps all shell quoting.
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: timeoutMs, windowsHide: true },
      (err, stdout, stderr) => (err ? reject(new Error(stderr?.trim() || err.message)) : resolve(stdout.trim()))
    );
  });
}
