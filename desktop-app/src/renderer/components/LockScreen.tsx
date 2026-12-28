import { useState, useRef, useEffect, useCallback } from 'react';
import { AppIconTile, ArrowRight, FaceId, Fingerprint, LockFill } from './Icons';
import { useReturnFocus } from '../hooks/useReturnFocus';
import '../styles/lock.css';
import { BIOMETRIC_NAME, IS_MAC, LOCK_KEYS, THIS_DEVICE } from '../lib/platform';

interface LockScreenProps {
  hasPin: boolean;
  bioAvailable: boolean;
  onUnlock: (password: string) => Promise<boolean>;
  onSetPin: (password: string) => Promise<void>;
  onBiometric: () => Promise<boolean>;
}

/** Any characters are allowed: letters, numbers and symbols. */
const MIN_LENGTH = 6;

export default function LockScreen({ hasPin, bioAvailable, onUnlock, onSetPin, onBiometric }: LockScreenProps) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const [shaking, setShaking] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  useReturnFocus();

  const focusInput = useCallback(() => {
    setTimeout(() => inputRef.current?.focus(), 60);
  }, []);

  const triggerShake = useCallback(() => {
    setShaking(true);
    setTimeout(() => setShaking(false), 450);
  }, []);

  // Fingerprint or face unlock is never prompted on its own, only when asked for.
  useEffect(() => {
    inputRef.current?.focus();
    // Coming back to the window lands in the password field.
    const onFocus = () => inputRef.current?.focus();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const handleBiometric = useCallback(async () => {
    if (bioBusy) return;
    setBioBusy(true);
    setError('');
    try {
      const ok = await onBiometric();
      if (!ok) {
        setError(`${BIOMETRIC_NAME} was cancelled. Enter your password or try again.`);
        focusInput();
      }
    } finally {
      setBioBusy(false);
    }
  }, [bioBusy, onBiometric, focusInput]);

  const resetCreate = useCallback(() => {
    setPassword('');
    setConfirm('');
    setIsConfirming(false);
    focusInput();
  }, [focusInput]);

  /** Wait for the main process. If it fails, say so and leave the field usable. */
  const whileLoading = useCallback(async (work: () => Promise<void>) => {
    setLoading(true);
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSubmit = useCallback(async () => {
    if (loading) return;

    if (hasPin) {
      // ─── Unlock ───
      if (password.length === 0) return;
      await whileLoading(async () => {
        if (await onUnlock(password)) return;
        setError('Incorrect password. Try again.');
        triggerShake();
        setPassword('');
        focusInput();
      });
      return;
    }

    // ─── Create password ───
    if (!isConfirming) {
      if (password.length < MIN_LENGTH) {
        setError(`Use at least ${MIN_LENGTH} characters.`);
        triggerShake();
        return;
      }
      setError('');
      setIsConfirming(true);
      focusInput();
      return;
    }

    // Confirm step
    if (confirm !== password) {
      setError('Those passwords didn’t match. Start again.');
      triggerShake();
      resetCreate();
      return;
    }
    await whileLoading(() => onSetPin(password));
  }, [loading, hasPin, password, confirm, isConfirming, onUnlock, onSetPin, whileLoading, triggerShake, resetCreate, focusInput]);

  // One field does all three jobs: unlock, choose a password, and repeat it.
  const repeating = !hasPin && isConfirming;
  const currentValue = repeating ? confirm : password;
  const setCurrentValue = (v: string) => {
    setError('');
    if (repeating) setConfirm(v);
    else setPassword(v);
  };
  const fieldLabel = hasPin ? 'Password' : isConfirming ? 'Confirm password' : 'New password';

  const title = hasPin ? 'Journal Is Locked' : isConfirming ? 'Confirm Your Password' : 'Set Up Journal Lock';
  const subtitle = hasPin
    ? 'Enter your password to unlock.'
    : isConfirming
      ? 'Enter the same password again.'
      : `Choose a password to keep your journal private. Use at least ${MIN_LENGTH} characters — letters, numbers and symbols all work.`;

  return (
    <div className="lock-screen" role="dialog" aria-modal="true" aria-label={title}>
      <div className="lock-titlebar titlebar-drag" />

      <div className="lock-content">
        <AppIconTile size={88} className="lock-icon" />
        <h1 className="lock-title">{title}</h1>
        <p className="lock-subtitle">{subtitle}</p>

        {!hasPin && (
          <div className="lock-steps" aria-hidden="true">
            <span className={!isConfirming ? 'is-current' : 'is-done'} />
            <span className={isConfirming ? 'is-current' : ''} />
          </div>
        )}

        <form
          className={`lock-field ${shaking ? 'animate-shake' : ''} ${error ? 'is-error' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <LockFill size={15} className="lock-field-icon" />
          <input
            ref={inputRef}
            type={show ? 'text' : 'password'}
            className="lock-input"
            value={currentValue}
            placeholder={fieldLabel}
            onChange={(e) => setCurrentValue(e.target.value)}
            disabled={loading}
            autoComplete="off"
            spellCheck={false}
            aria-label={fieldLabel}
            aria-invalid={!!error}
          />
          <button
            type="button"
            className="lock-reveal"
            onClick={() => setShow((s) => !s)}
            tabIndex={-1}
            aria-label={show ? 'Hide password' : 'Show password'}
          >
            {show ? 'Hide' : 'Show'}
          </button>
          <button type="submit" className="lock-submit" disabled={loading || currentValue.length === 0} aria-label={hasPin ? 'Unlock' : 'Continue'}>
            {loading ? <span className="lock-spinner" /> : <ArrowRight size={17} strokeWidth={2.5} />}
          </button>
        </form>

        <p className="lock-error" role="alert">{error}</p>

        {hasPin && bioAvailable && (
          <button type="button" className="lock-bio" onClick={handleBiometric} disabled={bioBusy}>
            {IS_MAC ? <Fingerprint size={19} /> : <FaceId size={19} />}
            {bioBusy ? `Waiting for ${BIOMETRIC_NAME}…` : `Unlock with ${BIOMETRIC_NAME}`}
          </button>
        )}
      </div>

      <p className="lock-footnote">
        {hasPin
          ? `Journal locks when you leave the window. Press ${LOCK_KEYS} to lock it yourself.`
          : `Your password stays on ${THIS_DEVICE} — it’s never sent anywhere.`}
      </p>
    </div>
  );
}
