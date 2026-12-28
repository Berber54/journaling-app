import { useEffect, useState } from 'react';
import type { SyncStatus as SyncStatusData } from '../../shared/types';
import { Arrows, Cloud, CloudSlash } from './Icons';
import { THIS_DEVICE } from '../lib/platform';

function relative(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** One quiet line at the foot of the sidebar: is everything on the server? */
export default function SyncStatus({ status }: { status: SyncStatusData }) {
  const [now, setNow] = useState(() => Date.now());

  // Keep "2 min ago" honest without re-rendering the app every second.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  let icon = <Cloud size={15} />;
  let label: string;
  let tone = '';

  if (status.syncing) {
    icon = <Arrows size={15} />;
    tone = 'is-busy';
    label =
      status.transfer
        ? `${status.transfer.direction === 'upload' ? 'Uploading' : 'Downloading'} ${status.transfer.kind}… ${Math.round((status.transfer.done / Math.max(1, status.transfer.total)) * 100)}%`
        : 'Syncing…';
  } else if (!status.online) {
    icon = <CloudSlash size={15} />;
    tone = 'is-offline';
    label = `Offline — saved on ${THIS_DEVICE}`;
  } else if (status.error) {
    icon = <CloudSlash size={15} />;
    label = 'Sync problem — see Settings';
  } else if (status.pendingCount > 0 || status.pendingMediaCount > 0) {
    const n = status.pendingCount + status.pendingMediaCount;
    label = `${n} waiting to sync`;
  } else if (status.lastSync) {
    label = `Synced ${relative(status.lastSync, now)}`;
  } else {
    label = 'Not synced yet';
  }

  const tooltip = status.lastSync
    ? `Last sync: ${new Date(status.lastSync).toLocaleString()}`
    : 'This device hasn’t synced yet';

  return (
    <div className={`sync-status ${tone}`} title={tooltip} role="status">
      <span className={`sync-status-icon ${status.syncing ? 'is-spinning' : ''}`}>{icon}</span>
      <span className="sync-status-label">{label}</span>
    </div>
  );
}
