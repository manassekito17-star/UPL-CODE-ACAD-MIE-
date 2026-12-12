import { erreur, json, lireCorps, texte } from '../_lib/http';
import { jetonDeLaRequete, verifierJeton, type CompteAdmin } from '../_lib/securite';
import { COMPTE_ADMIN, DOSSIER_INSCRITS, lireJson, lireTous, listerChemins, supprimer } from '../_lib/stockage';
import type { Inscrit } from '../inscription';

/** GET /api/admin/inscrits (Authorization: Bearer <jeton>) → { inscrits } du plus récent au plus ancien. */
export async function GET(request: Request): Promise<Response> {
  try {
    const compte = await lireJson<CompteAdmin>(COMPTE_ADMIN);
    if (!compte || !verifierJeton(jetonDeLaRequete(request), compte))
      return erreur(401, 'Session expirée. Reconnectez-vous.');
    const inscrits = await lireTous<Inscrit>(await listerChemins(DOSSIER_INSCRITS));
    inscrits.sort((a, b) => b.creeLe.localeCompare(a.creeLe));
    return json(200, { inscrits });
  } catch (e) {
    console.error('admin/inscrits', e);
    return erreur(503, 'Serveur momentanément indisponible.');
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** DELETE /api/admin/inscrits (Bearer) { id } : supprime une inscription (doublon, essai…). */
export async function DELETE(request: Request): Promise<Response> {
  try {
    const compte = await lireJson<CompteAdmin>(COMPTE_ADMIN);
    if (!compte || !verifierJeton(jetonDeLaRequete(request), compte))
      return erreur(401, 'Session expirée. Reconnectez-vous.');
    const id = texte((await lireCorps(request))?.id).toLowerCase();
    if (!UUID.test(id)) return erreur(400, 'Identifiant invalide.');
    await supprimer(`${DOSSIER_INSCRITS}${id}.json`);
    return json(200, { supprime: id });
  } catch (e) {
    console.error('admin/inscrits DELETE', e);
    return erreur(503, 'Serveur momentanément indisponible.');
  }
}
