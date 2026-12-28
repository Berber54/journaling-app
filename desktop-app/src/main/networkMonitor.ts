import { app, net } from 'electron';
import { getConfig } from './database.js';
import { serverAddress, setOnlineStatus, sync } from './syncService.js';

/**
 * Whether the server can be reached: checked at start, every 30 seconds, and on
 * coming back to the window (the computer may have slept) by asking its
 * /api/health. The answer goes to the sync engine, which syncs as soon as the
 * server comes back.
 */

let timer: ReturnType<typeof setInterval> | null = null;

export function startNetworkMonitor(): void {
  if (timer) return;
  void checkConnectivity();
  timer = setInterval(checkConnectivity, 30_000);
  // Then a sync, too: an entry left open here may have been added to on another
  // device, and going on in the old version would replace the new one.
  app.on('browser-window-focus', () => void checkConnectivity().then(sync));
  console.log('[network] Monitor started');
}

export function stopNetworkMonitor(): void {
  if (timer) clearInterval(timer);
  timer = null;
  console.log('[network] Monitor stopped');
}

async function checkConnectivity(): Promise<void> {
  const url = getConfig('server_url');
  const answers = net.online && !!url && (await isJournalServer(url));
  // (Unless another server has been signed in to meanwhile.)
  if (url === getConfig('server_url')) setOnlineStatus(answers);
}

/** On a strange network something else may answer, like a Wi-Fi login page. It mustn't be sent any words. */
async function isJournalServer(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${serverAddress(url)}/api/health`, { signal: AbortSignal.timeout(5000) });
    const answer = (await response.json()) as { status?: string } | null;
    return answer?.status === 'ok';
  } catch {
    return false;
  }
}
