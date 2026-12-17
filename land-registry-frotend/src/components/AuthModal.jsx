import { useEffect, useRef, useState } from 'react';
import { X, LogIn, UserPlus } from 'lucide-react';
import { PasswordField } from './ui.jsx';
import { useAuth } from '../context/useAuth.js';
import { api } from '../api/client.js';
import TurnstileWidget from './TurnstileWidget.jsx';

const inputStyle = {
  width: '100%',
  padding: '11px 14px',
  borderRadius: '8px',
  border: '1px solid rgba(56, 189, 248, 0.3)',
  background: 'rgba(2, 6, 23, 0.9)',
  color: '#fff',
  fontSize: '0.95rem',
  boxSizing: 'border-box',
};

const labelStyle = {
  display: 'block',
  fontSize: '0.8rem',
  color: '#94a3b8',
  marginBottom: '5px',
  textAlign: 'left',
};

export default function AuthModal({ open, onClose, initialMode = 'login' }) {
  const { login, register, error, setError, googleAuth, acceptSession, refreshUser } = useAuth();
  const dialogRef = useRef(null);
  const [resetToken, setResetToken] = useState(new URLSearchParams(window.location.hash.slice(1)).get('token') || '');
  const [mode, setMode] = useState(window.location.pathname === '/reset-password' ? 'reset' : initialMode);
  const [busy, setBusy] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  const [rememberMe, setRememberMe] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [pendingGoogleCredential, setPendingGoogleCredential] = useState('');
  const googleButtonRef = useRef(null);
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    email: sessionStorage.getItem('lrc.verificationEmail') || '',
    phone: '',
    nationalId: '',
    kraPin: '',
    residentialAddress: '',
    password: '',
    confirmPassword: '',
    mfaCode: '',
    emailCode: '',
    accountType: 'buyer',
  });
  const [mfaSetup, setMfaSetup] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    dialogRef.current?.querySelector('input')?.focus();
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!open || !['login', 'register'].includes(mode) || !clientId || !googleButtonRef.current) return undefined;
    let cancelled = false;
    let script = document.getElementById('google-identity-services');
    const renderGoogleButton = () => {
      if (cancelled || !window.google?.accounts?.id || !googleButtonRef.current) return;
      googleButtonRef.current.replaceChildren();
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          setBusy(true);
          setError(null);
          try {
            const session = await googleAuth({
              credential,
              ...(mode === 'register' ? { accountType: form.accountType } : {}),
              ...(mode === 'register' ? { phone: form.phone.trim(), nationalId: form.nationalId.trim(), kraPin: form.kraPin.trim().toUpperCase(), residentialAddress: form.residentialAddress.trim() } : {}),
              ...(mode === 'register' && captchaToken ? { captchaToken } : {}),
              rememberMe,
            });
            if (session.mfaEnrollmentRequired) setNotice('Google sign-in is unavailable for privileged accounts. Sign in with your password and authenticator code.');
            else if (mode === 'register' && !session.user.phone) setMode('googlePhone');
            else onClose();
          } catch (googleError) {
            if (googleError.code === 'MFA_REQUIRED') {
              setPendingGoogleCredential(credential);
              setForm((current) => ({ ...current, mfaCode: '' }));
              setCaptchaToken('');
              setCaptchaReset((value) => value + 1);
              setMode('googleMfa');
            } else {
              setError(googleError.message || 'Google sign-in failed. Please try again.');
            }
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleButtonRef.current, { theme: 'filled_blue', size: 'large', text: 'continue_with', shape: 'pill', width: Math.min(340, Math.max(220, googleButtonRef.current.clientWidth)) });
    };
    if (window.google?.accounts?.id) renderGoogleButton();
    else {
      if (!script) {
        script = document.createElement('script');
        script.id = 'google-identity-services';
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderGoogleButton, { once: true });
    }
    return () => { cancelled = true; script?.removeEventListener('load', renderGoogleButton); };
  }, [open, mode, form.accountType, form.phone, form.nationalId, form.kraPin, form.residentialAddress, captchaToken, rememberMe, googleAuth, setError, onClose]);

  if (!open) return null;

  const update = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const switchMode = (next) => {
    setMode(next);
    setError(null);
    setNotice('');
    setCaptchaToken('');
    setCaptchaReset((value) => value + 1);
    setMfaRequired(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    const isAuthSubmit = mode === 'register';
    const captchaConfigured = Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY);
    if (mode === 'register' && import.meta.env.PROD && !captchaConfigured) {
      setError('Human verification is not configured yet. Please try again later.');
      return;
    }
    if (isAuthSubmit && captchaConfigured && !captchaToken) {
      setError('Complete the human verification check first.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'googleMfa') {
        await googleAuth({ credential: pendingGoogleCredential, mfaCode: form.mfaCode, rememberMe });
        onClose();
      } else if (mode === 'login') {
        const result = await login(form.email, form.password, form.mfaCode, rememberMe);
        if (result.mfaEnrollmentRequired) setMode('mfaSetup');
        else onClose();
      } else if (mode === 'mfaSetup') {
        if (!mfaSetup) {
          const { data } = await api.setupMfa(form.password);
          setMfaSetup(data);
          setNotice('Add this secret to an authenticator app, then enter the current six-digit code.');
          return;
        }
        await api.enableMfa(form.mfaCode);
        setNotice('Multi-factor authentication enabled.');
        onClose();
      } else if (mode === 'googlePhone') {
        await api.updateProfile({ phone: form.phone.trim() });
        await refreshUser();
        onClose();
      } else if (mode === 'forgot') {
        await api.requestPasswordReset(form.email);
        setNotice('If an active account matches that address, a reset link will be sent.');
      } else if (mode === 'reset') {
        if (form.password !== form.confirmPassword) throw new Error('Passwords do not match');
        await api.resetPassword(resetToken, form.password);
        setNotice('Password reset. You can now sign in.');
        setMode('login');
        window.history.replaceState({}, '', '/');
      } else if (mode === 'verify') {
        const { data } = await api.verifyEmailCode(form.email, form.emailCode);
        acceptSession(data);
        setNotice('Email verified. Your account is ready.');
        setForm((prev) => ({ ...prev, password: '', emailCode: '' }));
        sessionStorage.removeItem('lrc.verificationEmail');
        window.history.pushState({}, '', '/');
        onClose();
      } else if (mode === 'register') {
        if (form.password !== form.confirmPassword) {
          throw new Error('Passwords do not match');
        }
        const payload = {
          fullName: form.fullName,
          email: form.email,
          password: form.password,
          phone: form.phone.trim(),
          nationalId: form.nationalId.trim(),
          kraPin: form.kraPin.trim().toUpperCase(),
          residentialAddress: form.residentialAddress.trim(),
          accountType: form.accountType,
          ...(captchaToken ? { captchaToken } : {}),
        };
        const result = await register(payload);
        if (result.verificationRequired) {
          if (!result.emailSent) throw new Error('Email not sent. Please try again.');
          sessionStorage.setItem('lrc.verificationEmail', form.email);
          window.history.pushState({}, '', '/verify-email');
          setNotice(`Email sent to ${form.email}. Check your inbox for the six-digit verification code.`);
          setMode('verify');
          return;
        }
        onClose();
      }
    } catch (submitError) {
      if (mode === 'login' && submitError.code === 'MFA_REQUIRED') {
        if (mfaRequired) {
          setError('That code was not accepted. Enter the current six-digit code from your authenticator app.');
          setNotice('');
        } else {
          setMfaRequired(true);
          setForm((current) => ({ ...current, mfaCode: '' }));
          setError(null);
          setNotice('Password accepted. Enter the current six-digit code from your authenticator app to finish signing in.');
        }
      } else {
        setError(submitError.message);
      }
      // Error is surfaced by the auth context / thrown validation message below.
    } finally {
      setBusy(false);
      if (isAuthSubmit) {
        setCaptchaToken('');
        setCaptchaReset((value) => value + 1);
      }
    }
  };

  const localError = form.password && form.confirmPassword && form.password !== form.confirmPassword;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(2, 6, 23, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'max(0.5rem, env(safe-area-inset-top)) max(0.5rem, env(safe-area-inset-right)) max(0.5rem, env(safe-area-inset-bottom)) max(0.5rem, env(safe-area-inset-left))',
        overflowY: 'auto',
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : mode === 'verify' ? 'Verify email' : mode === 'forgot' ? 'Recover account' : mode === 'reset' ? 'Reset password' : mode === 'googlePhone' ? 'Complete your profile' : mode === 'googleMfa' ? 'Authenticator verification' : 'Authenticator setup'}
        onClick={(event) => event.stopPropagation()}
        style={{
          width: ['login', 'register'].includes(mode) ? 'min(96vw, 1100px)' : 'min(100%, 560px)',
          maxWidth: ['login', 'register'].includes(mode) ? '1100px' : '560px',
          maxHeight: 'calc(100dvh - 1rem)',
          overflowY: 'auto',
          boxSizing: 'border-box',
          background: 'rgba(15, 23, 42, 0.98)',
          border: '1px solid rgba(56, 189, 248, 0.3)',
          borderRadius: '4px',
          padding: 'clamp(0.85rem, 3vw, 1.5rem)',
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.6)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#fff' }}>
            {mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : mode === 'verify' ? 'Verify your email' : mode === 'forgot' ? 'Recover account' : mode === 'reset' ? 'Reset password' : mode === 'googlePhone' ? 'Complete your profile' : mode === 'googleMfa' ? 'Authenticator verification' : 'Authenticator setup'}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        {(mode === 'login' || mode === 'register') && <div style={{ display: 'flex', gap: '8px', marginBottom: '1.25rem' }}>
          <button
            type="button"
            onClick={() => switchMode('login')}
            style={{
              flex: 1,
              padding: '8px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: mode === 'login' ? '#38bdf8' : 'transparent',
              background: mode === 'login' ? 'rgba(56, 189, 248, 0.2)' : 'transparent',
              color: mode === 'login' ? '#38bdf8' : '#cbd5e1',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <LogIn size={16} /> Sign in
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            style={{
              flex: 1,
              padding: '8px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: mode === 'register' ? '#38bdf8' : 'transparent',
              background: mode === 'register' ? 'rgba(56, 189, 248, 0.2)' : 'transparent',
              color: mode === 'register' ? '#38bdf8' : '#cbd5e1',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <UserPlus size={16} /> Register
          </button>
        </div>}

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {mode === 'register' && (
            <div>
              <label style={labelStyle}>Full name</label>
              <input
                style={inputStyle}
                value={form.fullName}
                onChange={update('fullName')}
                required
                minLength={2}
                maxLength={120}
                placeholder="Jane Doe"
              />
            </div>
          )}

          {mode === 'register' && <>
            <div><label style={labelStyle}>Registered phone number</label><input style={inputStyle} type="tel" autoComplete="tel" pattern="\+?[0-9]{9,15}" title="Enter 9–15 digits, optionally starting with +." value={form.phone} onChange={update('phone')} required placeholder="+254712345678" /></div>
            <div><label style={labelStyle}>National ID number</label><input style={inputStyle} inputMode="numeric" pattern="[0-9]{7,8}" minLength={7} maxLength={8} autoComplete="off" value={form.nationalId} onChange={update('nationalId')} required placeholder="7 or 8 digit National ID" /></div>
            <div><label style={labelStyle}>KRA PIN</label><input style={inputStyle} autoCapitalize="characters" pattern="[A-Za-z][0-9]{9}[A-Za-z]" maxLength={11} value={form.kraPin} onChange={update('kraPin')} required placeholder="A123456789Z" /></div>
            <div><label style={labelStyle}>Residential address</label><textarea style={inputStyle} minLength={5} maxLength={500} autoComplete="street-address" value={form.residentialAddress} onChange={update('residentialAddress')} required placeholder="Your residential address" /></div>
          </>}

          {mode === 'googleMfa' && <div><p style={{ color: '#cbd5e1', lineHeight: 1.6, margin: 0 }}>Enter the current six-digit code from your authenticator app to continue with Google.</p><label style={labelStyle}>Authenticator app code</label><input style={{ ...inputStyle, textAlign: 'center', letterSpacing: '0.45rem', fontSize: '1.2rem' }} inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" maxLength={6} value={form.mfaCode} onChange={update('mfaCode')} required /></div>}

          {mode !== 'reset' && mode !== 'mfaSetup' && mode !== 'googlePhone' && mode !== 'googleMfa' && <div>
            <label style={labelStyle}>Email</label>
            <input
              style={inputStyle}
              type="email"
              value={form.email}
              onChange={update('email')}
              required
              placeholder="jane@example.test"
            />
          </div>}

          {mode === 'reset' && <div><label style={labelStyle}>Reset token</label><input style={inputStyle} value={resetToken} onChange={(event) => setResetToken(event.target.value)} required /></div>}
          {mode === 'verify' && <div><p style={{ color: '#cbd5e1', lineHeight: 1.6, margin: 0 }}>Enter the six-digit verification code sent to <strong>{form.email || 'your email address'}</strong>.</p><label style={labelStyle}>Email verification code</label><input style={{ ...inputStyle, textAlign: 'center', letterSpacing: '0.55rem', fontSize: '1.4rem', fontWeight: 700 }} inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" maxLength={6} value={form.emailCode} onChange={update('emailCode')} required /></div>}

          {mode === 'register' && (
            <div>
              <label style={labelStyle}>I am registering as</label>
              <select style={inputStyle} value={form.accountType} onChange={update('accountType')} required>
                <option value="buyer">Buyer</option>
                <option value="seller">Seller</option>
                <option value="buyer_seller">Buyer and seller</option>
                <option value="investor">Property investor</option>
                <option value="broker">Broker (buy and resell)</option>
              </select>
            </div>
          )}

          {mode === 'googlePhone' && <div>
            <p style={{ color: '#cbd5e1', lineHeight: 1.6, margin: '0 0 0.75rem' }}>Your Google account is connected. Add a phone number to complete your profile.</p>
            <label style={labelStyle}>Phone number</label>
            <input
              style={inputStyle}
              type="tel"
              value={form.phone}
              onChange={update('phone')}
              required
              pattern="\+?[0-9]{9,15}"
              title="Enter 9–15 digits, optionally starting with +. For Kenya, use 0712345678 or +254712345678."
              placeholder="+254712345678"
              autoComplete="tel"
            />
            <p style={{ color: '#94a3b8', fontSize: '0.75rem', margin: '5px 0 0', textAlign: 'left' }}>For Kenya, enter 0712345678 or +254712345678. Don’t include spaces or hyphens.</p>
          </div>}

          {mode === 'register' && (
            <div>
              <label style={labelStyle}>Phone *</label>
              <input
                style={inputStyle}
                type="tel"
                value={form.phone}
                onChange={update('phone')}
                required
                pattern="\+?[0-9]{9,15}"
                title="Use digits only: Kenyan local format 0712345678 or international format +254712345678. Do not add spaces or hyphens."
                placeholder="+254700000000"
              />
              <p style={{ color: '#94a3b8', fontSize: '0.75rem', margin: '5px 0 0', textAlign: 'left' }}>
                Use 0712345678 or +254712345678. Enter digits only, with no spaces or hyphens.
              </p>
            </div>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'reset' || (mode === 'mfaSetup' && !mfaSetup)) && (
            <PasswordField
              label={mode === 'login' ? 'Password' : mode === 'mfaSetup' ? 'Confirm your password' : 'Password'}
              value={form.password}
              onChange={update('password')}
              inputStyle={inputStyle}
              required
              minLength={mode === 'register' || mode === 'reset' ? 10 : 1}
              maxLength={128}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          )}

          {mode === 'login' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#cbd5e1', fontSize: '0.84rem', textAlign: 'left' }}>
              <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
              Remember me on this device (up to 30 days)
            </label>
          )}

          {mode === 'login' && mfaRequired && <div>
            <label style={labelStyle}>Authenticator app code</label>
            <input style={inputStyle} inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" maxLength={6} value={form.mfaCode} onChange={update('mfaCode')} required aria-describedby="mfa-code-help" />
            <p id="mfa-code-help" style={{ color: '#94a3b8', fontSize: '0.75rem', margin: '5px 0 0' }}>Enter the current six-digit code from your authenticator app.</p>
          </div>}
          {mode === 'mfaSetup' && <div style={{ color: '#cbd5e1', fontSize: '0.9rem', overflowWrap: 'anywhere' }}>
            <p>Privileged accounts must enroll an authenticator before using registry functions.</p>
            {mfaSetup && <><p><strong>Secret:</strong> {mfaSetup.secret}</p><p>Authenticator URI: {mfaSetup.otpauthUrl}</p><label style={labelStyle}>Six-digit code</label><input style={inputStyle} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={form.mfaCode} onChange={update('mfaCode')} required /></>}
          </div>}

          {(mode === 'register' || mode === 'reset') && (
            <div>
              <PasswordField
                label="Confirm password"
                value={form.confirmPassword}
                onChange={update('confirmPassword')}
                required
                inputStyle={inputStyle}
                autoComplete="new-password"
              />
            </div>
          )}

          {mode === 'register' && import.meta.env.VITE_TURNSTILE_SITE_KEY && (
            <TurnstileWidget action="register" onToken={setCaptchaToken} resetSignal={captchaReset} />
          )}
          {mode === 'register' && import.meta.env.PROD && !import.meta.env.VITE_TURNSTILE_SITE_KEY && (
            <p role="status" style={{ color: '#fbbf24', fontSize: '0.8rem', margin: 0 }}>Human verification is not configured. Registration will be unavailable until the site key is added.</p>
          )}

          {(mode === 'login' || mode === 'register') && import.meta.env.VITE_GOOGLE_CLIENT_ID && (
            <>
              <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#94a3b8', fontSize: '0.75rem' }}><span style={{ height: 1, flex: 1, background: 'rgba(148,163,184,.35)' }} />OR CONTINUE WITH<span style={{ height: 1, flex: 1, background: 'rgba(148,163,184,.35)' }} /></div>
              <div ref={googleButtonRef} style={{ display: 'flex', justifyContent: 'center', minHeight: 42 }} />
              {mode === 'register' && <p style={{ color: '#94a3b8', fontSize: '0.72rem', margin: 0, textAlign: 'center' }}>Your phone number and identity details are saved to your profile so land registration can autofill them.</p>}
            </>
          )}

          {(error || localError) && (
            <div style={{ color: '#fca5a5', fontSize: '0.85rem', textAlign: 'left' }}>
              {localError ? 'Passwords do not match' : error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            style={{
              marginTop: '0.25rem',
              background: busy ? '#0e7490' : '#38bdf8',
              color: '#0f172a',
              border: 'none',
              padding: '11px',
              borderRadius: '8px',
              fontWeight: 'bold',
              fontSize: '0.95rem',
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : mode === 'googleMfa' ? 'Verify code and continue' : mode === 'verify' ? 'Verify email' : mode === 'forgot' ? 'Send recovery link' : mode === 'reset' ? 'Reset password' : mode === 'mfaSetup' ? (mfaSetup ? 'Enable MFA' : 'Begin MFA setup') : mode === 'googlePhone' ? 'Save phone number and continue' : 'Create account'}
          </button>
        </form>

        {notice && <p role="status" style={{ color: '#86efac', fontSize: '0.85rem' }}>{notice}</p>}
        {mode === 'login' && <button type="button" onClick={() => switchMode('forgot')} style={{ marginTop: '0.8rem', background: 'none', border: 0, color: '#7dd3fc', cursor: 'pointer' }}>Forgot password?</button>}
        {(mode === 'login' || mode === 'verify') && <button type="button" disabled={resendBusy} onClick={async () => { setResendBusy(true); setError(null); setNotice(''); try { const { data } = await api.requestEmailVerification(form.email); if (data.emailSent) setNotice(`Email sent to ${form.email}. Check your inbox for the verification code.`); else setError('Email not sent. Please try again.'); } catch { setError('Email not sent. Please try again.'); } finally { setResendBusy(false); } }} style={{ display: 'block', marginTop: '0.5rem', background: 'none', border: 0, color: '#7dd3fc', cursor: resendBusy ? 'wait' : 'pointer', opacity: resendBusy ? 0.65 : 1 }}>{resendBusy ? 'Sending code…' : mode === 'verify' ? 'Resend code' : 'Resend verification code'}</button>}
        {mode === 'forgot' && <button type="button" onClick={() => switchMode('login')} style={{ marginTop: '0.8rem', background: 'none', border: 0, color: '#7dd3fc', cursor: 'pointer' }}>Return to sign in</button>}

        {mode === 'register' && (
          <p style={{ color: '#94a3b8', fontSize: '0.75rem', margin: '0.9rem 0 0 0', textAlign: 'left' }}>
            Password needs 10+ characters with uppercase, lowercase and a number. This account category does not grant registry staff permissions.
          </p>
        )}
      </div>
    </div>
  );
}
