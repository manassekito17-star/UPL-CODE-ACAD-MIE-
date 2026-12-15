# Application Android de ZENORA DESIGN (APK)

Petite application Android (≈ 4 Mo) qui ouvre https://zenora-design.vercel.app en plein écran,
sans barre du navigateur (Trusted Web Activity, bibliothèque `androidbrowserhelper`).
Le contenu vient du site : chaque mise en ligne met l'application à jour, sans nouvel APK.

- Paquet : `app.zenora.design` · minSdk 24 (Android 7) · targetSdk 36.
- Le site publie `/.well-known/assetlinks.json` avec l'empreinte SHA-256 de la clé de signature :
  sans lui, l'application s'ouvre quand même, mais avec une barre d'adresse.
- Le fichier publié est `public/telecharger/zenora-design.apk` (lien sur la page `/installer/`).

## Compiler

```sh
cd apps/mobile/android-twa
echo "sdk.dir=$ANDROID_HOME" > local.properties
ZENORA_KEYSTORE=/chemin/zenora.jks ZENORA_KEYSTORE_PASSWORD=… ./gradlew assembleRelease
# APK : app/build/outputs/apk/release/app-release.apk
```

La clé de signature (`zenora.jks`) et son mot de passe ne sont **jamais** dans Git. Pour publier une
mise à jour de l'APK, il faut signer avec la **même** clé ; avec une nouvelle clé, ajouter sa nouvelle
empreinte dans `assetlinks.json`, et les personnes devront désinstaller l'ancienne version.
