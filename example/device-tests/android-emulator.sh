#!/usr/bin/env bash
# Runs an Android emulator without a window, for the on-device tests. CI uses it too.
#
#   android-emulator.sh 17               run Android 17 until Ctrl+C
#   android-emulator.sh 17 --background  return once apps can be installed
#   android-emulator.sh stop             stop it, and wait until it is gone
#
# Needs ANDROID_HOME, sdkmanager and adb. Downloads the Android image on first use.
set -euo pipefail

usage() {
  sed -n '2,8s/^# \{0,1\}//p' "$0" >&2
  exit 2
}

# adb can hang on an emulator that is starting or stopping.
adb_quick() {
  timeout 10 adb "$@" 2> /dev/null < /dev/null | tr -d '\r'
}

is_connected() {
  [[ $'\n'$(adb_quick devices) == *$'\n'emulator-* ]]
}

case "${1:-}" in
  7) image='system-images;android-24;google_apis;x86_64' ;;
  # The full image needs more storage and is slower to start.
  17) image='system-images;android-37.0;aosp_atd;x86_64' ;;
  stop)
    adb_quick emu kill || true
    for _ in {1..30}; do
      is_connected || exit 0
      sleep 1
    done
    echo "The emulator did not stop" >&2
    exit 1
    ;;
  *) usage ;;
esac
case "${2:-}" in '' | --background) ;; *) usage ;; esac

if is_connected; then
  echo "An emulator is already running. Stop it with: $0 stop" >&2
  exit 1
fi

# avdmanager and the emulator choose different folders if XDG_CONFIG_HOME is set, as on GitHub's runners.
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
mkdir -p "$ANDROID_AVD_HOME"

name="duckdb-android-$1"
emulator="$ANDROID_HOME/emulator/emulator"
if [[ $'\n'$("$emulator" -list-avds 2> /dev/null || true)$'\n' != *$'\n'"$name"$'\n'* ]]; then
  # avdmanager only finds images in the SDK that it is part of.
  avdmanager="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"
  packages=(emulator "$image")
  [ -x "$avdmanager" ] || packages+=('cmdline-tools;latest')
  sdkmanager --sdk_root="$ANDROID_HOME" --install "${packages[@]}"
  "$avdmanager" create avd --name "$name" --package "$image" <<< no
fi

options=(-avd "$name" -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics)
options+=(-gpu swiftshader_indirect -cores 2 -memory 2048 -partition-size 4096)
if [ "${2:-}" != --background ]; then
  exec "$emulator" "${options[@]}"
fi

log="${TMPDIR:-/tmp}/$name.log"
nohup "$emulator" "${options[@]}" > "$log" 2>&1 < /dev/null &
pid=$!
start=$SECONDS
while ((SECONDS - start < 240)); do
  if ! kill -0 "$pid" 2> /dev/null; then
    echo "The emulator stopped while starting" >&2
    break
  fi
  # Android says it has booted a little before it can install apps.
  if [[ $(adb_quick shell getprop sys.boot_completed) == 1 &&
    $(adb_quick shell pm path android) == package:* ]]; then
    echo "Android $1 is ready after $((SECONDS - start)) s"
    exit 0
  fi
  sleep 2
done
echo "Android $1 did not start. The end of $log:" >&2
tail -30 "$log" >&2
kill "$pid" 2> /dev/null || true
exit 1
