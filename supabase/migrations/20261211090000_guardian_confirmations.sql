-- "I'm a parent or guardian, 18 or older" — asked once per account, straight
-- after its first sign-in (src/components/GuardianGate.jsx), whichever way
-- the account signed in. One row per account = that account said yes; the
-- row keeps when, which wording it agreed to and the language it was shown
-- in. Accounts created before the question existed have no row and are not
-- asked (GUARDIAN_REQUIRED_FROM in src/lib/authConfig.js).
--
-- Rows are written only through confirm_guardian(), so confirmed_at is
-- always the server's clock and a confirmation can never be edited or
-- backdated from the client. Deleting the account deletes its row.

create table if not exists public.guardian_confirmations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  confirmed_at timestamptz not null default now(),
  -- which text the box carried (GUARDIAN_WORDING_VERSION)
  wording_version text not null,
  -- UI language the sentence was shown in
  locale text
);

alter table public.guardian_confirmations enable row level security;

drop policy if exists "Users read own guardian confirmation" on public.guardian_confirmations;
create policy "Users read own guardian confirmation"
  on public.guardian_confirmations for select to authenticated
  using (auth.uid() = user_id);

-- No insert/update/delete policies: the function below is the only writer.

create or replace function public.confirm_guardian(
  p_wording_version text,
  p_locale text default null
)
returns timestamptz
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if coalesce(trim(p_wording_version), '') = '' then
    raise exception 'Missing wording version';
  end if;
  -- The first yes stands; asking again never moves the timestamp
  insert into public.guardian_confirmations (user_id, wording_version, locale)
  values (auth.uid(), left(trim(p_wording_version), 40), left(p_locale, 12))
  on conflict (user_id) do nothing;
  select confirmed_at into v_at
    from public.guardian_confirmations
   where user_id = auth.uid();
  return v_at;
end;
$$;

revoke execute on function public.confirm_guardian(text, text) from public, anon;
grant execute on function public.confirm_guardian(text, text) to authenticated;
