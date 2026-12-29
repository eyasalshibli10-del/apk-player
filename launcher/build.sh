#!/bin/sh
# Builds src/assets/home.apk in a new temporary folder.
# Needs Java, BUILD_TOOLS (build-tools 36 folder), ANDROID_JAR (android-28/android.jar) and
# KEYSTORE (created if missing). The key is never committed: the PC app replaces an installed
# copy that was signed with another key.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
mkdir "$out/classes"
"$BUILD_TOOLS/aapt2" compile --dir res -o "$out/res.zip"
"$BUILD_TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest AndroidManifest.xml --java "$out/gen" -o "$out/base.apk" "$out/res.zip"
javac -nowarn -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d "$out/classes" $(find src "$out/gen" -name '*.java')
"$BUILD_TOOLS/d8" --release --min-api 10 --lib "$ANDROID_JAR" --output "$out" $(find "$out/classes" -name '*.class')
(cd "$out" && jar uf base.apk classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$out/base.apk" "$out/aligned.apk"
[ -f "$KEYSTORE" ] || keytool -genkeypair -keystore "$KEYSTORE" -storepass android -alias home -keyalg RSA -keysize 2048 -validity 20000 -dname "CN=Android Player"
"$BUILD_TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android --min-sdk-version 10 --v4-signing-enabled false --out ../src/assets/home.apk "$out/aligned.apk"
ls -l ../src/assets/home.apk
