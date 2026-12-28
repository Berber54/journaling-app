import { useEffect, useState, type ChangeEvent } from 'react';
import type { SyncStatus } from '../../shared/types';
import { APPEARANCE_OPTIONS, type AppearanceMode } from '../../shared/themes';
import { Sheet } from './Sheet';
import { Field, Row, Section, Switch } from './Form';
import { APP_EDITION, BIOMETRIC_DETAIL, BIOMETRIC_NAME, LOCK_KEYS, SYSTEM_APPEARANCE_OWNER, THIS_DEVICE } from '../lib/platform';

interface SettingsProps {
  onClose: () => void;
  appearance: AppearanceMode;
  onAppearanceChange: (mode: AppearanceMode) => void;
  showPreviews: boolean;
  onShowPreviewsChange: (show: boolean) => void;
  /** Suggestions may look through the Pictures folder. */
  photoSuggestions: boolean;
  onPhotoSuggestionsChange: (on: boolean) => void;
  syncStatus: SyncStatus & { triggerSync: () => Promise<unknown> };
  /** Open the export sheet with every entry ticked. */
  onExport: () => void;
  /** Fingerprint/face unlock was switched on or off, which the lock screen needs to know. */
  onBiometricChanged: () => void;
}

/** app_config key read by the main process (lockPolicy.ts): seconds, '0' = immediately. */
const LOCK_AFTER_KEY = 'lock_after';

const LOCK_AFTER_OPTIONS = [
  { value: '0', label: 'Immediately' },
  { value: '60', label: 'After 1 minute' },
  { value: '300', label: 'After 5 minutes' },
  { value: '900', label: 'After 15 minutes' },
  { value: '3600', label: 'After 1 hour' },
];

const MIN_PASSWORD_LENGTH = 6;

type PinStatus = 'idle' | 'busy' | 'success' | 'error' | 'short' | 'mismatch';

const PIN_ERRORS: Partial<Record<PinStatus, string>> = {
  error: 'The current password is incorrect.',
  short: `The new password needs at least ${MIN_PASSWORD_LENGTH} characters.`,
  mismatch: 'The new passwords don’t match.',
};

