import { erreur, json } from '../_lib/http';
import { COMPTE_ADMIN, lireJson } from '../_lib/stockage';

/** GET /api/admin/etat : { configure } — vrai dès que le compte administrateur existe. */
export async function GET(): Promise<Response> {
  try {
    return json(200, { configure: (await lireJson(COMPTE_ADMIN)) !== null });
  } catch (e) {
    console.error('admin/etat', e);
    return erreur(503, 'Serveur momentanément indisponible.');
  }
}
