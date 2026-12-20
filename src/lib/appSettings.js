import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

// App-wide switches stored in the app_settings table: anyone reads them
// (the login page runs before sign-in), only the admin account can change
// them (RLS). Flipped from the /admin page.
//
// Each key's value when the table can't be read (offline, missing row):
// always the safe side.
export const APP_SETTING_DEFAULTS = {
  email_sign_in: false, // "sign in with an emailed code" on the login page
};

export async function fetchAppSetting(key) {
  const fallback = APP_SETTING_DEFAULTS[key];
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', key)
    .maybeSingle();
  if (error || !data) return fallback;
  return data.value;
}

export async function saveAppSetting(key, value) {
  const { error } = await supabase
    .from('app_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() });
  return { error };
}

// [value, loaded, set] — value is the default until the read lands
export function useAppSetting(key) {
  const [value, setValue] = useState(APP_SETTING_DEFAULTS[key]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    fetchAppSetting(key).then((v) => {
      if (!live) return;
      setValue(v);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [key]);

  const set = useCallback(
    async (next) => {
      const { error } = await saveAppSetting(key, next);
      if (!error) setValue(next);
      return { error };
    },
    [key]
  );

  return [value, loaded, set];
}
