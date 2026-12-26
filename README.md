<img src="assets/logo.svg" width="96" alt="">

# Vizual11

[Website and live demo](https://ja11fara11.github.io/Vizual11/)

An audio-reactive logo visualizer: VST3 / AU effect and Standalone app. It passes audio through untouched, turns a PNG or SVG logo into visuals, and saves them as MP4 with the sound.

![Vizual11](assets/screenshot.png)

## Install (Windows)

Download `Vizual11-…-Windows-Setup.exe` from [Releases](../../releases). It installs the VST3 plugin, the Standalone app, or both, and can fetch FFmpeg, which is needed to save videos. Installing for just you needs no administrator. If your DAW does not find the plugin, run Setup again and choose all users.

The installer is not code-signed yet, so Windows may say it protected your PC: choose *More info*, then *Run anyway*. [What it takes to remove that warning](installer/SIGNING.md).

## Install (Mac)

Download `Vizual11-…-macOS.pkg` from [Releases](../../releases). It installs the app, the VST3 plugin and the Audio Unit, or the ones you pick under *Customize*, and brings its own FFmpeg. It needs macOS 13.3 or newer and runs on Apple and Intel chips.

The package is not signed with Apple yet, so macOS will say it cannot check it. Close the message, open *System Settings → Privacy & Security*, scroll down and choose *Open Anyway*. [What it takes to remove that warning](installer/SIGNING.md#mac).

To remove it, delete `/Applications/Vizual11.app`, `/Library/Audio/Plug-Ins/VST3/Vizual11.vst3`, `/Library/Audio/Plug-Ins/Components/Vizual11.component` and `/Library/Application Support/Vizual11`.

Listening to the computer's sound and sending the picture to OBS or Resolume are Windows only for now.

## Build

| Needs | Windows | macOS |
|---|---|---|
| Compiler | Visual Studio 2022 or its Build Tools, with the C++ workload | Xcode |
| CMake 3.25+, Node 20+ | yes | yes |
| FFmpeg (at run time) | `winget install Gyan.FFmpeg` | `brew install ffmpeg`, or `installer/ffmpeg-mac.sh` |

```
cmake --preset windows          # or: macos
cmake --build --preset windows
ctest --preset windows
```

CMake downloads JUCE 8.0.15 and the WebView2 SDK, and bundles `ui/` with Vite. On Windows everything is built in `%LOCALAPPDATA%\Vizual11\build`, so OneDrive does not sync object files. Results are in `Vizual11_artefacts/Release`. Add `-DVIZUAL11_COPY_PLUGIN=ON` to copy the plugin into the system folder (on Windows this needs an administrator prompt).

To build the installer: `winget install JRSoftware.InnoSetup`, then `installer/build.ps1`. On a Mac: `brew install nasm pkg-config`, `installer/ffmpeg-mac.sh build/ffmpeg`, then `installer/build-mac.sh`. `installer/build-store.ps1` packs the app for the Microsoft Store.

To work on visuals without a DAW: `cd ui && npm install && npm run dev`. A synthetic beat replaces the plugin.

The website is in `ui/site` and runs the same engine: `npm run site` to work on it, `npm run build:site` to build it. Pushing to main publishes it.

## Use

- Drop a PNG or SVG anywhere on the window. In the Standalone app you can also drop a song.
- Photos, videos, 3D models (GLB, OBJ, STL, FBX, PLY) and fonts can be dropped too.
- Drop a video and it starts moving to its own sound, or to the song that is playing. *Clip speed* and *Jump cuts* are under Look.
- `∿` next to a slider makes it move with kick hits, loudness, one part of the sound, or a wave in time with the beat.
- Right-click a slider or button to control it with MIDI or a game controller, or to automate it over the song.
- Double-click a slider to reset it.

| Tab | |
|---|---|
| Look | 69 presets, 15 scenes and their modes, 46 effects for photos and videos (two at a time), 24 palettes, shuffle, undo and A/B |
| Effects | Shake, zoom, sway and colour split on the kick; echo, stutter, rewind and freeze; trails, mirror, tiles, twist, lens, a second scene on top, fade from black |
| Logo | The file, its colours and its place; 12 materials such as chrome, neon and fire, and 16 motions such as melt, shatter and 3D turn, in almost every scene |
| Text | Titles and lyrics, in your own font if you like |
| Sound | What the visuals react to; the Windows app can listen to anything playing on the computer |
| Export | Shape, size, frame rate, stills, and Spout for OBS or Resolume (Windows) |

Open the preset browser to save your own looks into folders, mark favourites, number them for MIDI program changes, or let them change by themselves every few bars. Presets, favourites and MIDI assignments are shared by the app and every plugin on the computer.

| Shortcut | | Shortcut | |
|---|---|---|---|
| Shift+Q | Presets | Shift+R | Record |
| Shift+X | Shuffle | Shift+S | Save a still |
| Shift+V | Picture effects | Shift+M | Logo effects |
| Shift+U | Undo | Shift+O | Output window |
| Shift+G | Show or hide the panel | Shift+H | All shortcuts |

In the output window, drag to move, drag the bottom-right corner to resize, press F or double-click to fill the screen, and Esc to close.

In the Standalone app the letters also work without Shift, Space plays the song, and Z opens the timeline, where you can draw or record curves for any slider. Right-click a point to ease or hold, or a lane's name to copy its curve. The Standalone app starts with its audio input muted to avoid feedback; change that under Options.

Video shapes are 16:9, 9:16, 1:1, 4:5, 21:9, 2:1, 4:3, 3:4 or any ratio up to 4:1, at 720p to 4K and 24, 30 or 60 fps. The long side is capped at 4096 pixels, the limit of most H.264 hardware.

Auto-change, preset numbers, the timeline and MIDI work while the plugin or app window is open. In a DAW you can also automate the parameters directly.

**Record** captures in real time. In a DAW it can start and stop with the transport. **Render video** (Standalone) draws every frame of the song, or 15, 30 or 60 seconds of it, however long that takes, so use it for 4K. Closing the plugin window ends a recording and saves it. If the app or the DAW crashes while recording, the take is finished and saved the next time Vizual11 opens.

A video can bring its own song: add it under Photo & Video, then choose *Play its sound*. In the preset browser, *Back up all…* saves your presets, favourites and MIDI assignments to one file, and *Open file…* restores them.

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
  ComputerAudio           Hears what the computer plays (Windows)
  SpoutOutput             Sends the picture to other programs (Windows)
ui/src/
  engine.js, scenes/      Three.js renderer and the 15 scenes
  effects.js, text.js     Moves, time effects, lens, mirror and trails; words
  logofx.js, preview.js   Changes the logo itself before any scene draws it; the effect gallery
  media.js, library.js    Photos, clips and models; saved presets
  looks.js, midi.js       Shuffle, undo, auto-change; MIDI and controllers
  timeline.js, ui.js      Curves over the song; panel and preset browser
  logo.js                 Rasterising, palette, outlines for extrusion
  params.js               Values and "Move with" modulation
  presets.js, ratio.js    Factory presets; video shapes and pixel sizes
  capture.js, main.js     NV12 readback, record and render loops
ui/site/                  The website, with a live demo
installer/                Inno Setup script, Mac package, Microsoft Store package, signing notes
tests/                    Engine and export tests; a host test that loads the built VST3; WindowsTest, run by hand, for Spout and computer audio; mac-install.sh, which installs the package on clean Macs in CI and records a video
```

## Design notes

- **Logo effects** redraw the logo's texture on every frame, and all scenes sample that texture, so each effect works everywhere without the scenes knowing. In the tunnel, whose logo is solid geometry, the changed flat logo takes its place.
- **Picture Effect** is a parameter of its own because raising the maximum of *Mode* would have shifted automation in existing projects.
- **Flash** never fires more than three times a second.

- **Frames** are converted to NV12 on the GPU and sent over a WebSocket to 127.0.0.1. JUCE's bridge carries JSON only, and `fetch()` managed about 80 MB/s where 1080p60 needs 190. API calls need a random per-instance token.
- **Live sync:** the audio sample count is the clock. Each frame carries the index it was drawn for, and missing frames are filled by repeating one, so sound and picture cannot drift.
- **Offline** uses the same analyser and a fixed time step.
- **Encoder:** "Automatic" times the encoders on a short clip. It takes a hardware encoder only if that is fast enough; some integrated GPUs are slower than x264.

## Licence

[AGPLv3](LICENSE), as required by the free licence of JUCE 8. Distributing a closed-source version needs a commercial JUCE licence. Three.js is MIT. Spout is BSD 2-Clause, © Lynn Jarvis; see [THIRD-PARTY.txt](THIRD-PARTY.txt). FFmpeg is run as a separate program. The Mac installer includes a copy under GPL version 2 or later; its source is attached to each release. The Windows installer does not include it.
