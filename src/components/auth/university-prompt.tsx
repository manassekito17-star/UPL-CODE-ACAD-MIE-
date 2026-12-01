"use client";

import { useActionState, useEffect, useState } from "react";
import { saveUniversity } from "@/app/profil/actions";
import { Button, Notice } from "../ui";
import { UniversityField } from "./university-field";

const LATER_KEY = "zentech:universite:plus-tard";

/**
 * Compte sans université (inscription avec Google…) : on demande dans quelle université
 * la personne étudie. « Plus tard » : la question revient à la prochaine visite.
 */
export function UniversityPrompt() {
  const [state, action, pending] = useActionState(saveUniversity, {});
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let later = false;
    try {
      later = sessionStorage.getItem(LATER_KEY) === "1";
    } catch {
      /* stockage indisponible */
    }
    // Affichée après le montage (choix « Plus tard » gardé pour cette visite).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(later);
  }, []);
  if (hidden || state.success) return null;
  return (
    <div className="fixed inset-0 z-[600] grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Votre université" data-testid="question-universite">
      <form action={action} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 text-nuit-900 shadow-2xl">
        <div>
          <h2 className="text-lg font-bold">Dans quelle université étudiez-vous ?</h2>
          <p className="mt-1 text-sm text-gris-700">ZENTECH accueille des étudiants de plusieurs universités. Indiquez la vôtre : vous pourrez la modifier dans « Mon profil ».</p>
        </div>
        {state.error && <Notice tone="erreur">{state.error}</Notice>}
        <UniversityField idPrefix="question" />
        <div className="flex gap-2">
          <Button type="submit" className="flex-1" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
          <button
            type="button"
            className="rounded-lg border border-gris-200 px-3 text-sm text-gris-700"
            onClick={() => {
              try {
                sessionStorage.setItem(LATER_KEY, "1");
              } catch {
                /* ignoré */
              }
              setHidden(true);
            }}
          >
            Plus tard
          </button>
        </div>
      </form>
    </div>
  );
}
