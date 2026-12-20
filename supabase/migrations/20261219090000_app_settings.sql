-- App-wide switches the admin flips from /admin (src/lib/appSettings.js).
-- Everyone can read them — the login page needs them before anyone is
-- signed in — and only the admin account can change them.
--
-- email_sign_in: show "sign in with an emailed code" on the login page.
-- Off until the custom mail sender is set up in Supabase.

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

drop policy if exists "Anyone reads app settings" on public.app_settings;
create policy "Anyone reads app settings"
  on public.app_settings for select to anon, authenticated
  using (true);

drop policy if exists "Admin inserts app settings" on public.app_settings;
create policy "Admin inserts app settings"
  on public.app_settings for insert to authenticated
  with check ((auth.jwt() ->> 'email') = 'subhransu.kumar.mishra@gmail.com');

drop policy if exists "Admin updates app settings" on public.app_settings;
create policy "Admin updates app settings"
  on public.app_settings for update to authenticated
  using ((auth.jwt() ->> 'email') = 'subhransu.kumar.mishra@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'subhransu.kumar.mishra@gmail.com');

insert into public.app_settings (key, value)
values ('email_sign_in', 'false'::jsonb)
on conflict (key) do nothing;
