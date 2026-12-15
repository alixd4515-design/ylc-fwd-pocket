#!/usr/bin/env bash
# Real-APK test on an Android emulator: open, tour the screens, turn on alerts, close the app, wait for a buzz.
set -u
PKG=pk.edu.sol.ylcpocket
WAIT=${WAIT_MINUTES:-20}
S=mobile/test-out; mkdir -p $S
shot(){ sleep "${2:-3}"; adb exec-out screencap -p > "$S/$1.png"; echo "screenshot $1"; }
connect(){
  PID=$(adb shell pidof $PKG | tr -d '\r')
  if [ -z "$PID" ]; then echo "(app not running, opening it again)"; adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 15; PID=$(adb shell pidof $PKG | tr -d '\r'); fi
  adb forward --remove-all; adb forward tcp:9222 localabstract:webview_devtools_remote_$PID >/dev/null
}
js(){ connect; for t in 1 2 3; do node mobile/test/cdp.mjs "$1" 2>/dev/null && return; sleep 3; connect; done; echo '"(could not reach the app)"'; }

echo "letting Google Play services finish starting after first boot"; sleep 75
adb install -r mobile/out/YLC-Pocket.apk
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
adb shell am start -W -n $PKG/.MainActivity
shot 01-launch 20
echo "page:"; js "JSON.stringify({url:location.href,native:!!(window.Capacitor&&Capacitor.isNativePlatform()),webview:(navigator.userAgent.match(/Chrome\\/[0-9.]+/)||[''])[0]})"
for h in home day-1 page-12 diary alerts help programmes profile; do
  js "location.hash='#$h';true" >/dev/null; shot "02-$h" 4
done
echo "turning on alerts:"
js "window.__reg='waiting';Capacitor.Plugins.PushNotifications.addListener('registration',t=>{window.__reg=t.value?'token received':'empty'});Capacitor.Plugins.PushNotifications.addListener('registrationError',e=>{window.__reg='error: '+JSON.stringify(e)});location.hash='#profile';true"
sleep 3; js "document.getElementById('pu').click();true"; shot 03-alerts-on 6
for i in $(seq 1 20); do R=$(js "window.__reg"); echo "registration: $R"; [[ "$R" != '"waiting"' ]] && break; sleep 3; done
js "JSON.parse(localStorage.getItem('ylc-pocket-v1')||'{}').push===true" | sed 's/^/alerts saved on: /'
echo "closing the app (home button, then process killed like Android does in the background)"
adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell am kill $PKG; sleep 2
adb shell pidof $PKG && echo "still running" || echo "app process is gone"
echo "READY_FOR_BUZZ $(date -u +%H:%M:%S) waiting up to $WAIT minutes"
END=$(( $(date +%s) + WAIT*60 ))
while [ "$(date +%s)" -lt "$END" ]; do
  if adb shell dumpsys notification --noredact | grep -q "pkg=$PKG"; then
    echo "BUZZ_ARRIVED $(date -u +%H:%M:%S)"
    adb shell dumpsys notification --noredact | grep -A25 "pkg=$PKG" | grep -E "pkg=|channel|android.title|android.text|importance|vibrat" | head -20
    adb shell cmd statusbar expand-notifications; shot 04-notification 3
    adb shell cmd statusbar collapse; sleep 1
    # tap the notification: opens the app on Alerts
    adb shell cmd statusbar expand-notifications; sleep 2
    break
  fi
  sleep 5
done
adb shell dumpsys notification --noredact | grep -q "pkg=$PKG" || echo "NO_BUZZ within $WAIT minutes"
adb logcat -d | grep -iE "capacitor|firebase|fcm|ylcpocket|chromium" | tail -150 > $S/logcat.txt
exit 0
