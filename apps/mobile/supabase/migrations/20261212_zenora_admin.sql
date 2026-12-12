-- ZENORA DESIGN : accès administrateur à la liste des inscrits.
-- À exécuter une fois dans Supabase (SQL Editor) du projet « manassekito17-star's Project ».
-- Remplacez VOTRE_EMAIL@exemple.com par l'adresse de votre compte administrateur.

-- Liste des administrateurs (adresses e-mail). Personne ne peut la lire
-- ni la modifier depuis l'application : seulement depuis Supabase.
create table if not exists public.zenora_admins (
  email text primary key check (email = lower(email))
);
alter table public.zenora_admins enable row level security;
revoke all on public.zenora_admins from anon, authenticated;

-- Vrai si la personne connectée est un administrateur ZENORA
-- (compte e-mail confirmé, pas une session anonyme).
create or replace function public.zenora_est_admin()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     and exists (
       select 1 from public.zenora_admins a
       where a.email = lower(auth.jwt() ->> 'email')
     );
$$;
revoke execute on function public.zenora_est_admin() from public, anon;
grant execute on function public.zenora_est_admin() to authenticated;

-- Les administrateurs lisent tous les profils (lecture seule).
drop policy if exists "zenora_profils lecture administrateur" on public.zenora_profils;
create policy "zenora_profils lecture administrateur" on public.zenora_profils
  for select to authenticated using ((select public.zenora_est_admin()));

-- Votre adresse :
insert into public.zenora_admins (email) values (lower('VOTRE_EMAIL@exemple.com'))
on conflict do nothing;
