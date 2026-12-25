#!/bin/bash
# Installs the finished package on a clean Mac and uses it: mac-install.sh <pkg> <Vizual11HostTest> <folder for pictures>
set -uo pipefail
pkg=$1 host=$2 out=$3 failed=0; mkdir -p "$out"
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
videos="$HOME/Movies/Vizual11"
for kind in /Library/Audio/Plug-Ins/VST3/Vizual11.vst3 /Library/Audio/Plug-Ins/Components/Vizual11.component; do
    name=${kind##*.}; rm -rf "$videos"
    "$app/Contents/MacOS/Host" "$kind" --window > "$out/$name.log" 2>&1 & pid=$!
    sleep 20; screencapture -x "$out/$name.png"
    osascript -e 'tell application "System Events" to set frontmost of (first process whose unix id is '$pid') to true' -e 'delay 1' \
              -e 'tell application "System Events" to keystroke "R"' -e 'delay 8' -e 'tell application "System Events" to keystroke "R"' || echo "could not press keys"
    sleep 12; screencapture -x "$out/$name-recorded.png"
    wait $pid; check "$name window closes cleanly" test $? = 0
    cat "$out/$name.log"
    video=$(ls "$videos"/*.mp4 2>/dev/null | head -1)
    check "$name saves a video" test -n "$video"
    [ -n "$video" ] && cp "$video" "$out/$name.mp4" && "$shared/ffmpeg" -hide_banner -i "$video" -vf "fps=1,scale=480:-1,tile=4x2" -frames:v 1 -y "$out/$name-video.png" 2>&1 | grep -E "Duration|Stream|Error"
done

open /Applications/Vizual11.app; sleep 15
screencapture -x "$out/app.png"
check "the app is running" pgrep -x Vizual11
osascript -e 'tell application "Vizual11" to quit'; sleep 4
check "the app quits" sh -c '! pgrep -x Vizual11'
for r in "$HOME/Library/Logs/DiagnosticReports/"*{Host,Vizual11}*; do [ -e "$r" ] && cp "$r" "$out/" && echo "FAIL  crash report $r" && failed=1; done
exit $failed
