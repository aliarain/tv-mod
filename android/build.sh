#!/usr/bin/env bash
# For maintainers: rebuild android/home.apk. Every release must use the same key, or TVs refuse the update.
#   TVMOD_KEYSTORE=<file> TVMOD_KEYSTORE_PASS=<file holding the password> android/build.sh
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
TOOLS="$SDK/build-tools/35.0.0"
JAR="$SDK/platforms/android-35/android.jar"
B=$(mktemp -d)
trap 'rm -rf "$B"' EXIT
mkdir "$B/classes"
"$TOOLS/aapt2" compile --dir res -o "$B/res.zip"
"$TOOLS/aapt2" link -o "$B/base.apk" -I "$JAR" --manifest AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 34 "$B/res.zip"
"$JAVA_HOME/bin/javac" -nowarn -Xlint:-options --release 11 -classpath "$JAR" -d "$B/classes" src/dev/tvmod/home/*.java
"$TOOLS/d8" --release --min-api 26 --lib "$JAR" --output "$B" $(find "$B/classes" -name '*.class')
(cd "$B" && zip -q -X base.apk classes.dex)
"$TOOLS/zipalign" -f 4 "$B/base.apk" "$B/aligned.apk"
"$TOOLS/apksigner" sign --ks "$TVMOD_KEYSTORE" --ks-pass "file:$TVMOD_KEYSTORE_PASS" --v4-signing-enabled false --out home.apk "$B/aligned.apk"
"$TOOLS/apksigner" verify --print-certs home.apk
ls -l home.apk
