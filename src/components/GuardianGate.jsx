import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrowserLocale } from '../context/LocaleContext';

// Shown once, straight after a new account's first sign-in (whichever way
// it signed in): the adult confirms they are a parent or guardian and 18 or
// older before anything else opens. ProtectedRoute renders this instead of
// the page while AuthContext's `guardian` is 'needed'; the answer is stored
// with the server's timestamp by confirm_guardian().

const GuardianGate = () => {
  const { confirmGuardian, signOut } = useAuth();
  const { locale, t } = useBrowserLocale();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!checked || busy) return;
    setBusy(true);
    setError(false);
    const { error: err } = await confirmGuardian(locale);
    if (err) {
      setError(true);
      setBusy(false);
    }
    // On success `guardian` flips to 'ok' and the page behind this opens
  };

  return (
    <div className="h-full overflow-y-auto bg-gradient-to-br from-indigo-100 via-purple-50 to-pink-100">
      <div className="min-h-full flex items-center justify-center p-4">
        <form
          onSubmit={submit}
          className="bg-white rounded-2xl shadow-xl p-6 sm:p-8 w-full max-w-md space-y-5"
          aria-labelledby="guardian-title"
        >
          <div>
            <h1 id="guardian-title" className="text-2xl font-bold text-gray-800">
              {t('guardian.title')}
            </h1>
            <p className="text-gray-600 mt-2">{t('guardian.body')}</p>
          </div>

          <label className="flex items-start gap-4 rounded-xl border-2 border-gray-200 p-4 cursor-pointer has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              required
              className="mt-0.5 h-7 w-7 shrink-0 accent-indigo-600"
            />
            <span className="text-lg font-semibold text-gray-800">{t('guardian.check')}</span>
          </label>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-base text-red-700 text-center">
              {t('guardian.error')}
            </p>
          )}

          <button
            type="submit"
            disabled={!checked || busy}
            aria-busy={busy}
            className="w-full min-h-14 flex items-center justify-center gap-3 rounded-xl text-lg font-semibold px-4 bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy && <Loader2 size={22} className="animate-spin" aria-hidden="true" />}
            {busy ? t('guardian.saving') : t('guardian.continue')}
          </button>

          <div className="text-center">
            <button
              type="button"
              onClick={() => signOut()}
              disabled={busy}
              className="min-h-11 px-2 text-base font-semibold text-gray-500 hover:text-gray-800"
            >
              {t('guardian.signOut')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default GuardianGate;
