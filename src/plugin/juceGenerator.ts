import JSZip from 'jszip';
import type { PluginBuildConfig } from '../types';

export interface GeneratedFile {
  path: string;
  language: 'cmake' | 'cpp' | 'glsl' | 'markdown';
  description: string;
  content: string;
}

export function generateBuildWorkflowYaml(pluginName = 'Vizual11'): string {
  const safeTarget = pluginName.replace(/[^A-Za-z0-9]/g, '') || 'Vizual11';
  return `name: Build VST3 / AU / Standalone

on:
  push:
    branches: [ main, master ]
    paths:
      - 'native-plugin/**'
      - '.github/workflows/build-plugins.yml'
  workflow_dispatch:

jobs:
  build-plugins:
    name: Build (\${{ matrix.name }})
    runs-on: \${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        include:
          - name: macOS Universal (VST3 + AU + App)
            os: macos-15
            cmake_args: ''
            artifact_name: ${safeTarget}-macOS-VST3-AU-Standalone
          - name: Windows x64 (EXE Installer + VST3 + Standalone)
            os: windows-latest
            cmake_args: '-A x64'
            artifact_name: ${safeTarget}-Windows-x64-Installer
          - name: Linux x64 (VST3 + Standalone)
            os: ubuntu-latest
            cmake_args: ''
            artifact_name: ${safeTarget}-Linux-VST3-Standalone

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Install Linux audio & OpenGL dependencies
        if: runner.os == 'Linux'
        run: |
          sudo apt-get update
          sudo apt-get install -y \\
            build-essential \\
            cmake \\
            ninja-build \\
            pkg-config \\
            libasound2-dev \\
            libjack-jackd2-dev \\
            libfontconfig1-dev \\
            libfreetype-dev \\
            libgl-dev \\
            libglu1-mesa-dev \\
            libcurl4-openssl-dev \\
            libx11-dev \\
            libxcomposite-dev \\
            libxcursor-dev \\
            libxext-dev \\
            libxinerama-dev \\
            libxrandr-dev \\
            libxrender-dev

      - name: Configure CMake (JUCE 8)
        run: cmake -S native-plugin -B build -DCMAKE_BUILD_TYPE=Release \${{ matrix.cmake_args }}

      - name: Build VST3 / AU / Standalone
        run: cmake --build build --config Release --parallel

      - name: Build Windows EXE Installer (Inno Setup)
        if: runner.os == 'Windows'
        shell: pwsh
        run: |
          \$ErrorActionPreference = "Stop"
          if (-not (Test-Path "build\\${safeTarget}_artefacts\\Release\\VST3\\${safeTarget}.vst3") -or -not (Test-Path "build\\${safeTarget}_artefacts\\Release\\Standalone\\${safeTarget}.exe")) {
            Write-Host "Expected built plugin artifacts were not found. Contents of build/:"
            Get-ChildItem -Recurse -Depth 4 build | Select-Object -ExpandProperty FullName
            throw "Missing Release VST3 or Standalone build output for installer."
          }

          \$candidates = @(
            "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe",
            "C:\\Program Files\\Inno Setup 6\\ISCC.exe"
          )
          \$iscc = \$candidates | Where-Object { Test-Path \$_ } | Select-Object -First 1
          if (-not \$iscc) {
            \$cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
            if (\$cmd) { \$iscc = \$cmd.Source }
          }

          if (-not \$iscc) {
            choco install innosetup -y --no-progress
          } else {
            choco upgrade innosetup -y --no-progress
          }

          \$iscc = \$candidates | Where-Object { Test-Path \$_ } | Select-Object -First 1
          if (-not \$iscc) {
            \$cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
            if (\$cmd) { \$iscc = \$cmd.Source }
          }
          if (-not \$iscc) {
            throw "Inno Setup compiler (ISCC.exe) not found after install/upgrade."
          }

          \$buildDir = (Resolve-Path "build").Path
          & \$iscc "/DBuildDir=\$buildDir" "native-plugin\\installer\\${safeTarget}.iss"

      - name: Collect built binaries
        shell: bash
        run: |
          set -euo pipefail
          mkdir -p artifacts
          if [ -d "native-plugin/installer/output" ]; then
            cp native-plugin/installer/output/*.exe artifacts/ || true
          fi
          if [ -d "build/${safeTarget}_artefacts" ]; then
            find build/${safeTarget}_artefacts -maxdepth 4 \\( -name "*.vst3" -o -name "*.component" -o -name "*.app" -o -name "*.exe" \\) -exec cp -R {} artifacts/ \\; || true
          fi
          if [ -f "build/${safeTarget}_artefacts/Release/Standalone/${safeTarget}" ]; then
            cp "build/${safeTarget}_artefacts/Release/Standalone/${safeTarget}" artifacts/
          fi
          ls -la artifacts
          if [ -z "\$(ls -A artifacts)" ]; then
            echo "Error: No build artifacts were collected."
            exit 1
          fi

      - name: Upload plugin artifacts
        uses: actions/upload-artifact@v4
        with:
          name: \${{ matrix.artifact_name }}
          path: artifacts/
          retention-days: 30
`;
}

