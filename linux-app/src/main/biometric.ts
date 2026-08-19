// Linux has no standard biometric API (no equivalent to Windows Hello / Touch ID).
// These stubs keep the same interface as the Windows/Mac versions so ipcHandlers.ts,
// the preload and the renderer are all identical — biometrics simply report
// unavailable and the passphrase path is always used.

export async function checkBiometricAvailability(): Promise<boolean> {
  return false;
}

export async function verifyBiometric(reason = 'Unlock your journal'): Promise<boolean> {
  void reason;
  return false;
}
