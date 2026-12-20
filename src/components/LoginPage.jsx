import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ArrowLeft, Copy, ExternalLink, Loader2, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrowserLocale } from '../context/LocaleContext';
import { trackAuth } from '../lib/analytics';
import { classifyAuthError } from '../lib/authErrors';
import {
  APPLE_SIGN_IN_ENABLED,
  EMAIL_OTP_EXPIRY_S,
  EMAIL_OTP_LENGTH,
  RESEND_COOLDOWN_S,
} from '../lib/authConfig';
import { detectInAppBrowser, externalBrowserUrl } from '../lib/inAppBrowser';
import { useAppSetting } from '../lib/appSettings';
import { useCountdown } from './parent/inviteCode';

// Sign in / sign up. Three ways in:
//   Google — one tap, but Google refuses it inside embedded browsers
//   Apple  — built, dark until APPLE_SIGN_IN_ENABLED
//   Email  — type the address, type the code from the email; works anywhere
//
// A parent who tapped an ad is inside Instagram's (or Facebook's, TikTok's…)
// own browser, where the Google button would dead-end on a Google error
// page. There the email form leads and Google becomes a note that points at
// the phone's real browser.

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SS_IN_APP_LOGGED = 'authInAppLogged';

const BTN =
  'w-full min-h-14 flex items-center justify-center gap-3 rounded-xl text-lg font-semibold px-4 transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
const BTN_OUTLINE = `${BTN} bg-white border-2 border-gray-200 hover:border-gray-300 hover:bg-gray-50 text-gray-700`;
const BTN_PRIMARY = `${BTN} bg-indigo-600 hover:bg-indigo-700 text-white`;
const LINK = 'min-h-11 px-2 text-base font-semibold text-indigo-600 hover:text-indigo-800 disabled:text-gray-400';

const GoogleIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
  </svg>
);

const AppleIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0" fill="currentColor">
    <path d="M16.37 12.6c-.03-2.6 2.12-3.85 2.22-3.91-1.21-1.77-3.09-2.01-3.76-2.04-1.6-.16-3.12.94-3.93.94-.81 0-2.06-.92-3.39-.89-1.74.03-3.35 1.01-4.25 2.57-1.81 3.14-.46 7.79 1.3 10.34.86 1.25 1.89 2.65 3.24 2.6 1.3-.05 1.79-.84 3.36-.84 1.57 0 2.01.84 3.39.81 1.4-.03 2.29-1.27 3.14-2.53.99-1.45 1.4-2.85 1.42-2.92-.03-.01-2.72-1.04-2.74-4.13zM13.8 4.97c.72-.87 1.2-2.08 1.07-3.28-1.03.04-2.28.69-3.02 1.55-.66.77-1.24 2-1.09 3.18 1.15.09 2.32-.58 3.04-1.45z"/>
  </svg>
);

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Webviews often deny the async clipboard; the old path still works
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      el.remove();
      return ok;
    } catch {
      return false;
    }
  }
};

