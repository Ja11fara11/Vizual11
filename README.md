<img src="assets/logo.svg" width="96" alt="">

# Vizual11

[Website and live demo](https://ja11fara11.github.io/Vizual11/)

An audio-reactive logo visualizer: VST3 / AU effect and Standalone app. It passes audio through untouched, turns a PNG or SVG logo into visuals, and saves them as MP4 with the sound.

![Vizual11](assets/screenshot.png)

## Install (Windows)

Download `Vizual11-…-Windows-Setup.exe` from [Releases](../../releases). It installs the VST3 plugin, the Standalone app, or both, and can fetch FFmpeg, which is needed to save videos. The installer is not code-signed, so SmartScreen may ask you to confirm it: choose *More info*, then *Run anyway*.

There is no macOS release yet. The code targets macOS (VST3, AU, Standalone) but has not been tested there.

## Build

| Needs | Windows | macOS |
|---|---|---|
| Compiler | Visual Studio 2022 or its Build Tools, with the C++ workload | Xcode |
| CMake 3.25+, Node 20+ | yes | yes |
| FFmpeg (at run time) | `winget install Gyan.FFmpeg` | `brew install ffmpeg` |

```
cmake --preset windows          # or: macos
cmake --build --preset windows
ctest --preset windows
```

CMake downloads JUCE 8.0.15 and the WebView2 SDK, and bundles `ui/` with Vite. On Windows everything is built in `%LOCALAPPDATA%\Vizual11\build`, so OneDrive does not sync object files. Results are in `Vizual11_artefacts/Release`. Add `-DVIZUAL11_COPY_PLUGIN=ON` to copy the plugin into the system folder (on Windows this needs an administrator prompt).

To build the installer: `winget install JRSoftware.InnoSetup`, then `installer/build.ps1`.

To work on visuals without a DAW: `cd ui && npm install && npm run dev`. A synthetic beat replaces the plugin.

The website is in `ui/site` and runs the same engine: `npm run site` to work on it, `npm run build:site` to build it. Pushing to main publishes it.

## Use

- Drop a PNG or SVG anywhere on the window. In the Standalone app you can also drop a song.
- `∿` next to a slider makes it move with kick hits or loudness.
- Double-click a slider to reset it.

| Shortcut | |
|---|---|
| Shift+G | Show or hide the panel |
| Shift+R | Start or stop recording |
| Shift+O | Open or close the output window |
| Output window | Drag to move, drag the bottom-right corner to resize, F or double-click to fill the screen, Esc to close |

In the Standalone app the letters also work without Shift, and Space plays the song. The Standalone app starts with its audio input muted to avoid feedback; change that under Options.

The panel has four tabs. **Look** has 16 presets, the scenes and their sliders; **Logo** the file, colours and placement; **Sound** what the visuals react to; **Export** the video settings. Video shapes are 16:9, 9:16, 1:1, 4:5, 21:9, 2:1, 4:3, 3:4 or any ratio up to 4:1, at 720p to 4K and 24, 30 or 60 fps. The long side is capped at 4096 pixels, the limit of most H.264 hardware.

**Record** captures in real time. **Render song** (Standalone) draws every frame however long it takes, so use it for 4K. Closing the plugin window ends a recording and saves it.

## Layout

```
assets/logo.svg           The logo; mark.svg is the same without its tile
shared/params.json        The one parameter table, read by both C++ and JS
plugin/Source/
  AudioAnalyzer           FFT, bands, kick detector, levels, stereo image; plus its thread
  StereoFifo.h            Lock-free ring buffer fed by processBlock
  PluginProcessor         Host parameters, state, passthrough, HTTP routes
  VisualView              WebView and the ~60 Hz bridge
  OutputWindow            Borderless visuals-only window
  LocalServer             Loopback HTTP + WebSocket for the UI and bulk data
  VideoExporter, FFmpeg   Live and offline MP4 export
  TrackPlayer             Song playback in the Standalone app
ui/src/
  engine.js, scenes/      Three.js renderer and the four scenes
  logo.js                 Rasterising, palette, outlines for extrusion
  params.js               Values and "Move with" modulation
  presets.js, ratio.js    Factory presets; video shapes and pixel sizes
  capture.js, main.js     NV12 readback, record and render loops
ui/site/                  The website, with a live demo
installer/                Inno Setup script
tests/                    Engine and export tests; a host test that loads the built VST3
```

## Design notes

- **Frames** are converted to NV12 on the GPU and sent over a WebSocket to 127.0.0.1. JUCE's bridge carries JSON only, and `fetch()` managed about 80 MB/s where 1080p60 needs 190. API calls need a random per-instance token.
- **Live sync:** the audio sample count is the clock. Each frame carries the index it was drawn for, and missing frames are filled by repeating one, so sound and picture cannot drift.
- **Offline** uses the same analyser and a fixed time step.
- **Encoder:** "Automatic" times the encoders on a short clip. It takes a hardware encoder only if that is fast enough; some integrated GPUs are slower than x264.

## Licence

[AGPLv3](LICENSE), as required by the free licence of JUCE 8. Distributing a closed-source version needs a commercial JUCE licence. Three.js is MIT. FFmpeg is run as a separate program and is not bundled.
