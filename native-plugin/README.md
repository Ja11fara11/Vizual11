# Vizual11 — Native VST3 / AU / Standalone Plugin

Cross-platform **JUCE 8 + CMake + OpenGL 3.2 Core Profile** audio-reactive logo visualizer plugin.

## Automatic Cloud Builds (GitHub Actions)
After pushing this repository to GitHub, open the **Actions** tab to download ready-to-install binaries built automatically on:
- **macOS Universal (`arm64` + `x86_64`)**: `Vizual11.vst3`, `Vizual11.component` (AU), and `Vizual11.app` (Standalone)
- **Windows x64**: `Vizual11.vst3` and `Vizual11.exe` (Standalone)
- **Linux x64**: `Vizual11.vst3` and `Vizual11` (Standalone)

## Build Locally
```bash
cmake -S native-plugin -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel
```

## Validate Audio Unit (macOS)
```bash
auval -v aufx Vzvl Vz11
```
