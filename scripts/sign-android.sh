#!/usr/bin/env bash
# Usage: sign-android.sh <unsigned.apk> <signed.apk>
# Needs ANDROID_HOME, KEYSTORE (a PKCS12 keystore as base64) and KEY_PASSWORD.
set -euo pipefail
: "${KEYSTORE:?Add the repository secret ANDROID_KEYSTORE, as the README explains}"
: "${KEY_PASSWORD:?Add the repository secret ANDROID_KEY_PASSWORD, as the README explains}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
base64 -d <<< "$KEYSTORE" > "$work/key.p12"
tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)
"$tools/zipalign" -P 16 -f 4 "$1" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$work/key.p12" --ks-type PKCS12 --ks-pass env:KEY_PASSWORD --out "$2" "$work/aligned.apk"
"$tools/apksigner" verify --print-certs "$2"
