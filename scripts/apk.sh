#!/bin/sh
# Baut die App. Ohne Argument: signierte Release-APK nach lauffreunde.apk. Mit "debug": Debug-APK.
set -e
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-$HOME/.local/opt/jdk-21}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
npm run build
npx cap sync android
cd android
if [ "$1" = debug ]; then
  ./gradlew testDebugUnitTest assembleDebug
else
  [ -f ../secrets/keystore.properties ] || { echo "secrets/keystore.properties fehlt, siehe README"; exit 1; }
  ./gradlew testDebugUnitTest assembleRelease
  cp app/build/outputs/apk/release/app-release.apk ../lauffreunde.apk
  echo "Fertig: lauffreunde.apk"
fi
