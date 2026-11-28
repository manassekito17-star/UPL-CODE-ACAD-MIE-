# Application Android ZENTECH (Trusted Web Activity)

Ouvre https://zenora-technologie.vercel.app en plein écran avec Chrome. Le lien de confiance
est déclaré dans `public/.well-known/assetlinks.json` (empreinte de la clé de signature).

Construction (la clé n'est jamais dans le dépôt) :

```sh
export ANDROID_HOME=~/android-sdk   # platforms;android-36 et build-tools;36.0.0
export ZENTECH_KEYSTORE=/chemin/zentech-upload.jks ZENTECH_KEYSTORE_PASSWORD=… ZENTECH_KEY_ALIAS=zentech
./gradlew assembleRelease bundleRelease   # APK et AAB dans app/build/outputs/
```

Pour une nouvelle version : augmenter `versionCode` (et `versionName`) dans `app/build.gradle`.
