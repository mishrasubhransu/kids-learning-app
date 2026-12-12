import { createContext, useCallback, useContext, useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GUARDIAN_REQUIRED_FROM, GUARDIAN_WORDING_VERSION } from '../lib/authConfig';

const AuthContext = createContext({});

export const useAuth = () => useContext(AuthContext);

// ---- Guardian confirmation ------------------------------------------------
// Every new account ticks "I'm a parent or guardian, 18 or older" once,
// straight after its first sign-in (GuardianGate, shown by ProtectedRoute).
// The answer lives in guardian_confirmations with the server's timestamp;
// this device remembers a yes so later loads don't wait on the network.

const LS_GUARDIAN = 'guardianConfirmed-v1'; // { userId }

const guardianCached = (userId) => {
  try {
    return JSON.parse(localStorage.getItem(LS_GUARDIAN))?.userId === userId;
  } catch {
    return false;
  }
};

const cacheGuardian = (userId) => {
  try {
    localStorage.setItem(LS_GUARDIAN, JSON.stringify({ userId }));
  } catch {
    /* best-effort */
  }
};

// Accounts older than the question are never asked it
const guardianApplies = (createdAt) =>
  !GUARDIAN_REQUIRED_FROM ||
  !createdAt ||
  new Date(createdAt).getTime() >= new Date(GUARDIAN_REQUIRED_FROM).getTime();

const redirectTo = () => `${window.location.origin}/home`;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  // Server answer for one account: { userId, status: 'needed' | 'ok' }
  const [guardianState, setGuardianState] = useState(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
      }
    );

    return () => subscription.unsubscribe();
  }, []);

  const userId = user?.id ?? null;
  const createdAt = user?.created_at ?? null;

  // 'unknown' while the lookup is out, 'needed' until the box is ticked
  let guardian = 'unknown';
  if (userId) {
    if (!guardianApplies(createdAt) || guardianCached(userId)) guardian = 'ok';
    else if (guardianState?.userId === userId) guardian = guardianState.status;
  }
  const guardianLookupNeeded = Boolean(userId) && guardian === 'unknown';

  useEffect(() => {
    if (!guardianLookupNeeded) return undefined;
    let cancelled = false;
    supabase
      .from('guardian_confirmations')
      .select('confirmed_at')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (data) cacheGuardian(userId);
        // A failed lookup lets the family through for this load and asks
        // again next time — a network blip must not lock a child out
        setGuardianState({ userId, status: data || error ? 'ok' : 'needed' });
      });
    return () => {
      cancelled = true;
    };
  }, [guardianLookupNeeded, userId]);

  const confirmGuardian = useCallback(
    async (locale) => {
      if (!userId) return { error: new Error('Not signed in') };
      const { error } = await supabase.rpc('confirm_guardian', {
        p_wording_version: GUARDIAN_WORDING_VERSION,
        p_locale: locale ?? null,
      });
      if (error) return { error };
      cacheGuardian(userId);
      setGuardianState({ userId, status: 'ok' });
      return { error: null };
    },
    [userId]
  );

  const signInWithGoogle = () => {
    return supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: redirectTo() },
    });
  };

  // Dark until APPLE_SIGN_IN_ENABLED (lib/authConfig) — the provider has to
  // be switched on in Supabase first
  const signInWithApple = () => {
    return supabase.auth.signInWithOAuth({
      provider: 'apple',
      options: { redirectTo: redirectTo() },
    });
  };

  // Email sign-in is a typed code, not a link: a link opened from the mail
  // app lands in a different browser than the one the parent started in
  // (always, when they started inside Instagram). One call covers sign-up
  // and sign-in — an address Supabase hasn't seen gets an account, one it
  // has (including through Google) gets a code for that same account.
  // emailRedirectTo only matters if the email template still carries a link.
  const sendEmailCode = (email) => {
    return supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true, emailRedirectTo: redirectTo() },
    });
  };

  const verifyEmailCode = (email, token) => {
    return supabase.auth.verifyOtp({ email, token, type: 'email' });
  };

  const signOut = () => {
    return supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        guardian,
        confirmGuardian,
        signInWithGoogle,
        signInWithApple,
        sendEmailCode,
        verifyEmailCode,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
