import { net } from 'electron';
import { getConfig } from './database.js';
import { setOnlineStatus } from './syncService.js';

/**
 * Whether the server can be reached: checked at start and every 30 seconds by
 * asking its /api/health. The answer goes to the sync engine, which syncs as
 * soon as the server comes back.
 */

let timer: ReturnType<typeof setInterval> | null = null;

export function startNetworkMonitor(): void {
  if (timer) return;
  void checkConnectivity();
  timer = setInterval(checkConnectivity, 30_000);
  console.log('[network] Monitor started');
}

export function stopNetworkMonitor(): void {
  if (timer) clearInterval(timer);
  timer = null;
  console.log('[network] Monitor stopped');
}

async function checkConnectivity(): Promise<void> {
  const serverUrl = getConfig('server_url');
  if (!net.online || !serverUrl) {
    setOnlineStatus(false);
    return;
  }
  try {
    const response = await fetch(`${serverUrl.replace(/\/$/, '')}/api/health`, { signal: AbortSignal.timeout(5000) });
    setOnlineStatus(response.ok);
  } catch {
    setOnlineStatus(false);
  }
}