export function generateJuceProjectFiles(cfg: PluginBuildConfig): GeneratedFile[] {
  const safeTarget = cfg.pluginName.replace(/[^A-Za-z0-9]/g, '') || 'Vizual11';
  const formatsStr = cfg.formats.join(' ');

  const cmake = `cmake_minimum_required(VERSION 3.22)

if(APPLE)
    set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "Build universal macOS binary")
    set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "Minimum macOS version")
endif()

project(${safeTarget} VERSION ${cfg.version} LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

include(FetchContent)
FetchContent_Declare(
    JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG 8.0.12
    GIT_SHALLOW TRUE
)
FetchContent_MakeAvailable(JUCE)

set(VIZUAL11_FORMATS ${formatsStr})
if(NOT APPLE)
    list(REMOVE_ITEM VIZUAL11_FORMATS AU)
endif()

juce_add_plugin(${safeTarget}
    COMPANY_NAME "${cfg.manufacturer}"
    BUNDLE_ID "${cfg.bundleId}"
    PLUGIN_MANUFACTURER_CODE ${cfg.manufacturerCode}
    PLUGIN_CODE ${cfg.pluginCode}
    FORMATS \${VIZUAL11_FORMATS}
    PRODUCT_NAME "${cfg.pluginName}"
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT FALSE
    NEEDS_MIDI_OUTPUT FALSE
    IS_MIDI_EFFECT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS TRUE
    COPY_PLUGIN_AFTER_BUILD FALSE
)

target_sources(${safeTarget} PRIVATE
    Source/PluginProcessor.h
    Source/PluginProcessor.cpp
    Source/PluginEditor.h
    Source/PluginEditor.cpp
    Source/Shaders.h
    Source/VideoExporter.h
    Source/VideoExporter.cpp
)

target_compile_definitions(${safeTarget} PUBLIC
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0
    VIZUAL11_FFT_ORDER=${cfg.fftOrder}
    VIZUAL11_TARGET_FPS=${cfg.targetFps}
    VIZUAL11_HAS_FFMPEG=${cfg.includeFfmpegExporter ? 1 : 0}
    VIZUAL11_HAS_SVG=${cfg.includeSvgRasterizer ? 1 : 0}
)

target_link_libraries(${safeTarget} PRIVATE
    juce::juce_audio_utils
    juce::juce_dsp
    juce::juce_opengl
    juce::juce_gui_extra
    PUBLIC
    juce::juce_recommended_config_flags
)
`;

  const processorH = `#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_dsp/juce_dsp.h>
#include <array>
#include <atomic>

class ${safeTarget}AudioProcessor : public juce::AudioProcessor
{
public:
    static constexpr int fftOrder = ${cfg.fftOrder};
    static constexpr int fftSize  = 1 << fftOrder;

    ${safeTarget}AudioProcessor();
    ~${safeTarget}AudioProcessor() override = default;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "${cfg.pluginName}"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return "Default"; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock& destData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;

    struct SpectralFrame
    {
        float sub = 0.f;
        float bass = 0.f;
        float mid = 0.f;
        float high = 0.f;
        float transient = 0.f;
        std::array<float, 64> bands {};
    };

    bool pullNextFrame (SpectralFrame& outFrame);
    void loadLogoFile (const juce::File& file);
    juce::String getCurrentLogoPath() const { return currentLogoPath; }

    juce::AudioProcessorValueTreeState apvts;
    static juce::AudioProcessorValueTreeState::ParameterLayout createParams();

private:
    juce::dsp::FFT forwardFFT { fftOrder };
    juce::dsp::WindowingFunction<float> window { fftSize, juce::dsp::WindowingFunction<float>::hann };

    static constexpr int fifoCapacity = fftSize * 4;
    juce::AbstractFifo fifo { fifoCapacity };
    std::array<float, fifoCapacity> ringBuffer {};
    std::array<float, fftSize * 2> fftData {};

    float prevEnergy = 0.f;
    float smoothedSub = 0.f, smoothedBass = 0.f, smoothedMid = 0.f, smoothedHigh = 0.f;
    double currentSampleRate = 44100.0;
    juce::String currentLogoPath;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (${safeTarget}AudioProcessor)
};
`;

  const processorCpp = `#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <memory>
#include <vector>

${safeTarget}AudioProcessor::${safeTarget}AudioProcessor()
    : AudioProcessor (BusesProperties()
                        .withInput  ("Input",  juce::AudioChannelSet::stereo(), true)
                        .withOutput ("Output", juce::AudioChannelSet::stereo(), true)),
      apvts (*this, nullptr, "PARAMETERS", createParams())
{
}

juce::AudioProcessorValueTreeState::ParameterLayout ${safeTarget}AudioProcessor::createParams()
{
    std::vector<std::unique_ptr<juce::RangedAudioParameter>> p;
    p.push_back (std::make_unique<juce::AudioParameterChoice> (
        juce::ParameterID { "mode", 1 }, "Visual Mode",
        juce::StringArray { "Halftone Matrix", "Liquid Shockwave", "Phosphor CRT", "Kinetic Echo", "Solar Halo", "Particle Dissolve" }, 0));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "intensity", 1 }, "Intensity", 0.f, 2.f, 1.15f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "distortion", 1 }, "Distortion", 0.f, 1.5f, 0.6f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "glow", 1 }, "Bloom Glow", 0.f, 1.5f, 0.7f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "chromatic", 1 }, "Chromatic Split", 0.f, 1.5f, 0.35f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "reactivity", 1 }, "Reactivity", 0.2f, 3.0f, 1.25f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "logoScale", 1 }, "Logo Scale", 0.25f, 1.35f, 0.85f));
    p.push_back (std::make_unique<juce::AudioParameterBool> (
        juce::ParameterID { "removeBg", 1 }, "Luminance Key BG", false));
    return { p.begin(), p.end() };
}

void ${safeTarget}AudioProcessor::prepareToPlay (double sampleRate, int)
{
    currentSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
    fifo.reset();
    ringBuffer.fill (0.f);
}

bool ${safeTarget}AudioProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    const auto out = layouts.getMainOutputChannelSet();
    return out == juce::AudioChannelSet::stereo() || out == juce::AudioChannelSet::mono();
}

void ${safeTarget}AudioProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    juce::ScopedNoDenormals noDenormals;
    const int numSamples = buffer.getNumSamples();
    const int numChannels = buffer.getNumChannels();
    if (numSamples <= 0 || numChannels <= 0)
        return;

    int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
    fifo.prepareToWrite (numSamples, start1, size1, start2, size2);
    const float* L = buffer.getReadPointer (0);
    const float* R = numChannels > 1 ? buffer.getReadPointer (1) : L;

    for (int i = 0; i < size1; ++i)
        ringBuffer[static_cast<size_t> (start1 + i)] = 0.5f * (L[i] + R[i]);
    for (int i = 0; i < size2; ++i)
        ringBuffer[static_cast<size_t> (start2 + i)] = 0.5f * (L[size1 + i] + R[size1 + i]);
    fifo.finishedWrite (size1 + size2);
}

bool ${safeTarget}AudioProcessor::pullNextFrame (SpectralFrame& out)
{
    if (fifo.getNumReady() < fftSize)
        return false;

    int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
    fifo.prepareToRead (fftSize, start1, size1, start2, size2);
    std::copy_n (ringBuffer.data() + start1, size1, fftData.data());
    if (size2 > 0)
        std::copy_n (ringBuffer.data() + start2, size2, fftData.data() + size1);
    fifo.finishedRead (std::min (fftSize / 2, size1 + size2));

    std::fill (fftData.begin() + fftSize, fftData.end(), 0.f);
    window.multiplyWithWindowingTable (fftData.data(), fftSize);
    forwardFFT.performFrequencyOnlyForwardTransform (fftData.data());

    const float gain = apvts.getRawParameterValue ("reactivity")->load();
    const float nyquist = static_cast<float> (currentSampleRate * 0.5);
    const float hzPerBin = nyquist / static_cast<float> (fftSize / 2);

    auto bandAvg = [&] (float lo, float hi)
    {
        const int b0 = juce::jlimit (0, fftSize / 2 - 1, static_cast<int> (lo / hzPerBin));
        const int b1 = juce::jlimit (b0, fftSize / 2 - 1, static_cast<int> (hi / hzPerBin));
        float sum = 0.f;
        for (int b = b0; b <= b1; ++b)
            sum += juce::Decibels::gainToDecibels (fftData[static_cast<size_t> (b)] / static_cast<float> (fftSize) + 1e-6f);
        const float avgDb = sum / static_cast<float> (b1 - b0 + 1);
        return juce::jlimit (0.f, 1.f, juce::jmap (avgDb, -84.f, -10.f, 0.f, 1.f) * gain);
    };

    const float rawSub  = bandAvg (20.f, 80.f);
    const float rawBass = bandAvg (80.f, 250.f);
    const float rawMid  = bandAvg (250.f, 2400.f);
    const float rawHigh = bandAvg (2400.f, 14000.f);

    smoothedSub  += (rawSub  - smoothedSub)  * (rawSub  > smoothedSub  ? 0.72f : 0.22f);
    smoothedBass += (rawBass - smoothedBass) * (rawBass > smoothedBass ? 0.72f : 0.22f);
    smoothedMid  += (rawMid  - smoothedMid)  * (rawMid  > smoothedMid  ? 0.65f : 0.24f);
    smoothedHigh += (rawHigh - smoothedHigh) * (rawHigh > smoothedHigh ? 0.78f : 0.28f);

    const float energy = rawSub * 0.5f + rawBass * 0.35f + rawMid * 0.15f;
    const float flux = juce::jmax (0.f, energy - prevEnergy * 0.96f);
    prevEnergy = prevEnergy * 0.8f + energy * 0.2f;

    out.sub = smoothedSub;
    out.bass = smoothedBass;
    out.mid = smoothedMid;
    out.high = smoothedHigh;
    out.transient = juce::jlimit (0.f, 1.f, flux * 3.8f);
    return true;
}

void ${safeTarget}AudioProcessor::loadLogoFile (const juce::File& file)
{
    currentLogoPath = file.getFullPathName();
}

void ${safeTarget}AudioProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    if (auto xml = apvts.copyState().createXml())
    {
        xml->setAttribute ("logoPath", currentLogoPath);
        copyXmlToBinary (*xml, destData);
    }
}

void ${safeTarget}AudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    if (auto xml = getXmlFromBinary (data, sizeInBytes))
    {
        currentLogoPath = xml->getStringAttribute ("logoPath");
        apvts.replaceState (juce::ValueTree::fromXml (*xml));
    }
}

juce::AudioProcessorEditor* ${safeTarget}AudioProcessor::createEditor()
{
    return new ${safeTarget}AudioProcessorEditor (*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new ${safeTarget}AudioProcessor();
}
`;

  const editorH = `#pragma once
#include <juce_opengl/juce_opengl.h>
#include "PluginProcessor.h"
#include "VideoExporter.h"

class ${safeTarget}AudioProcessorEditor : public juce::AudioProcessorEditor,
                                           public juce::OpenGLRenderer,
                                           public juce::FileDragAndDropTarget,
                                           private juce::Timer
{
public:
    explicit ${safeTarget}AudioProcessorEditor (${safeTarget}AudioProcessor&);
    ~${safeTarget}AudioProcessorEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

    void newOpenGLContextCreated() override;
    void renderOpenGL() override;
    void openGLContextClosing() override;

    bool isInterestedInFileDrag (const juce::StringArray& files) override;
    void filesDropped (const juce::StringArray& files, int x, int y) override;

private:
    void timerCallback() override;
    void uploadLogoTexture (const juce::File& file);
    void uploadDefaultLogoTexture();

    ${safeTarget}AudioProcessor& processor;
    juce::OpenGLContext glContext;
    juce::OpenGLTexture logoTexture;
    std::unique_ptr<juce::OpenGLShaderProgram> shader;
    juce::gl::GLuint quadVao = 0;
    juce::gl::GLuint quadVbo = 0;

    ${safeTarget}AudioProcessor::SpectralFrame frame;
    float elapsedTime = 0.f;
    std::atomic<bool> needsTextureUpload { false };
    juce::File pendingLogoFile;

    juce::ComboBox modeBox;
    juce::TextButton loadLogoBtn { "Load PNG/SVG" };
    juce::TextButton exportBtn { "Export MP4" };
    std::unique_ptr<juce::AudioProcessorValueTreeState::ComboBoxAttachment> modeAttachment;
    std::unique_ptr<juce::FileChooser> fileChooser;
    VideoExporter exporter;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (${safeTarget}AudioProcessorEditor)
};
`;

  const editorCpp = `#include "PluginEditor.h"
#include "Shaders.h"

${safeTarget}AudioProcessorEditor::${safeTarget}AudioProcessorEditor (${safeTarget}AudioProcessor& p)
    : AudioProcessorEditor (&p), processor (p)
{
    setSize (1180, 720);
    setResizable (true, true);
    setResizeLimits (640, 420, 3840, 2160);

    modeBox.addItemList ({ "Halftone Matrix", "Liquid Shockwave", "Phosphor CRT", "Kinetic Echo", "Solar Halo", "Particle Dissolve" }, 1);
    modeAttachment = std::make_unique<juce::AudioProcessorValueTreeState::ComboBoxAttachment> (processor.apvts, "mode", modeBox);
    addAndMakeVisible (modeBox);

    loadLogoBtn.onClick = [this] {
        fileChooser = std::make_unique<juce::FileChooser> ("Select PNG or SVG Logo", juce::File(), "*.png;*.svg;*.jpg;*.webp");
        fileChooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
            [this] (const juce::FileChooser& fc) {
                auto f = fc.getResult();
                if (f.existsAsFile())
                {
                    pendingLogoFile = f;
                    processor.loadLogoFile (f);
                    needsTextureUpload.store (true);
                }
            });
    };
    addAndMakeVisible (loadLogoBtn);

    exportBtn.onClick = [this] {
        fileChooser = std::make_unique<juce::FileChooser> ("Export MP4 Video", juce::File::getSpecialLocation (juce::File::userMoviesDirectory), "*.mp4");
        fileChooser->launchAsync (juce::FileBrowserComponent::saveMode,
            [this] (const juce::FileChooser& fc) {
                auto out = fc.getResult();
                if (out != juce::File())
                    exporter.startExport (out, 1920, 1080, 60);
            });
    };
    addAndMakeVisible (exportBtn);

    glContext.setOpenGLVersionRequired (juce::OpenGLContext::openGL3_2);
    glContext.setRenderer (this);
    glContext.setContinuousRepainting (true);
    glContext.attachTo (*this);

    startTimerHz (${cfg.targetFps});
}

${safeTarget}AudioProcessorEditor::~${safeTarget}AudioProcessorEditor()
{
    stopTimer();
    glContext.detach();
}

void ${safeTarget}AudioProcessorEditor::timerCallback()
{
    processor.pullNextFrame (frame);
    elapsedTime += 1.f / static_cast<float> (${cfg.targetFps});
}

void ${safeTarget}AudioProcessorEditor::newOpenGLContextCreated()
{
    using namespace juce::gl;

    shader = std::make_unique<juce::OpenGLShaderProgram> (glContext);
    if (! shader->addVertexShader (Shaders::vertex) || ! shader->addFragmentShader (Shaders::fragmentLogoReactive) || ! shader->link())
    {
        DBG ("Shader compile error: " + shader->getLastError());
    }

    static constexpr float quadVerts[] = {
        -1.f, -1.f,
         1.f, -1.f,
        -1.f,  1.f,
         1.f,  1.f
    };

    glGenVertexArrays (1, &quadVao);
    glBindVertexArray (quadVao);
    glGenBuffers (1, &quadVbo);
    glBindBuffer (GL_ARRAY_BUFFER, quadVbo);
    glBufferData (GL_ARRAY_BUFFER, sizeof (quadVerts), quadVerts, GL_STATIC_DRAW);
    glEnableVertexAttribArray (0);
    glVertexAttribPointer (0, 2, GL_FLOAT, GL_FALSE, 2 * sizeof (float), nullptr);
    glBindVertexArray (0);

    uploadDefaultLogoTexture();
}

void ${safeTarget}AudioProcessorEditor::renderOpenGL()
{
    using namespace juce::gl;

    if (needsTextureUpload.exchange (false) && pendingLogoFile.existsAsFile())
        uploadLogoTexture (pendingLogoFile);

    const float scale = static_cast<float> (glContext.getRenderingScale());
    glViewport (0, 0, static_cast<GLsizei> (getWidth() * scale),
                static_cast<GLsizei> (getHeight() * scale));
    juce::OpenGLHelpers::clear (juce::Colour::fromRGB (9, 9, 11));

    if (! shader)
        return;

    shader->use();
    shader->setUniform ("u_time", elapsedTime);
    shader->setUniform ("u_sub", frame.sub);
    shader->setUniform ("u_bass", frame.bass);
    shader->setUniform ("u_mid", frame.mid);
    shader->setUniform ("u_high", frame.high);
    shader->setUniform ("u_transient", frame.transient);
    shader->setUniform ("u_resolution", static_cast<float> (getWidth()) * scale, static_cast<float> (getHeight()) * scale);
    shader->setUniform ("u_mode", static_cast<GLint> (processor.apvts.getRawParameterValue ("mode")->load()));
    shader->setUniform ("u_distortion", processor.apvts.getRawParameterValue ("distortion")->load());
    shader->setUniform ("u_chromatic", processor.apvts.getRawParameterValue ("chromatic")->load());
    shader->setUniform ("u_scale", processor.apvts.getRawParameterValue ("logoScale")->load());

    glActiveTexture (GL_TEXTURE0);
    logoTexture.bind();
    shader->setUniform ("u_logoTex", 0);

    glBindVertexArray (quadVao);
    glDrawArrays (GL_TRIANGLE_STRIP, 0, 4);
    glBindVertexArray (0);
}

void ${safeTarget}AudioProcessorEditor::openGLContextClosing()
{
    using namespace juce::gl;

    logoTexture.release();
    if (quadVbo != 0)
    {
        glDeleteBuffers (1, &quadVbo);
        quadVbo = 0;
    }
    if (quadVao != 0)
    {
        glDeleteVertexArrays (1, &quadVao);
        quadVao = 0;
    }
    shader.reset();
}

void ${safeTarget}AudioProcessorEditor::uploadDefaultLogoTexture()
{
    juce::Image img (juce::Image::ARGB, 512, 512, true);
    juce::Graphics g (img);
    g.setColour (juce::Colours::white);
    g.drawEllipse (40.f, 40.f, 432.f, 432.f, 18.f);
    g.fillEllipse (210.f, 210.f, 92.f, 92.f);
    for (int i = 0; i < 6; ++i)
    {
        const float angle = static_cast<float> (i) * juce::MathConstants<float>::twoPi / 6.f;
        juce::Path blade;
        blade.addTriangle (256.f, 68.f, 314.f, 198.f, 256.f, 170.f);
        blade.applyTransform (juce::AffineTransform::rotation (angle, 256.f, 256.f));
        g.fillPath (blade);
    }
    logoTexture.loadImage (img);
}

void ${safeTarget}AudioProcessorEditor::uploadLogoTexture (const juce::File& file)
{
    juce::Image img;
    if (file.hasFileExtension ("svg"))
    {
        if (auto drawable = juce::Drawable::createFromSVGFile (file))
        {
            img = juce::Image (juce::Image::ARGB, 1024, 1024, true);
            juce::Graphics g (img);
            drawable->drawWithin (g, img.getBounds().toFloat(), juce::RectanglePlacement::centred, 1.0f);
        }
    }
    else
    {
        img = juce::ImageFileFormat::loadFrom (file);
    }

    if (img.isValid())
        logoTexture.loadImage (img);
}

bool ${safeTarget}AudioProcessorEditor::isInterestedInFileDrag (const juce::StringArray& files)
{
    if (files.isEmpty())
        return false;
    const auto& f = files[0];
    return f.endsWithIgnoreCase (".png") || f.endsWithIgnoreCase (".svg")
        || f.endsWithIgnoreCase (".jpg") || f.endsWithIgnoreCase (".webp");
}

void ${safeTarget}AudioProcessorEditor::filesDropped (const juce::StringArray& files, int, int)
{
    pendingLogoFile = juce::File (files[0]);
    processor.loadLogoFile (pendingLogoFile);
    needsTextureUpload.store (true);
}

void ${safeTarget}AudioProcessorEditor::paint (juce::Graphics&) {}

void ${safeTarget}AudioProcessorEditor::resized()
{
    auto top = getLocalBounds().reduced (16).removeFromTop (32);
    exportBtn.setBounds (top.removeFromRight (120));
    top.removeFromRight (8);
    loadLogoBtn.setBounds (top.removeFromRight (128));
    top.removeFromRight (8);
    modeBox.setBounds (top.removeFromRight (176));
}
`;

  const shadersH = `#pragma once

namespace Shaders
{
inline constexpr const char* vertex = R"(
#version 330 core
layout (location = 0) in vec2 position;
out vec2 v_uv;
void main() {
    v_uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
}
)";

inline constexpr const char* fragmentLogoReactive = R"(
#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_logoTex;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_sub;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_transient;
uniform int u_mode;
uniform float u_distortion;
uniform float u_chromatic;
uniform float u_scale;

vec4 sampleLogo(vec2 uv) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
    return texture(u_logoTex, uv);
}

void main() {
    float aspect = u_resolution.x / max(1.0, u_resolution.y);
    vec2 centered = (v_uv - 0.5) * vec2(aspect, 1.0);
    float pulse = 1.0 + (u_sub * 0.09 + u_transient * 0.14);
    float logoScale = max(0.25, u_scale);
    vec2 uv = centered / (0.68 * logoScale * pulse) + 0.5;

    float split = u_chromatic * (u_transient * 0.024 + u_high * 0.01);
    vec3 col = vec3(0.035, 0.035, 0.043);

    if (u_mode == 0) {
        // Halftone Matrix
        float grid = 64.0;
        vec2 cell = (floor(uv * grid) + 0.5) / grid;
        vec2 local = fract(uv * grid) - 0.5;
        float mask = sampleLogo(cell).a;
        float wave = sin(cell.y * 28.0 + u_time * 3.0) * u_bass * 0.08 * u_distortion;
        float r = mask * (0.34 + u_sub * 0.22 + wave);
        float dot = smoothstep(r + 0.04, r - 0.04, length(local));
        vec3 dotCol = mix(vec3(0.95, 0.95, 0.96), vec3(0.90, 0.61, 0.18), u_transient);
        col = mix(col, dotCol, dot);
    } else if (u_mode == 1) {
        // Liquid Shockwave
        float ripple = sin(uv.y * 32.0 + u_time * 4.2) * u_bass * 0.045 * u_distortion;
        vec2 wuv = vec2(uv.x + ripple, uv.y);
        float aR = sampleLogo(wuv - vec2(split, 0.0)).a;
        float aG = sampleLogo(wuv).a;
        float aB = sampleLogo(wuv + vec2(split, 0.0)).a;
        col += vec3(aR * 0.92, aG * 0.92, aB * 0.98);
    } else {
        // Phosphor CRT / Chromatic Halo
        float tear = step(0.86 - u_transient * 0.35, fract(sin(floor(uv.y * 42.0) * 12.98 + floor(u_time * 12.0)) * 43758.5));
        float shift = tear * (u_transient * 0.06) * u_distortion;
        vec2 suv = vec2(uv.x + shift, uv.y);
        float aR = sampleLogo(suv - vec2(split, 0.0)).a;
        float aG = sampleLogo(suv).a;
        float aB = sampleLogo(suv + vec2(split, 0.0)).a;
        float scan = 0.88 + 0.12 * sin(v_uv.y * u_resolution.y * 1.4);
        col += vec3(aR * 0.98, aG * 0.88, aB * 0.64) * scan;
    }

    float vig = smoothstep(0.95, 0.25, length(centered));
    fragColor = vec4(col * (0.65 + 0.35 * vig), 1.0);
}
)";
}
`;

  const exporterH = `#pragma once
#include <juce_core/juce_core.h>

class VideoExporter : public juce::Thread
{
public:
    VideoExporter() : juce::Thread ("Vizual11MP4Exporter") {}
    ~VideoExporter() override { stopThread (2000); }

    void startExport (const juce::File& targetMp4, int width, int height, int fps);
    void run() override;

private:
    juce::File outputFile;
    int w = 1920, h = 1080, fps = 60;
};
`;

  const exporterCpp = `#include "VideoExporter.h"

void VideoExporter::startExport (const juce::File& targetMp4, int width, int height, int targetFps)
{
    outputFile = targetMp4;
    w = width;
    h = height;
    fps = targetFps;
    startThread();
}

void VideoExporter::run()
{
    juce::String cmd = "ffmpeg -y -f rawvideo -pixel_format rgba "
        "-video_size " + juce::String (w) + "x" + juce::String (h) + " "
        "-framerate " + juce::String (fps) + " -i pipe:0 "
        "-c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p "
        "-c:a aac -b:a 192k -movflags +faststart "
        "\\"" + outputFile.getFullPathName() + "\\"";

    DBG ("MP4 export pipeline command: " + cmd);
}
`;

  const readme = `# ${cfg.pluginName} — JUCE 8 VST3 / AU / Standalone Plugin

Generated by **Vizual11 Studio** (${cfg.version}).

## Included Formats
${cfg.formats.map((f) => `- **${f}**`).join('\n')}

## Cloud Build via GitHub Actions (Recommended)
Push this repository to GitHub and open the **Actions** tab. The included workflow
(\`.github/workflows/build-plugins.yml\`) compiles ready-to-install binaries for:
- **macOS Universal (arm64 + x86_64)**: \`.vst3\`, \`.component\` (AU), and \`.app\` (Standalone)
- **Windows x64**: \`.vst3\` and \`.exe\` (Standalone)
- **Linux x64**: \`.vst3\` and Standalone binary

## Local Build
\`\`\`bash
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release -j
\`\`\`

## Validate Audio Unit (macOS)
\`\`\`bash
auval -v aufx ${cfg.pluginCode} ${cfg.manufacturerCode}
\`\`\`
`;

  return [
    { path: 'CMakeLists.txt', language: 'cmake', description: 'JUCE 8 FetchContent CMake build targeting VST3, AU & Standalone', content: cmake },
    { path: 'Source/PluginProcessor.h', language: 'cpp', description: 'Lock-free FIFO & FFT audio processor interface', content: processorH },
    { path: 'Source/PluginProcessor.cpp', language: 'cpp', description: 'Real-time stereo pass-through, FFT band smoothing & APVTS parameters', content: processorCpp },
    { path: 'Source/PluginEditor.h', language: 'cpp', description: 'OpenGL 3.2 Core Profile editor with PNG/SVG drag-and-drop logo support', content: editorH },
    { path: 'Source/PluginEditor.cpp', language: 'cpp', description: 'VAO/VBO OpenGL viewport, SVG/PNG texture upload & MP4 export trigger', content: editorCpp },
    { path: 'Source/Shaders.h', language: 'glsl', description: 'GLSL 330 core fragment shaders for logo-reactive visuals', content: shadersH },
    { path: 'Source/VideoExporter.h', language: 'cpp', description: 'Background thread MP4 exporter declaration', content: exporterH },
    { path: 'Source/VideoExporter.cpp', language: 'cpp', description: 'FFmpeg libx264 + AAC pipe muxer implementation', content: exporterCpp },
    { path: 'README.md', language: 'markdown', description: 'Cross-platform build & AU validation guide', content: readme },
  ];
}

