#!/bin/bash
# Builds the universal FFmpeg program that the Mac installer brings along: ffmpeg-mac.sh <output folder>
# It needs Xcode's command line tools and nasm. The sources are kept in <output>/source, to publish next to the installer (GPL).
set -euo pipefail
ffmpeg=9.1 x264=b35605ace3ddf7c1a5d67a2eb553f034aef41d55 oldest=13.3
mkdir -p "$1/source"; out=$(cd "$1" && pwd); work="$out/work"; mkdir -p "$work"
[ -f "$out/source/ffmpeg.tar.xz" ] || curl -fsSL --retry 5 -o "$out/source/ffmpeg.tar.xz" "https://ffmpeg.org/releases/ffmpeg-$ffmpeg.tar.xz"
[ -f "$out/source/x264.tar.gz" ] || curl -fsSL --retry 5 -o "$out/source/x264.tar.gz" "https://code.videolan.org/videolan/x264/-/archive/$x264/x264-$x264.tar.gz"
cp "$0" "$out/source/build.sh"

build() {
    local arch=$1 host=$2 dir="$work/$1"; mkdir -p "$dir/x264" "$dir/ffmpeg"
    local flags="-arch $arch -mmacosx-version-min=$oldest"
    tar -xf "$out/source/x264.tar.gz" -C "$dir/x264" --strip-components 1
    tar -xf "$out/source/ffmpeg.tar.xz" -C "$dir/ffmpeg" --strip-components 1
    cd "$dir/x264"
    # arm64 is assembled by clang, x86_64 by nasm.
    if [ "$arch" = arm64 ]; then export AS="$dir/x264/tools/gas-preprocessor.pl -arch aarch64 -- clang $flags"; else export AS=nasm; fi
    CC=clang ./configure --host="$host" --prefix="$dir/lib" --enable-static --enable-pic --disable-cli --extra-cflags="$flags" --extra-asflags="$([ "$arch" = arm64 ] && echo "$flags")" --extra-ldflags="$flags"
    make -j4 install-lib-static
    unset AS
    cd "$dir/ffmpeg"
    # Nothing from Homebrew may slip in, so everything optional is off except what is named here.
    PKG_CONFIG_LIBDIR="$dir/lib/lib/pkgconfig" ./configure --enable-cross-compile --target-os=darwin --arch="$arch" --cc="clang -arch $arch" --pkg-config=pkg-config --pkg-config-flags=--static \
        --extra-cflags="-mmacosx-version-min=$oldest" --extra-ldflags="-mmacosx-version-min=$oldest" \
        --disable-autodetect --disable-network --disable-doc --disable-debug --disable-ffplay --disable-ffprobe --enable-gpl --enable-libx264 --enable-videotoolbox --enable-zlib
    make -j4 ffmpeg
    strip -o "$out/ffmpeg-$arch" ffmpeg
}
(build arm64 aarch64-apple-darwin) > "$work/arm64.log" 2>&1 & first=$!
(build x86_64 x86_64-apple-darwin) > "$work/x86_64.log" 2>&1 & second=$!
wait $first || { tail -60 "$work/arm64.log" "$work/arm64/ffmpeg/ffbuild/config.log"; exit 1; }
wait $second || { tail -60 "$work/x86_64.log" "$work/x86_64/ffmpeg/ffbuild/config.log"; exit 1; }
lipo -create "$out/ffmpeg-arm64" "$out/ffmpeg-x86_64" -output "$out/ffmpeg"
codesign --force --sign - "$out/ffmpeg"
cp "$work/arm64/ffmpeg/COPYING.GPLv2" "$out/COPYING.GPLv2"
"$out/ffmpeg" -hide_banner -version
if otool -L "$out/ffmpeg" | grep -E '/(opt|usr/local)/'; then echo "FFmpeg depends on something that other Macs do not have" >&2; exit 1; fi
rm -rf "$work" "$out/ffmpeg-arm64" "$out/ffmpeg-x86_64"
