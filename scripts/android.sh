#!/usr/bin/env bash
# Builds the unsigned release APK into dist/. Needs Java 21 and ANDROID_HOME.
# The android/ project is generated from scratch each time, so nothing in it is edited by hand.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(node -p "require('./package.json').version")
rm -rf android
npx cap add android

res=android/app/src/main/res
rm -rf "$res"/mipmap-* "$res"/drawable*/splash.png "$res"/drawable*/ic_launcher_*
cp -r android-res/. "$res"
# Android only installs an update whose number is higher. Releases are built from main only, where commits add up.
sed -i -E "s/versionCode [0-9]+/versionCode $(git rev-list --count HEAD)/; s/versionName \"[^\"]*\"/versionName \"$version\"/" \
  android/app/build.gradle

(cd android && ./gradlew --no-daemon --quiet assembleRelease)
mkdir -p dist
cp android/app/build/outputs/apk/release/app-release-unsigned.apk "dist/linkboard-$version-android-unsigned.apk"