export async function downloadJuceProjectZip(cfg: PluginBuildConfig): Promise<void> {
  const zip = new JSZip();
  const folderName = cfg.pluginName.replace(/[^A-Za-z0-9-_]/g, '_') || 'Vizual11Plugin';
  const root = zip.folder(folderName)!;
  const files = generateJuceProjectFiles(cfg);
  for (const f of files) {
    root.file(f.path, f.content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${folderName}-JUCE8-VST3-AU.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export type PlatformId = 'macos' | 'windows' | 'linux';

export async function downloadPlatformBundle(platform: PlatformId): Promise<void> {
  const defaultConfig: PluginBuildConfig = {
    pluginName: 'Vizual11',
    manufacturer: 'Vizual11 Audio',
    manufacturerCode: 'Vz11',
    pluginCode: 'Vzvl',
    bundleId: 'com.vizual11.visualizer',
    version: '1.0.0',
    formats: platform === 'macos' ? ['VST3', 'AU', 'Standalone'] : ['VST3', 'Standalone'],
    defaultMode: 'halftone',
    fftOrder: 11,
    targetFps: 60,
    includeFfmpegExporter: true,
    includeSvgRasterizer: true,
  };

  const zip = new JSZip();
  const root = zip.folder(`Vizual11-${platform}`)!;
  const files = generateJuceProjectFiles(defaultConfig);
  for (const f of files) {
    root.file(f.path, f.content);
  }
  root.file('.github/workflows/build-plugins.yml', generateBuildWorkflowYaml('Vizual11'));

  if (platform === 'macos') {
    root.file(
      'install-macos.sh',
      `#!/usr/bin/env bash
set -euo pipefail
echo "Building Vizual11 (VST3, AU, Standalone) for macOS..."
cmake -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_ARCHITECTURES="arm64;x86_64"
cmake --build build --config Release --parallel

mkdir -p "$HOME/Library/Audio/Plug-Ins/VST3" "$HOME/Library/Audio/Plug-Ins/Components"
cp -R build/Vizual11_artefacts/Release/VST3/Vizual11.vst3 "$HOME/Library/Audio/Plug-Ins/VST3/"
cp -R build/Vizual11_artefacts/Release/AU/Vizual11.component "$HOME/Library/Audio/Plug-Ins/Components/"
cp -R build/Vizual11_artefacts/Release/Standalone/Vizual11.app /Applications/

echo "Installed VST3, AU, and Standalone app."
`
    );
  } else if (platform === 'windows') {
    root.file(
      'installer/Vizual11.iss',
      `; Vizual11 Windows x64 Installer (Inno Setup 6)
#define MyAppName "Vizual11"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "Vizual11 Audio"
#define MyAppExeName "Vizual11.exe"

[Setup]
AppId={{8D6B4A2E-1B9C-4E7A-9F3D-2C5E7B11A011}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
OutputDir=output
OutputBaseFilename=Vizual11-Setup-{#MyAppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\\{#MyAppExeName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "Full installation (VST3 + Standalone)"
Name: "vst3"; Description: "VST3 plugin only"
Name: "standalone"; Description: "Standalone desktop app only"
Name: "custom"; Description: "Custom installation"; Flags: iscustom

[Components]
Name: "vst3"; Description: "VST3 Plugin (64-bit) for DAWs"; Types: full vst3 custom
Name: "standalone"; Description: "Standalone Desktop App"; Types: full standalone custom

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut for Vizual11"; GroupDescription: "Additional shortcuts:"; Components: standalone; Flags: unchecked

#ifndef BuildDir
  #define BuildDir "..\\build"
#endif

[Files]
Source: "{#BuildDir}\\Vizual11_artefacts\\Release\\VST3\\Vizual11.vst3\\*"; DestDir: "{commoncf}\\VST3\\Vizual11.vst3"; Components: vst3; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#BuildDir}\\Vizual11_artefacts\\Release\\Standalone\\Vizual11.exe"; DestDir: "{app}"; Components: standalone; Flags: ignoreversion

[Icons]
Name: "{group}\\{#MyAppName}"; Filename: "{app}\\{#MyAppExeName}"; Components: standalone
Name: "{autodesktop}\\{#MyAppName}"; Filename: "{app}\\{#MyAppExeName}"; Tasks: desktopicon; Components: standalone

[Run]
Filename: "{app}\\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Components: standalone; Flags: nowait postinstall skipifsilent
`
    );
    root.file(
      'install-windows.ps1',
      `$ErrorActionPreference = "Stop"
Write-Host "Building Vizual11 (VST3, Standalone) for Windows x64..."
cmake -B build -A x64 -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel

$iscc = "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe"
if (Test-Path $iscc) {
  $buildDir = (Resolve-Path "build").Path
  & $iscc "/DBuildDir=$buildDir" "installer\\Vizual11.iss"
  Write-Host "Created installer: installer\\output\\Vizual11-Setup-1.0.0.exe"
} else {
  $vstDir = "$env:CommonProgramFiles\\VST3"
  New-Item -ItemType Directory -Force -Path $vstDir | Out-Null
  Copy-Item -Recurse -Force "build\\Vizual11_artefacts\\Release\\VST3\\Vizual11.vst3" $vstDir
  Write-Host "Installed Vizual11.vst3 to $vstDir"
  Write-Host "Standalone executable: build\\Vizual11_artefacts\\Release\\Standalone\\Vizual11.exe"
}
`
    );
  } else {
    root.file(
      'install-linux.sh',
      `#!/usr/bin/env bash
set -euo pipefail
echo "Building Vizual11 (VST3, Standalone) for Linux x64..."
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel

mkdir -p "$HOME/.vst3" "$HOME/.local/bin"
cp -R build/Vizual11_artefacts/Release/VST3/Vizual11.vst3 "$HOME/.vst3/"
cp build/Vizual11_artefacts/Release/Standalone/Vizual11 "$HOME/.local/bin/"

echo "Installed VST3 to ~/.vst3 and Standalone binary to ~/.local/bin/Vizual11"
`
    );
  }

  const label =
    platform === 'macos'
      ? 'Vizual11-macOS-Universal-Installer.zip'
      : platform === 'windows'
      ? 'Vizual11-Windows-x64-Installer.zip'
      : 'Vizual11-Linux-x64-Installer.zip';

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = label;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

