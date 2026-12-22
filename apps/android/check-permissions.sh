#!/usr/bin/env bash
# Fails when the APK asks for something that docs/CONTRACT.md does not allow.
set -euo pipefail

apk=${1:?usage: check-permissions.sh <apk>}
expected='android.permission.ACCESS_NETWORK_STATE
android.permission.INTERNET
android.permission.QUERY_ALL_PACKAGES
android.permission.REQUEST_INSTALL_PACKAGES'

aapt2=$(find "$ANDROID_HOME/build-tools" -name aapt2 | sort -V | tail -1)
# The last one is declared by the app itself, for itself: androidx protects its receivers with it.
actual=$("$aapt2" dump permissions "$apk" | sed -n "s/^uses-permission: name='\([^']*\)'.*/\1/p" \
  | grep -v '^io\.github\.danix29\.gamebox\.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION$' | sort -u)

diff <(echo "$expected") <(echo "$actual")
echo 'The permissions are the expected ones.'
