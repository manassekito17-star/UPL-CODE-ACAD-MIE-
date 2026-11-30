"use client";

import { useState } from "react";
import { OTHER_UNIVERSITY, UNIVERSITIES } from "@/lib/universities";
import { Field, inputClass } from "../ui";

/** « Dans quelle université étudiez-vous ? » : liste des universités, ou « Autre » à écrire. */
export function UniversityField({ defaultValue = "", idPrefix = "univ" }: { defaultValue?: string | null; idPrefix?: string }) {
  const known = !defaultValue || (UNIVERSITIES as readonly string[]).includes(defaultValue);
  const [choice, setChoice] = useState(known ? (defaultValue ?? "") : OTHER_UNIVERSITY);
  return (
    <>
      <Field label="Université (établissement)" htmlFor={`${idPrefix}-universite`} hint="Dans quelle université étudiez-vous ?">
        <select id={`${idPrefix}-universite`} name="university" required value={choice} onChange={(e) => setChoice(e.target.value)} className={inputClass}>
          <option value="" disabled>Choisissez votre université…</option>
          {UNIVERSITIES.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
          <option value={OTHER_UNIVERSITY}>Autre université (à préciser)</option>
        </select>
      </Field>
      {choice === OTHER_UNIVERSITY && (
        <Field label="Nom de votre université ou établissement" htmlFor={`${idPrefix}-universite-autre`}>
          <input id={`${idPrefix}-universite-autre`} name="university_other" required minLength={2} maxLength={160} defaultValue={known ? "" : (defaultValue ?? "")} className={inputClass} />
        </Field>
      )}
    </>
  );
}
