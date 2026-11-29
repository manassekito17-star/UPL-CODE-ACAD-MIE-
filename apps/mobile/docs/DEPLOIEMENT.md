# Déploiement de l'application web (Vercel)

ZENORA DESIGN est publiée comme application web installable par un projet
Vercel relié au dépôt GitHub, distinct de celui du site à la racine.

| Réglage du projet Vercel `zenora-design` | Valeur |
|---|---|
| Root Directory | `apps/mobile` |
| Framework Preset | Other |
| Adresse publique | `https://zenora-design.vercel.app` (page d'installation : `/installer/`) |
| Branche de production | `claude/youthful-rubin-3miiu6` (tant que l'application n'est pas sur `main`) |
| Construction, sortie | lues dans `apps/mobile/vercel.json` : `npm ci`, `npm run web:build`, `dist/web` |

- Chaque envoi sur la branche de production republie l'application automatiquement (réglage Branch Tracking de l'environnement Production).
- À chaque version qui change l'interface, incrémenter `VERSION` dans `public/sw.js` : les applications installées vident leur ancien cache.
- Page d'installation : `/installer/` (bouton « Télécharger l'application »
  sur Android et ordinateur, instructions pour iPhone et iPad).
- Application monopage : toute adresse inconnue renvoie `index.html`
  (`rewrites` de `vercel.json`) ; le service worker `/sw.js` n'est jamais mis
  en cache par le navigateur.
- Vérification locale : `npm run web:build`, puis servir `dist/web`.