export default function Settings({
  onClose,
  appearance,
  onAppearanceChange,
  showPreviews,
  photoSuggestions,
  onPhotoSuggestionsChange,
  onShowPreviewsChange,
  syncStatus,
  onExport,
  onBiometricChanged,
}: SettingsProps) {
  const [version, setVersion] = useState('');

  // Lock
  const [lockAfter, setLockAfter] = useState('0');
  const [bioOsAvailable, setBioOsAvailable] = useState(false);
  const [bioEnabled, setBioEnabled] = useState(true);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pinStatus, setPinStatus] = useState<PinStatus>('idle');

  // Sync
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authStatus, setAuthStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [authMessage, setAuthMessage] = useState('');
  const [isConfigured, setIsConfigured] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const [url, user, configured, osBio, bioPref, after, appVersion] = await Promise.all([
        window.electronAPI.settingsGet('server_url'),
        window.electronAPI.settingsGet('username'),
        window.electronAPI.authIsConfigured(),
        window.electronAPI.biometricAvailable(),
        window.electronAPI.settingsGet('biometric_enabled'),
        window.electronAPI.settingsGet(LOCK_AFTER_KEY),
        window.electronAPI.appVersion(),
      ]);
      if (!active) return;
      if (url) setServerUrl(url);
      if (user) setUsername(user);
      setIsConfigured(configured);
      setBioOsAvailable(osBio);
      setBioEnabled(bioPref !== 'false');
      if (after && LOCK_AFTER_OPTIONS.some((o) => o.value === after)) setLockAfter(after);
      setVersion(appVersion);
    })();
    return () => { active = false; };
  }, []);

  const changeLockAfter = async (value: string) => {
    setLockAfter(value);
    await window.electronAPI.settingsSet(LOCK_AFTER_KEY, value);
  };

  const toggleBiometric = async (next: boolean) => {
    setBioEnabled(next);
    await window.electronAPI.settingsSet('biometric_enabled', next ? 'true' : 'false');
    onBiometricChanged();
  };

  const handleChangePassword = async () => {
    if (pinStatus === 'busy') return; // Enter was pressed twice
    if (newPassword.length < MIN_PASSWORD_LENGTH) return setPinStatus('short');
    if (newPassword !== confirmPassword) return setPinStatus('mismatch');
    setPinStatus('busy');
    const valid = await window.electronAPI.unlock(currentPassword);
    if (!valid.success) return setPinStatus('error');
    await window.electronAPI.setPin(newPassword);
    closePasswordForm();
    setPinStatus('success');
  };

  const closePasswordForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPinStatus('idle');
    setChangingPassword(false);
  };

  const cantSignIn = authStatus === 'loading' || !serverUrl || !username || !password;

  const authenticate = async (mode: 'login' | 'register') => {
    if (cantSignIn) return;
    setAuthStatus('loading');
    setAuthMessage('');
    try {
      if (mode === 'login') await window.electronAPI.authLogin(serverUrl, username, password);
      else await window.electronAPI.authRegister(serverUrl, username, password);
      setAuthStatus('success');
      setAuthMessage(mode === 'login' ? 'Logged in. Your entries will sync automatically.' : 'Account created and logged in.');
      setIsConfigured(true);
      setPassword('');
    } catch (err) {
      setAuthStatus('error');
      setAuthMessage((err as Error).message);
    }
  };

  /** Typing into a password box clears the last message. */
  const passwordInput = (set: (v: string) => void) => (e: ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setPinStatus('idle');
  };

  const lastSync = syncStatus.lastSync ? new Date(syncStatus.lastSync).toLocaleString() : 'Never';
  const waiting = syncStatus.pendingCount + syncStatus.pendingMediaCount;

  return (
    <Sheet title="Settings" onClose={onClose} width={600}>
      <Section title="Appearance">
        <div className="form-group">
          <Row label="Appearance">
            <div className="segmented" role="radiogroup" aria-label="Appearance">
              {APPEARANCE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={appearance === opt.id}
                  className={appearance === opt.id ? 'is-selected' : ''}
                  onClick={() => onAppearanceChange(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Row>
        </div>
        <p className="form-footnote">Automatic follows {SYSTEM_APPEARANCE_OWNER} light or dark mode. Saved on {THIS_DEVICE} only.</p>
      </Section>

      <Section title="Entries">
        <div className="form-group">
          <Row label="Show Previews" detail="Text and photos on the entry cards">
            <Switch on={showPreviews} onChange={onShowPreviewsChange} label="Show previews" />
          </Row>
        </div>
        <p className="form-footnote">Turn this off to list only titles and dates — handy if someone might glance at your screen.</p>
      </Section>

      <Section title="Suggestions">
        <div className="form-group">
          <Row label="Suggest From Photos" detail="Recent days in your Pictures folder">
            <Switch on={photoSuggestions} onChange={onPhotoSuggestionsChange} label="Suggest from photos" />
          </Row>
        </div>
        <p className="form-footnote">
          Photos are read on {THIS_DEVICE} only, and nothing is copied into Journal until you pick a day. Writing prompts are
          chosen here too — nothing you write is sent anywhere to make them.
        </p>
      </Section>

      <Section title="Lock">
        <div className="form-group">
          <Row label="Require Password" detail="After you leave the Journal window">
            <select className="form-select" value={lockAfter} onChange={(e) => changeLockAfter(e.target.value)} aria-label="Require password">
              {LOCK_AFTER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Row>
          {bioOsAvailable && (
            <Row label={BIOMETRIC_NAME} detail={BIOMETRIC_DETAIL}>
              <Switch on={bioEnabled} onChange={toggleBiometric} label={BIOMETRIC_NAME} />
            </Row>
          )}
          {!changingPassword ? (
            <button
              type="button"
              className="form-row form-row-button"
              onClick={() => {
                setChangingPassword(true);
                setPinStatus('idle');
              }}
            >
              Change Password…
            </button>
          ) : (
            <>
              <Field label="Current" type="password" placeholder="Required" value={currentPassword} autoFocus onChange={passwordInput(setCurrentPassword)} />
              <Field label="New" type="password" placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`} value={newPassword} onChange={passwordInput(setNewPassword)} />
              <Field
                label="Verify"
                type="password"
                placeholder="Repeat the new password"
                value={confirmPassword}
                onChange={passwordInput(setConfirmPassword)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleChangePassword(); }}
              />
              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={closePasswordForm}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => { void handleChangePassword(); }}
                  disabled={!currentPassword || !newPassword || pinStatus === 'busy'}
                >
                  Update Password
                </button>
              </div>
            </>
          )}
        </div>
        {pinStatus === 'success' ? (
          <p className="form-footnote is-success">Password updated.</p>
        ) : PIN_ERRORS[pinStatus] ? (
          <p className="form-footnote is-error">{PIN_ERRORS[pinStatus]}</p>
        ) : (
          <p className="form-footnote">Press {LOCK_KEYS} at any time to lock Journal straight away.</p>
        )}
      </Section>

      <Section title="Sync">
        {syncStatus.serverOutdated && (
          <p className="form-notice" role="status">
            Your server is running an older version. Entries and photos still sync, but journals, bookmarks and places
            will only reach your other devices once the server is updated.
          </p>
        )}
        {syncStatus.online && syncStatus.error && (
          <p className="form-notice" role="status">The last sync didn’t finish. {syncStatus.error}.</p>
        )}
        <div className="form-group">
          <Field label="Server" placeholder="http://192.168.1.50:3377" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} spellCheck={false} />
          <Field label="Username" placeholder="Required" value={username} onChange={(e) => setUsername(e.target.value)} spellCheck={false} />
          <Field
            label="Password"
            type="password"
            placeholder="Required"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void authenticate('login'); }}
          />
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={() => { void authenticate('login'); }} disabled={cantSignIn}>
              {authStatus === 'loading' ? 'Connecting…' : 'Log In'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { void authenticate('register'); }} disabled={cantSignIn}>
              Create Account
            </button>
          </div>
        </div>
        {authMessage ? (
          <p className={`form-footnote ${authStatus === 'error' ? 'is-error' : 'is-success'}`}>{authMessage}</p>
        ) : (
          <p className="form-footnote">
            {isConfigured
              ? 'Connected to your server. Entries sync automatically as you write.'
              : 'Connect to your own Journal server to keep entries in step across devices.'}
          </p>
        )}

        <div className="form-group" style={{ marginTop: 12 }}>
          <Row label="Status">
            <span className="form-row-value" style={{ color: syncStatus.online ? 'var(--success)' : 'var(--label-secondary)' }}>
              {syncStatus.syncing ? 'Syncing…' : syncStatus.online ? 'Online' : 'Offline'}
            </span>
          </Row>
          <Row label="Last Sync">
            <span className="form-row-value">{lastSync}</span>
          </Row>
          <Row label="Waiting to Sync">
            <span className="form-row-value">{waiting}</span>
          </Row>
          <button
            type="button"
            className="form-row form-row-button"
            onClick={() => { void syncStatus.triggerSync(); }}
            disabled={syncStatus.syncing || !syncStatus.online}
          >
            {syncStatus.syncing ? 'Syncing…' : 'Sync Now'}
          </button>
        </div>
      </Section>

      <Section title="Export">
        <div className="form-group">
          <button type="button" className="form-row form-row-button" onClick={onExport}>
            Export Entries…
          </button>
        </div>
        <p className="form-footnote">
          Save entries as Markdown, plain text or JSON — to keep a readable copy, move to another app, or hand to an AI
          tool of your choosing. Files are written straight from {THIS_DEVICE}; nothing is uploaded.
        </p>
      </Section>

      <Section title="About">
        <div className="form-group">
          <Row label={APP_EDITION}>
            <span className="form-row-value">{version ? `Version ${version}` : ''}</span>
          </Row>
        </div>
        <p className="form-footnote">
          Maps are drawn on {THIS_DEVICE} from Natural Earth data. Place names come from GeoNames (geonames.org), licensed
          under CC BY 4.0. Neither is contacted while you use Journal.
        </p>
      </Section>
    </Sheet>
  );
}
