-- ZENORA DESIGN : profils des utilisateurs de l'éditeur, séparés de l'académie.
-- Déjà appliquée le 12/12/2026 au projet « manassekito17-star's Project » (copie pour l'historique).
create table if not exists public.zenora_profils (
  id uuid primary key references auth.users (id) on delete cascade,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  prenom text not null check (char_length(btrim(prenom)) between 1 and 60),
  poste text not null check (char_length(btrim(poste)) between 2 and 80),
  province text not null check (province in (
    'Kinshasa','Kongo-Central','Kwango','Kwilu','Mai-Ndombe','Kasaï','Kasaï-Central','Kasaï-Oriental',
    'Lomami','Sankuru','Maniema','Sud-Kivu','Nord-Kivu','Ituri','Haut-Uele','Tshopo','Bas-Uele',
    'Nord-Ubangi','Mongala','Sud-Ubangi','Équateur','Tshuapa','Tanganyika','Haut-Lomami','Lualaba','Haut-Katanga')),
  telephone text not null check (telephone ~ '^\+?[0-9]{9,15}$'),
  consentement_le timestamptz not null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
alter table public.zenora_profils enable row level security;
create policy "zenora_profils lecture du sien" on public.zenora_profils
  for select to authenticated using ((select auth.uid()) = id);
create policy "zenora_profils création du sien" on public.zenora_profils
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "zenora_profils modification du sien" on public.zenora_profils
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
revoke all on public.zenora_profils from anon;
grant select, insert, update on public.zenora_profils to authenticated;
-- Le déclencheur public.handle_new_user() de l'académie ignore désormais les
-- inscriptions dont la métadonnée app vaut 'zenora' (pas de profil ni de rôle « étudiant »).
