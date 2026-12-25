#!/bin/bash
# Packs the Release build into installer/output: build-mac.sh [artefacts folder] [folder made by ffmpeg-mac.sh]
set -euo pipefail
cd "$(dirname "$0")/.."
artefacts=${1:-build/Vizual11_artefacts/Release} ffmpeg=${2:-build/ffmpeg}
version=$(sed -nE 's/^project\(Vizual11 VERSION ([0-9.]+).*/\1/p' CMakeLists.txt)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/packages" "$work/resources" installer/output

# One package per part, so the installer can offer them separately.
part() {
    local id=$1 bundle=$2 target=$3 name; name=$(basename "$bundle")
    mkdir -p "$work/$id/root" "$work/$id/scripts"
    ditto "$bundle" "$work/$id/root/$name"
    # Without a paid Apple certificate the signature names nobody, but Apple chips refuse to run code that has none.
    codesign --force --deep --sign - "$work/$id/root/$name"
    codesign --verify --deep --strict "$work/$id/root/$name"
    # Always install to the given place, even if there is a copy elsewhere, and leave nothing of an older version inside.
    pkgbuild --analyze --root "$work/$id/root" "$work/$id/parts.plist" > /dev/null
    plutil -replace 0.BundleIsRelocatable -bool NO "$work/$id/parts.plist"
    printf '#!/bin/bash\nrm -rf "%s/%s"\n' "$target" "$name" > "$work/$id/scripts/preinstall"
    # Otherwise DAWs may not see a new Audio Unit until the next restart.
    [ "$id" != au ] || printf '#!/bin/bash\nkillall -9 AudioComponentRegistrar 2>/dev/null\nexit 0\n' > "$work/$id/scripts/postinstall"
    chmod +x "$work/$id/scripts/"*
    pkgbuild --root "$work/$id/root" --component-plist "$work/$id/parts.plist" --scripts "$work/$id/scripts" --install-location "$target" \
        --identifier "com.vizual11.pkg.$id" --version "$version" "$work/packages/$id.pkg"
}
part app "$artefacts/Standalone/Vizual11.app" /Applications
part vst3 "$artefacts/VST3/Vizual11.vst3" /Library/Audio/Plug-Ins/VST3
part au "$artefacts/AU/Vizual11.component" /Library/Audio/Plug-Ins/Components

mkdir -p "$work/shared"
cp "$ffmpeg/ffmpeg" LICENSE THIRD-PARTY.txt "$work/shared/"
cp "$ffmpeg/COPYING.GPLv2" "$work/shared/FFmpeg licence.txt"
pkgbuild --root "$work/shared" --install-location "/Library/Application Support/Vizual11" --identifier com.vizual11.pkg.shared --version "$version" "$work/packages/shared.pkg"

cp LICENSE "$work/resources/LICENSE.txt"
cat > "$work/distribution.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
    <title>Vizual11 $version</title>
    <license file="LICENSE.txt"/>
    <options customize="allow" require-scripts="false" hostArchitectures="arm64,x86_64" rootVolumeOnly="true"/>
    <domains enable_localSystem="true"/>
    <volume-check><allowed-os-versions><os-version min="13.3"/></allowed-os-versions></volume-check>
    <choices-outline><line choice="app"/><line choice="vst3"/><line choice="au"/><line choice="shared"/></choices-outline>
    <choice id="app" title="App" description="Vizual11 on its own, in Applications."><pkg-ref id="com.vizual11.pkg.app"/></choice>
    <choice id="vst3" title="VST3 plugin" description="For Ableton Live, Cubase, FL Studio, Reaper, Bitwig and others."><pkg-ref id="com.vizual11.pkg.vst3"/></choice>
    <choice id="au" title="Audio Unit" description="For Logic Pro and GarageBand."><pkg-ref id="com.vizual11.pkg.au"/></choice>
    <choice id="shared" title="Video saving" description="FFmpeg, which writes the video files." enabled="false"><pkg-ref id="com.vizual11.pkg.shared"/></choice>
    <pkg-ref id="com.vizual11.pkg.app">app.pkg</pkg-ref>
    <pkg-ref id="com.vizual11.pkg.vst3">vst3.pkg</pkg-ref>
    <pkg-ref id="com.vizual11.pkg.au">au.pkg</pkg-ref>
    <pkg-ref id="com.vizual11.pkg.shared">shared.pkg</pkg-ref>
</installer-gui-script>
XML
productbuild --distribution "$work/distribution.xml" --package-path "$work/packages" --resources "$work/resources" "installer/output/Vizual11-$version-macOS.pkg"
tar -cf "installer/output/Vizual11-$version-macOS-FFmpeg-source.tar" -C "$ffmpeg" source
ls -l installer/output
