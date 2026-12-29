#!/bin/bash
# Installs the finished package on a clean Mac and uses it (needs cliclick): mac-install.sh <pkg> <Vizual11HostTest> <folder for pictures>
set -uo pipefail
pkg=$1 host=$2 out=$3 failed=0; mkdir -p "$out"; out=$(cd "$out" && pwd)
check() { if "${@:2}"; then echo "ok    $1"; else echo "FAIL  $1"; failed=1; fi; }
sw_vers; uname -m
sudo installer -pkg "$pkg" -target / || exit 1
shared="/Library/Application Support/Vizual11"
for b in /Applications/Vizual11.app /Library/Audio/Plug-Ins/VST3/Vizual11.vst3 /Library/Audio/Plug-Ins/Components/Vizual11.component; do
    check "$b is signed" codesign --verify --deep --strict "$b"
    check "$b runs on both kinds of Mac" lipo "$b/Contents/MacOS/Vizual11" -verify_arch arm64 x86_64
done
check "FFmpeg runs" "$shared/ffmpeg" -hide_banner -loglevel error -f lavfi -i testsrc2=d=1 -c:v libx264 -y "$out/x264.mp4"
check "Apple's Audio Unit validation" auval -v aufx Vzl1 Vz11

# A bare DAW: an app with an ordinary Info.plist, so macOS applies the same rules to the plugin's page.
app=$(mktemp -d)/Host.app; mkdir -p "$app/Contents/MacOS"; cp "$host" "$app/Contents/MacOS/Host"
cat > "$app/Contents/Info.plist" <<X
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Host</string><key>CFBundleIdentifier</key><string>com.vizual11.testhost</string><key>CFBundlePackageType</key><string>APPL</string><key>NSHighResolutionCapable</key><true/></dict></plist>
X
codesign --force --sign - "$app"
# Rented Intel Macs offer no working 3D graphics: there the window can only show its message, and nothing can be recorded.
# Rented Macs with macOS 26 draw and record, but show every WebGL page as black, so judge the preview on macOS 15.
cat > "$out/webgl.swift" <<'X'
import WebKit
final class Page: NSObject, WKNavigationDelegate {
    func webView(_ v: WKWebView, didFinish n: WKNavigation!) {
        v.evaluateJavaScript("var g = document.createElement('canvas').getContext('webgl2'); g ? 'yes: ' + g.getParameter(g.RENDERER) : 'no'") { r, e in print(r ?? e!); exit(0) }
    }
}
let page = Page(), view = WKWebView(frame: .init(x: 0, y: 0, width: 200, height: 200)); view.navigationDelegate = page
view.loadHTMLString("<p>", baseURL: nil); NSApplication.shared.run()
X
webgl=$(swift "$out/webgl.swift" 2>&1 | tail -1); echo "WebGL 2 in a plain web view: $webgl"; system_profiler SPDisplaysDataType | head -20

