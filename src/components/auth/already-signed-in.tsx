import Link from "next/link";
import type { CurrentUser } from "@/lib/auth";

/**
 * Déjà connecté sur cet appareil : on le dit clairement et on ramène vers son espace,
 * pour qu'un étudiant ne recrée pas un deuxième ou un troisième compte.
 */
export function AlreadySignedIn({ user }: { user: CurrentUser }) {
  return (
    <div className="mb-6 rounded-xl border-2 border-electrique-500 bg-electrique-100 p-4" data-testid="deja-connecte">
      <div className="flex items-center gap-3">
        {user.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full object-cover" />
        ) : (
          <span className="grid h-12 w-12 place-items-center rounded-full bg-electrique-600 text-lg font-bold text-white" aria-hidden>{(user.fullName[0] ?? "?").toUpperCase()}</span>
        )}
        <div className="min-w-0">
          <p className="font-bold text-nuit-900">Vous êtes déjà connecté : {user.fullName || "votre compte"}</p>
          <p className="text-sm text-gris-700">Inutile de créer un nouveau compte : vos cours, projets et progrès sont dans celui-ci.</p>
        </div>
      </div>
      <Link href="/tableau-de-bord" className="mt-3 block rounded-lg bg-electrique-600 px-4 py-2.5 text-center font-semibold text-white no-underline hover:bg-electrique-700">
        Continuer dans mon espace
      </Link>
    </div>
  );
}
