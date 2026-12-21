#!/usr/bin/env bash
# Turns the APKs in repo/ into the website served at fdroid.omicron.blog, in public/.
# Needs keystore.p12, FDROID_KEYSTORE_PASSWORD, fdroidserver, a JDK and the Android SDK.
set -euo pipefail
cd "$(dirname "$0")"

: "${FDROID_KEYSTORE_PASSWORD:?set it to the repo keystore password}"
[ -f keystore.p12 ] || { echo "fdroid/keystore.p12 is missing" >&2; exit 1; }
compgen -G 'repo/*.apk' > /dev/null || { echo "fdroid/repo has no APKs" >&2; exit 1; }

cp ../apps/mobile/assets/images/icon.png icon.png
mkdir -p metadata/blog.omicron.app/en-US/images
cp icon.png metadata/blog.omicron.app/en-US/images/icon.png
chmod 600 config.yml keystore.p12
apks="$(cd repo && ls -- *.apk)"
fdroid update --pretty
# fdroid moves an APK with a bad signature out of repo/ and carries on.
[ "$(cd repo && ls -- *.apk)" = "$apks" ] || { echo "fdroid rejected an APK, see above" >&2; exit 1; }

fingerprint="$(keytool -list -v -keystore keystore.p12 -storetype PKCS12 -alias omicron-fdroid \
  -storepass:env FDROID_KEYSTORE_PASSWORD | sed -n 's/^.*SHA256: *//p' | head -n 1 | tr -d ':\r ')"
[[ "$fingerprint" =~ ^[0-9A-F]{64}$ ]] || { echo "Couldn't read the repo key's fingerprint" >&2; exit 1; }

rm -rf public
mkdir public
cp -r repo public/repo
rm -rf public/repo/status
cp icon.png public/icon.png
sed "s/__FINGERPRINT__/$fingerprint/g" site/index.html > public/index.html
echo "Built the repo with fingerprint $fingerprint"