defaults write com.apple.dock autohide -bool true; killall Dock     # it would lie over the windows
press() { osascript -e "tell application \"System Events\" to keystroke \"$1\""; }
sheet() { "$shared/ffmpeg" -hide_banner -i "$1" -vf "fps=$3,scale=480:-2,tile=4x2" -frames:v 1 -y "$out/$2-video.png" 2>&1 | grep -E "Duration|Stream|Error"; }
videos="$HOME/Movies/Vizual11"
record() {   # name, key, process
    osascript -e "tell application \"System Events\" to set frontmost of process \"$3\" to true"; sleep 1
    cliclick c:300,300; sleep 1; press "$2"; sleep 8; screencapture -x "$out/$1-recording.png"; press "$2"; sleep 10
    case $webgl in "yes: WebKit"*) ;; *) echo "skip  $1 recording: no graphics here"; return;; esac
    local video; video=$(ls "$videos"/*.mp4 2>/dev/null | head -1)
    check "$1 saves a video" test -n "$video"
    [ -z "$video" ] || { cp "$video" "$out/$1.mp4"; sheet "$video" "$1" 1; }
}
for kind in /Library/Audio/Plug-Ins/VST3/Vizual11.vst3 /Library/Audio/Plug-Ins/Components/Vizual11.component; do
    name=${kind##*.}; rm -rf "$videos"
    open -n -W --stdout "$out/$name.log" "$app" --args "$kind" --window & pid=$!
    sleep 15; screencapture -x "$out/$name.png"
    record "$name" R Host
    wait $pid; cat "$out/$name.log"
    check "$name opens and closes" sh -c "grep -q 'opens its window' '$out/$name.log' && ! grep -q FAIL '$out/$name.log'"
done

# The app opens no microphone by itself. macOS asks for one all the same if the speakers are on a sound card that has inputs, as on these rented Macs.
# One of them gets a no: everything but the microphone has to work then. A slow Mac takes a while to ask.
window() { [ "$(osascript -e "tell application \"System Events\" to exists window 1 of process \"$1\"" 2>/dev/null)" = true ]; }
reply=Allow; [ "$(sw_vers -productVersion | cut -d. -f1)" -lt 26 ] || reply="Don’t Allow"
answer() { asked=yes; screencapture -x "$out/app-asks.png"; osascript -e "tell application \"System Events\" to tell process \"UserNotificationCenter\" to click button \"$reply\" of window 1"; }
system_profiler SPAudioDataType; inputs=$(system_profiler SPAudioDataType -json | python3 -c 'import json, sys; print(any("coreaudio_default_audio_output_device" in d and "coreaudio_device_input" in d for s in json.load(sys.stdin)["SPAudioDataType"] for d in s.get("_items", [])))')
rm -rf "$videos"; open /Applications/Vizual11.app; asked=no
for i in $(seq 45); do window Vizual11 && break; ! window UserNotificationCenter || answer; sleep 2; done
sleep 12; screencapture -x "$out/app.png"; echo "asked for the microphone at the start: $asked, the speakers' sound card has inputs: $inputs, the answer: $reply"
check "the app is running" pgrep -x Vizual11
check "the app shows its window" window Vizual11
check "macOS asks at the start only for such a sound card" test "$asked $inputs" != "yes False"

# A first video the way a newcomer makes one, by keyboard: a test beat, cut to the song, a look at every tab, rendered.
find_it() { press "/"; sleep 2; press "$1"; sleep 2; osascript -e 'tell application "System Events" to key code 36'; sleep 3; }
osascript -e 'tell application "System Events" to tell process "Vizual11"' -e 'set frontmost to true' -e 'set position of window 1 to {0, 25}' -e 'set size of window 1 to {1024, 740}' -e 'end tell' || echo "the window stays where it is"
case $webgl in "yes: WebKit"*)
    sleep 2; cliclick c:300,300; sleep 1; find_it "play a test beat"; sleep 6; press w; sleep 3
    for s in Symmetry Trails "Logo size" "Text size" "Kick sensitivity" "Flash guard"; do find_it "$s"; screencapture -x "$out/app-${s// /-}.png"; done
    find_it "render the song"; video="$videos/Test beat.mp4"; SECONDS=0
    until [ -e "$video" ] || [ $SECONDS -gt 360 ]; do sleep 2; [ $SECONDS -gt 10 ] && [ ! -e "$out/app-renders.png" ] && screencapture -x "$out/app-renders.png"; done
    echo "rendered after $SECONDS s"; sleep 3; screencapture -x "$out/app-rendered.png"; ls -l "$videos"
    check "the app renders the 30 seconds of the song" sh -c "'$shared/ffmpeg' -hide_banner -i '$video' 2>&1 | grep -q 'Duration: 00:00:3'"
    sheet "$video" app 1/4; "$shared/ffmpeg" -loglevel error -ss 13 -i "$video" -frames:v 1 -y "$out/app-video-frame.png"
    # Live music: it listens, or says why it cannot.
    find_it "microphone or mixer"; press " "; sleep 4
    [ $asked = yes ] || { ! window UserNotificationCenter || answer; check "macOS asks for the microphone when it is switched on" test $asked = yes; }
    sleep 3; screencapture -x "$out/app-listens.png"; check "the app still runs" pgrep -x Vizual11;;
*) echo "skip  the app's video: no graphics here";;
esac
osascript -e 'tell application "Vizual11" to quit'; sleep 4
check "the app quits" sh -c '! pgrep -x Vizual11'
for r in "$HOME/Library/Logs/DiagnosticReports/"*{Host,Vizual11}*; do [ -e "$r" ] && cp "$r" "$out/" && echo "FAIL  crash report $r" && failed=1; done
exit $failed
