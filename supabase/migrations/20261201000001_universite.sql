-- =====================================================================
-- Université (établissement) de chaque inscrit.
-- Les inscrits actuels étudient à l'Université Protestante de Lubumbashi (UPL) ;
-- d'autres universités rejoignent la plateforme. Information déclarative :
-- elle ne donne AUCUN droit (le rôle reste « etudiant », fixé par la base).
-- Script idempotent : il peut être relancé dans le SQL Editor sans risque.
-- Aucune donnée existante n'est supprimée.
-- =====================================================================

alter table public.profiles add column if not exists university text check (char_length(university) <= 160);

-- Comptes existants (créés avant cette question) : UPL.
update public.profiles set university = 'Université Protestante de Lubumbashi (UPL)' where university is null;

create index if not exists profiles_university_idx on public.profiles (university);

-- Création du profil : l'université déclarée à l'accès rapide est enregistrée (Google : demandée ensuite).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_avatar text := coalesce(m ->> 'avatar_url', m ->> 'picture');
  v_first text := nullif(left(btrim(coalesce(m ->> 'first_name', '')), 60), '');
  v_last text := nullif(left(btrim(coalesce(m ->> 'last_name', '')), 60), '');
  v_position text := case when m ->> 'position' in ('etudiant', 'enseignant', 'autre') then m ->> 'position' end;
  v_sex text := case when m ->> 'sex' in ('masculin', 'feminin') then m ->> 'sex' end;
  v_faculty text := nullif(left(btrim(coalesce(m ->> 'faculty', '')), 120), '');
  v_university text := nullif(left(btrim(regexp_replace(coalesce(m ->> 'university', ''), '[<>]', '', 'g')), 160), '');
begin
  insert into public.profiles (id, full_name, avatar_url, first_name, last_name, position, sex, faculty, university)
  values (
    new.id,
    left(coalesce(
      nullif(m ->> 'full_name', ''),
      nullif(m ->> 'name', ''),
      nullif(btrim(concat_ws(' ', v_first, v_last)), ''),
      ''
    ), 120),
    case when v_avatar ~ '^https://' then left(v_avatar, 500) else null end,
    v_first, v_last, v_position, v_sex, v_faculty, v_university
  );
  insert into public.user_roles (user_id, role) values (new.id, 'etudiant');
  return new;
end;
$$;
