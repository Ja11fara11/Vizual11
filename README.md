<img src="assets/logo.svg" width="96" alt="">

# Vizual11

[Website and live demo](https://ja11fara11.github.io/Vizual11/)

Vizual11 makes music videos from your logo and your song. It is a free app and a VST3 / AU plugin for Windows and Mac: drop in a PNG or SVG, play your music, and save what you see, with the sound. As a plugin it passes the audio through untouched.

![The Vizual11 app: the picture, the song with its parts below it, and the panel](assets/screenshot.png)

## Install (Windows)

Download `Vizual11-…-Windows-Setup.exe` from [Releases](../../releases). It installs the VST3 plugin, the app, or both, and can fetch FFmpeg, which is needed to save videos. Installing for just you needs no administrator. If your DAW does not find the plugin, run Setup again and choose all users.

The installer is not code-signed yet, so Windows may say it protected your PC: choose *More info*, then *Run anyway*. [What it takes to remove that warning](installer/SIGNING.md).

## Install (Mac)

Download `Vizual11-…-macOS.pkg` from [Releases](../../releases). It installs the app, the VST3 plugin and the Audio Unit, or the ones you pick under *Customize*, and brings its own FFmpeg. It needs macOS 13.3 or newer and runs on Apple and Intel chips.

The package is not signed with Apple yet, so macOS will say it cannot check it. Close the message, open *System Settings → Privacy & Security*, scroll down and choose *Open Anyway*. [What it takes to remove that warning](installer/SIGNING.md#mac).

To remove it, delete `/Applications/Vizual11.app`, `/Library/Audio/Plug-Ins/VST3/Vizual11.vst3`, `/Library/Audio/Plug-Ins/Components/Vizual11.component` and `/Library/Application Support/Vizual11`.

If your speakers are connected to a sound card that also has inputs, macOS asks for the microphone at the first start. The answer only matters for *Listen to a microphone or mixer*; songs play either way.

Listening to the computer's sound and sending the picture to OBS or Resolume are Windows only for now. A microphone or a mixer works on both.

## Your first video

1. Drop a PNG or SVG logo anywhere on the window.
2. In the app, drop a song on it, or play the test beat. In a DAW, press play.
3. Under **Look**, pick a preset. *Shuffle* makes something new, *Variations* shows twelve relatives of the look you have, and *Undo* takes you back step by step.
4. Under **Export**, choose where the video goes, then *Render video*. In a DAW, *Record* saves what you see and hear.

Photos, clips, 3D models (GLB, OBJ, STL, FBX, PLY), lyrics (LRC, SRT, VTT, TXT) and fonts can be dropped too, several files at once if you like. A clip moves to its own sound, or to the song that is playing.

| Tab | |
|---|---|
| Look | 77 presets, 15 scenes and their modes, 46 effects for photos and clips (two at a time), 24 palettes, 16 filters for the whole picture, saturation, contrast and warmth |
| Effects | Shake, zoom, sway and colour split on the kick; echo, stutter, rewind and freeze; trails, mirror, tiles, twist, lens, a second scene on top, film grain, fade from black; 41 of the picture effects over any scene; seven transitions between looks |
| Logo | The file, its colours and its place; 12 materials such as chrome, neon and fire; 16 motions such as melt, shatter and 3D turn; up to four more pictures beside it |
| Text | Titles and lyrics, in any font on your computer; with a shadow, an outline or a box, and long lines in up to four rows |
| Sound | A microphone, a mixer or, on Windows, anything playing on the computer; separate instruments; what the visuals react to |
| Export | Where the video goes, its shape and quality, stills, Flash Guard, and Spout for OBS or Resolume (Windows) |

## Everything else

**Cut the video to the song** (app). One click finds the beat and the parts of the song, such as intro, build and drop, and gives each part a look of fitting strength. Change anything while a part plays, and that part keeps it. The timeline shows the parts, the lyrics, and a curve for every control that moves over the song. Drag the border between two parts, right-click a part for another look, choose under *Options* how one look goes over into the next (dissolve, zoom, slide, wipe, iris, blur or glitch), or press *Write moves* and use the sliders while the song plays. Right-click a point to ease or hold, or a lane's name to copy its curve.

**Instruments.** In the app, add the stems of your song under Sound; they are only listened to, never played. In a DAW, put Vizual11 on single tracks and choose what each one is. Kick, snare, hats, percussion, bass, vocals, lead and pads then each move something of their own.

**Live music** (app). Under Sound, switch on *Listen to a microphone or mixer* and choose the input. It is only listened to: nothing from it reaches the speakers. On Windows, *Listen to this computer* follows whatever is playing instead. A song you have open rests meanwhile and keeps its looks. Press O for a window with nothing but the picture, for a projector or a second screen.

**Sliders.** `∿` next to a slider makes it move with the kick, the volume, one instrument, one part of the sound, or a wave in time with the beat. Hold Shift for fine steps, click the number to type, double-click to reset. Right-click for MIDI, a game controller, a curve over the song, or a knob that turns several sliders at once.

**On the picture.** Drag the logo, the words and the extra pictures where you want them. The corners change the size, the handle above turns, and guides show the middle and what phone apps leave free.

**Filters and effects over everything.** The gallery *Filters* shows what you see now through each of them, from Noir and Teal & Orange to Duotone, which takes its inks from your colours. Under *Effects*, *Over everything* puts a picture effect such as tape, halftone or rain over any scene, logo included. Words and extra pictures stay clear. In a see-through video, effects that would cover your footage stay off. In a song with parts, a filter belongs to the part you chose it in; *Use in the whole song* gives it to all of them, and *Each part its own* takes it back. What you set before cutting the song stays in every part.

**Lyrics in time.** Type one line per row, choose *Tap along*, and press Space when a line begins. Or open an LRC, SRT, VTT or plain text file. The finished video shows every line at its moment, and in a DAW the words follow the transport.

**Where the video goes.** YouTube, TikTok and Reels, an Instagram post, Spotify Canvas (a silent loop of 3 to 8 seconds), a GIF loop, or see-through (ProRes 4444, for a track above your own footage). *Also make* renders several shapes in one go. Or set it yourself: 16:9, 9:16, 1:1, 4:5, 21:9, 2:1, 4:3, 3:4 or any ratio up to 4:1, at 720p to 4K and 24, 30 or 60 fps. The long side ends at 4096 pixels, the limit of most H.264 hardware.

**Render or record.** *Render video* (app) draws every frame however long that takes, so use it for 4K: the whole song, 60, 30 or 15 seconds at the drop or from where you are, one part, or a loop of 1 to 16 bars without a seam. The controls rest meanwhile, and files you drop come in when it is done. *Record* captures live, and in a DAW it can start and stop with the transport. Closing the plugin window ends a recording and saves it. If the app or the DAW crashes meanwhile, the take is finished and saved the next time Vizual11 opens.

**Flash Guard** softens large flashes that come faster than three a second, which can trigger seizures in some people. The app also checks every finished video for them. Both follow the measure of [WCAG 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html). They are an aid, not a guarantee.

**Your own looks.** The preset browser can show only calm or lively looks, those for a logo or for a photo, and the ones you used lately. There you can also save looks into folders, mark favourites and number them for MIDI program changes. Under *More* they change by themselves every few bars, glide into each other, or go to and from a file. *Copy a link* makes a link that shows the look, moving, in any browser; paste it in the app to use it. Presets, favourites and MIDI assignments are shared by the app and every plugin on the computer; under Settings you can back them up to one file and restore them.

**Good to know.** Auto-change, preset numbers, the timeline and MIDI work while the plugin or app window is open; in a DAW you can also automate the parameters directly. The app's speakers and MIDI controllers are chosen under Settings. A clip can bring its own song: add it under Photo & Video, then choose *Play its sound*.

## Shortcuts

Press `/` or Ctrl+K and type to find any preset, slider, effect or action. Your own words do as well: `bigger logo`, `projector`, `where are my videos`. `bloom 80` sets Bloom to 80%, `warmer` or `black and white` finds the right control or filter. In a DAW the letters need Shift, because bare letters play notes there. On a Mac, use ⌘ instead of Ctrl. What is printed on the keys counts, so the shortcuts also fit German, French and other keyboards.

| Key | | Key | |
|---|---|---|---|
| Q | Presets | Space | Play or pause the song |
| J | Variations | W | Cut the video to the song |
| X | Shuffle | Z | Timeline |
| U or Ctrl+Z | Undo | R | Record |
| B | Compare with the look before | S | Save a still |
| V, M, P | Effects, logo effects, palettes | O, F | Output window, fill the screen |
| ← → | Scenes | G | Show or hide the panel |
| [ ] | Text lines | H | All shortcuts |

In the output window, drag to move, drag the bottom-right corner to resize, press F or double-click to fill the screen, and Esc to close.

## Build

| Needs | Windows | macOS |
|---|---|---|
| Compiler | Visual Studio 2022 or its Build Tools, with the C++ workload | Xcode |
| CMake 3.25+, Node 22+ | yes | yes |
| FFmpeg (at run time) | `winget install Gyan.FFmpeg` | `brew install ffmpeg`, or `installer/ffmpeg-mac.sh` |

```
cmake --preset windows          # or: macos
cmake --build --preset windows
ctest --preset windows
```

CMake downloads JUCE 8.0.15 and the WebView2 SDK, and bundles `ui/` with Vite. On Windows everything is built in `%LOCALAPPDATA%\Vizual11\build`, so OneDrive does not sync object files. Results are in `Vizual11_artefacts/Release`. Add `-DVIZUAL11_COPY_PLUGIN=ON` to copy the plugin into the system folder (on Windows this needs an administrator prompt).

To build the installer: `winget install JRSoftware.InnoSetup`, then `installer/build.ps1`. On a Mac: `brew install nasm pkg-config`, `installer/ffmpeg-mac.sh build/ffmpeg`, then `installer/build-mac.sh`. `installer/build-store.ps1` packs the app for the Microsoft Store.

To work on visuals without a DAW: `cd ui && npm install && npm run dev`. A synthetic beat replaces the plugin; add `?song` to the address for a whole made-up song, or `?daw` to see the plugin's side. `npm test` runs the interface tests alone.

The website is in `ui/site` and runs the same engine: `npm run site` to work on it, `npm run build:site` to build it. Pushing to main publishes it.

## Layout

```
assets/logo.svg            The logo; mark.svg is the same without its tile
shared/params.json         The one parameter table, read by both C++ and JS
plugin/Source/
  AudioAnalyzer            FFT, bands, kick detector, levels, stereo image; plus its thread
  SongMap                  Listens to a whole song ahead, for its beat and its parts
  Parts                    Hears one instrument and tells every other Vizual11 about it
  StereoFifo.h             Lock-free ring buffer fed by processBlock
  PluginProcessor          Host parameters, state, passthrough, HTTP routes
  VisualView               WebView and the ~60 Hz bridge
  OutputWindow             Borderless visuals-only window
  LocalServer              Loopback HTTP + WebSocket for the UI and bulk data
  VideoExporter, FFmpeg    Live and offline export; finding and running FFmpeg
  TrackPlayer              Song playback in the app
  ComputerAudio            Hears what the computer plays (Windows)
  LiveInput                Hears a microphone or a mixer; Microphone.mm asks macOS for it
  AppWindow                What only the app has: its dialog for speakers and MIDI
  SpoutOutput              Sends the picture to other programs (Windows)
ui/src/
  main.js, bridge.js       The interface and its line to C++; mock.js stands in for C++
  engine.js, scenes/       Three.js renderer and the 15 scenes
  effects.js, text.js      Moves, time effects, lens, mirror and trails, effects over everything; words
  finish.js, wording.js    Filters, colour, film grain and transitions; text styles, rows, and what counts as one letter
  logofx.js, marks.js      Changes the logo itself before any scene draws it; pictures beside it
  flash.js, quality.js     Flash Guard and the flash check; the size of the preview
  media.js, clip.js        Photos, clips and models; exact frames of a clip
  songmap.js, director.js  Beat and parts of a song; a look for each part
  timeline.js              Parts, words and curves over the song
  lyrics.js, tapper.js     Timed lyrics and tapping them in
  stems.js, jobs.js        Separate instruments and what each one moves
  looks.js, share.js       Shuffle, variations, undo and auto-change; looks as links
  presets.js, library.js   Factory presets; what is saved for the person
  panel.js, controls.js    The panel and its sliders
  browser.js, stagebox.js  Galleries of looks and effects; handles on the picture
  commands.js, find.js     Every action with its shortcut; finding anything, by other words too (synonyms.js)
  params.js, midi.js       Values and what moves them; MIDI and controllers
  files.js                 Which files can be used, and what to say when one cannot
  ratio.js, cuts.js        Where videos go, their shapes and sizes; which stretch of the song
  video.js, capture.js     Record and render; reading the picture back as NV12
ui/site/                   The website, with a live demo
installer/                 Inno Setup script, Mac package, Microsoft Store package, signing notes
tests/                     Engine and export tests; interface tests in ui/; a host test that loads the built VST3; WindowsTest, run by hand, for Spout and computer audio; mac-install.sh, which installs the package on clean Macs in CI, records and renders
```

## Design notes

- **Logo effects** redraw the logo's texture on every frame, and all scenes sample that texture, so each effect works everywhere without the scenes knowing. In the tunnel, whose logo is solid geometry, the changed flat logo takes its place.
- **Picture Effect** is a parameter of its own because raising the maximum of *Mode* would have shifted automation in existing projects.
- **Filter, Transition, Text Style** and other lists that may grow are whole numbers from 0 to 100, for the same reason. A number this version does not know does nothing.
- **Speed:** each look runs on shaders built for exactly what it uses, prepared in the background before they are needed. Weak graphics get a smaller preview; videos always get every pixel.
- **Flash Guard** follows the brightness of 1296 cells of the picture on the graphics card. Where a flash would be one too many, that place keeps some of the picture before, like a long exposure, so what stands still looks the same as ever. The *Flash* move itself never fires more than three times a second.
- **Instruments** travel from plugin to plugin, and from a DAW to the app, through a small file in shared memory. No routing, and nothing waits.
- **Frames** are converted to NV12 on the GPU and sent over a WebSocket to 127.0.0.1. JUCE's bridge carries JSON only, and `fetch()` managed about 80 MB/s where 1080p60 needs 190. API calls need a random per-instance token.
- **Live sync:** the audio sample count is the clock. Each frame carries the index it was drawn for, and missing frames are filled by repeating one, so sound and picture cannot drift.
- **Offline** uses the same analyser and a fixed time step.
- **Encoder:** "Auto" times the encoders on a short clip. It takes a hardware encoder only if that is fast enough; some integrated GPUs are slower than x264.

## Licence

[AGPLv3](LICENSE), as required by the free licence of JUCE 8. Distributing a closed-source version needs a commercial JUCE licence. Three.js is MIT. Spout is BSD 2-Clause, © Lynn Jarvis; see [THIRD-PARTY.txt](THIRD-PARTY.txt). FFmpeg is run as a separate program. The Mac installer includes a copy under GPL version 2 or later; its source is attached to each release. The Windows installer does not include it.