const LoginPage = () => {
  const { user, signInWithGoogle, signInWithApple, sendEmailCode, verifyEmailCode } = useAuth();
  const { t } = useBrowserLocale();
  // Read once per visit: where are we running?
  const [env] = useState(() => detectInAppBrowser());
  // Email codes are an admin switch (/admin → App switches), off until the
  // mail sender is set up. Off: Google (and Apple once enabled) only.
  const [emailSetting, emailLoaded] = useAppSetting('email_sign_in');
  const emailOn = emailSetting === true;
  // methods | email | code, or 'auto' until the parent moves: inside
  // Instagram & co. that's the email form (when on), elsewhere the methods
  const [pickedStep, setStep] = useState('auto');
  const step =
    pickedStep !== 'auto' ? pickedStep : env.inApp && emailOn ? 'email' : 'methods';
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(null); // google | apple | send | verify | resend
  const [sentAt, setSentAt] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(null);
  const [copied, setCopied] = useState(false);
  const cooldown = useCountdown(cooldownUntil);
  const emailRef = useRef(null);
  const codeRef = useRef(null);
  const verifying = useRef(false);

  const funnel = (event, meta = {}) =>
    trackAuth(event, { ...meta, in_app: env.inApp ? env.app : false });

  useEffect(() => {
    if (!env.inApp) return;
    try {
      if (sessionStorage.getItem(SS_IN_APP_LOGGED)) return;
      sessionStorage.setItem(SS_IN_APP_LOGGED, '1');
    } catch {
      /* no storage: log it anyway */
    }
    trackAuth('auth_in_app_browser', { app: env.app, os: env.os, in_app: env.app });
  }, [env]);

  // Put the cursor where the next thing gets typed — but only after the
  // parent has moved a step themself: popping the keyboard over the in-app
  // form before the page has been read is rude
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    if (step === 'code') codeRef.current?.focus();
    else if (step === 'email') emailRef.current?.focus();
  }, [step]);

  if (user) {
    return <Navigate to="/home" replace />;
  }

  const fail = (err, method, stage) => {
    const { reason, seconds } = classifyAuthError(err);
    funnel('auth_failed', { method, stage, reason, code: err?.code ?? null });
    setError(t(`login.err.${reason}`, { seconds }));
    return { reason, seconds };
  };

  const handleOAuth = async (method) => {
    setError('');
    setNotice('');
    setBusy(method);
    funnel('auth_method_chosen', { method });
    const { error: err } = await (method === 'apple' ? signInWithApple() : signInWithGoogle());
    if (err) {
      fail(err, method, 'redirect');
      setBusy(null);
    }
    // On success the OAuth redirect is underway — stay disabled until it lands
  };

  const chooseEmail = () => {
    setError('');
    setNotice('');
    funnel('auth_method_chosen', { method: 'email' });
    moved.current = true;
    setStep('email');
  };

  const cleanEmail = email.trim().toLowerCase();

  const requestCode = async (resend) => {
    if (busy) return;
    setError('');
    setNotice('');
    if (!EMAIL_RE.test(cleanEmail)) {
      setError(t('login.err.email_invalid'));
      return;
    }
    // In an in-app browser the form is already open, so sending the first
    // code is the moment email was chosen
    if (!resend && env.inApp) funnel('auth_method_chosen', { method: 'email' });
    moved.current = true;
    setBusy(resend ? 'resend' : 'send');
    funnel('auth_code_requested', { resend });
    const { error: err } = await sendEmailCode(cleanEmail);
    setBusy(null);
    if (err) {
      const { reason, seconds } = fail(err, 'email', resend ? 'resend' : 'send');
      if (reason === 'email_cooldown') {
        // A code for this address went out moments ago — it is still good
        setCooldownUntil(new Date(Date.now() + seconds * 1000).toISOString());
        if (!resend) {
          setError('');
          setSentAt((at) => at || Date.now());
          setStep('code');
        }
      }
      return;
    }
    setSentAt(Date.now());
    setCooldownUntil(new Date(Date.now() + RESEND_COOLDOWN_S * 1000).toISOString());
    setCode('');
    if (resend) setNotice(t('login.resent'));
    setStep('code');
  };

  const verify = async (value) => {
    if (verifying.current || value.length !== EMAIL_OTP_LENGTH) return;
    verifying.current = true;
    setError('');
    setNotice('');
    setBusy('verify');
    const { error: err } = await verifyEmailCode(cleanEmail, value);
    verifying.current = false;
    if (err) {
      setBusy(null);
      const { reason } = classifyAuthError(err);
      const expired =
        reason === 'code_invalid' && Date.now() - sentAt > EMAIL_OTP_EXPIRY_S * 1000;
      funnel('auth_failed', {
        method: 'email',
        stage: 'verify',
        reason: expired ? 'code_expired' : reason,
        code: err?.code ?? null,
      });
      setError(t(`login.err.${expired ? 'code_expired' : reason}`));
      codeRef.current?.focus();
      return;
    }
    // Signed in: the auth listener swaps this page for /home
    funnel('auth_code_verified');
  };

  const onCodeChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, EMAIL_OTP_LENGTH);
    setCode(digits);
    if (error) setError('');
    // The last digit (or a pasted / autofilled code) submits by itself
    if (digits.length === EMAIL_OTP_LENGTH) verify(digits);
  };

  const backToMethods = () => {
    setError('');
    setNotice('');
    setStep('methods');
  };

  const changeEmail = () => {
    setError('');
    setNotice('');
    setCode('');
    moved.current = true;
    setStep('email');
  };

  const openUrl = env.inApp ? externalBrowserUrl(window.location.href, env.os) : null;

  const copyLink = async () => {
    if (await copyText(window.location.href)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const oauthBusy = busy === 'google' || busy === 'apple';

  const googleButton = (
    <button
      type="button"
      onClick={() => handleOAuth('google')}
      disabled={Boolean(busy)}
      aria-busy={busy === 'google'}
      className={BTN_OUTLINE}
    >
      <GoogleIcon />
      {busy === 'google' ? t('login.signingIn') : t('login.google')}
    </button>
  );

  const appleButton = APPLE_SIGN_IN_ENABLED && (
    <button
      type="button"
      onClick={() => handleOAuth('apple')}
      disabled={Boolean(busy)}
      aria-busy={busy === 'apple'}
      className={`${BTN} bg-black hover:bg-gray-900 text-white`}
    >
      <AppleIcon />
      {busy === 'apple' ? t('login.signingIn') : t('login.apple')}
    </button>
  );

  const divider = (
    <div className="flex items-center gap-3 text-sm text-gray-400" aria-hidden="true">
      <span className="h-px flex-1 bg-gray-200" />
      {t('login.or')}
      <span className="h-px flex-1 bg-gray-200" />
    </div>
  );

  const emailForm = (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        requestCode(false);
      }}
    >
      <label htmlFor="login-email" className="block text-base font-semibold text-gray-700">
        {t('login.emailLabel')}
      </label>
      <input
        ref={emailRef}
        id="login-email"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (error) setError('');
        }}
        placeholder={t('login.emailPlaceholder')}
        disabled={oauthBusy || busy === 'send'}
        aria-invalid={Boolean(error)}
        aria-describedby="login-email-hint"
        className="w-full min-h-14 rounded-xl border-2 border-gray-200 px-4 text-lg text-gray-800 placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none"
      />
      <p id="login-email-hint" className="text-sm text-gray-500">
        {t('login.emailHint', { digits: EMAIL_OTP_LENGTH })}
      </p>
      <button type="submit" disabled={Boolean(busy)} aria-busy={busy === 'send'} className={BTN_PRIMARY}>
        {busy === 'send' ? (
          <Loader2 size={22} className="animate-spin" aria-hidden="true" />
        ) : (
          <Mail size={22} aria-hidden="true" />
        )}
        {busy === 'send' ? t('login.sending') : t('login.sendCode')}
      </button>
    </form>
  );

  const inAppNote = env.inApp && (
    <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900 space-y-3">
      <p>
        <span className="font-semibold">
          {env.appName ? t('login.inApp.note', { app: env.appName }) : t('login.inApp.noteGeneric')}
        </span>{' '}
        {t('login.inApp.how')}
      </p>
      <div className="flex flex-wrap gap-2">
        {openUrl && (
          <a
            href={openUrl}
            className="min-h-11 inline-flex items-center gap-2 rounded-lg bg-white border border-amber-300 px-3 font-semibold text-amber-900 hover:bg-amber-100"
          >
            <ExternalLink size={18} aria-hidden="true" />
            {t('login.inApp.open')}
          </a>
        )}
        <button
          type="button"
          onClick={copyLink}
          className="min-h-11 inline-flex items-center gap-2 rounded-lg bg-white border border-amber-300 px-3 font-semibold text-amber-900 hover:bg-amber-100"
        >
          <Copy size={18} aria-hidden="true" />
          <span aria-live="polite">{copied ? t('login.inApp.copied') : t('login.inApp.copy')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-full overflow-y-auto bg-gradient-to-br from-indigo-100 via-purple-50 to-pink-100">
      <div className="min-h-full flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-6 sm:p-8 w-full max-w-md space-y-5">
          <div className="text-center">
            <h1 className="text-3xl font-bold text-gray-800">ToddLearn</h1>
            <p className="text-gray-500 mt-2">
              {step === 'code' ? t('login.codeTitle') : t('login.subtitle')}
            </p>
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-base text-red-700 text-center">
              {error}
            </p>
          )}
          {notice && !error && (
            <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-base text-green-700 text-center">
              {notice}
            </p>
          )}

          {pickedStep === 'auto' && env.inApp && !emailLoaded && (
            <div className="flex justify-center py-6" aria-hidden="true">
              <Loader2 size={28} className="animate-spin text-gray-400" />
            </div>
          )}

          {step === 'methods' && !(pickedStep === 'auto' && env.inApp && !emailLoaded) && (
            <div className="space-y-3">
              {env.inApp && inAppNote}
              {googleButton}
              {appleButton}
              {emailOn && (
                <>
                  {divider}
                  <button type="button" onClick={chooseEmail} disabled={Boolean(busy)} className={BTN_OUTLINE}>
                    <Mail size={22} aria-hidden="true" className="shrink-0 text-indigo-600" />
                    {t('login.email')}
                  </button>
                </>
              )}
            </div>
          )}

          {step === 'email' && (
            <div className="space-y-4">
              {emailForm}
              {env.inApp ? (
                <>
                  {appleButton && divider}
                  {appleButton}
                  {inAppNote}
                </>
              ) : (
                <div className="text-center">
                  <button type="button" onClick={backToMethods} disabled={Boolean(busy)} className={LINK}>
                    <ArrowLeft size={18} className="inline -mt-0.5 mr-1" aria-hidden="true" />
                    {t('login.back')}
                  </button>
                </div>
              )}
            </div>
          )}

          {step === 'code' && (
            <form
              className="space-y-4"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                verify(code);
              }}
            >
              <p className="text-base text-gray-600 text-center break-words">
                {t('login.codeSentTo', { digits: EMAIL_OTP_LENGTH, email: cleanEmail })}
              </p>
              <label htmlFor="login-code" className="sr-only">
                {t('login.codeLabel', { digits: EMAIL_OTP_LENGTH })}
              </label>
              <input
                ref={codeRef}
                id="login-code"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                enterKeyHint="done"
                maxLength={EMAIL_OTP_LENGTH}
                value={code}
                onChange={onCodeChange}
                placeholder={'0'.repeat(EMAIL_OTP_LENGTH)}
                readOnly={busy === 'verify'}
                aria-invalid={Boolean(error)}
                className="w-full min-h-16 rounded-xl border-2 border-gray-200 text-center text-3xl font-mono tracking-[0.4em] pl-[0.4em] text-gray-800 placeholder:text-gray-300 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={Boolean(busy) || code.length !== EMAIL_OTP_LENGTH}
                aria-busy={busy === 'verify'}
                className={BTN_PRIMARY}
              >
                {busy === 'verify' && <Loader2 size={22} className="animate-spin" aria-hidden="true" />}
                {busy === 'verify' ? t('login.verifying') : t('login.verify')}
              </button>
              <p className="text-sm text-gray-500 text-center">{t('login.spamHint')}</p>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <button type="button" onClick={changeEmail} disabled={Boolean(busy)} className={LINK}>
                  {t('login.changeEmail')}
                </button>
                <button
                  type="button"
                  onClick={() => requestCode(true)}
                  disabled={Boolean(busy) || cooldown > 0}
                  className={LINK}
                >
                  {busy === 'resend'
                    ? t('login.sending')
                    : cooldown > 0
                      ? t('login.resendIn', { seconds: cooldown })
                      : t('login.resend')}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
