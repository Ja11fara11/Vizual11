cmake_minimum_required(VERSION 3.22)
project(Vizual11 VERSION 1.0.0)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(APPLE)
    set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "Build universal macOS binary")
    set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "Minimum macOS version")
endif()

include(FetchContent)
FetchContent_Declare(
    JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG 8.0.4
    GIT_SHALLOW TRUE
)
FetchContent_MakeAvailable(JUCE)

set(VIZUAL11_FORMATS VST3 Standalone)
if(APPLE)
    list(APPEND VIZUAL11_FORMATS AU)
endif()

juce_add_plugin(Vizual11
    COMPANY_NAME "Vizual11 Audio"
    BUNDLE_ID "com.vizual11.visualizer"
    PLUGIN_MANUFACTURER_CODE Vz11
    PLUGIN_CODE Vzvl
    FORMATS ${VIZUAL11_FORMATS}
    PRODUCT_NAME "Vizual11"
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT FALSE
    NEEDS_MIDI_OUTPUT FALSE
    IS_MIDI_EFFECT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS TRUE
    COPY_PLUGIN_AFTER_BUILD FALSE
)

target_sources(Vizual11 PRIVATE
    Source/PluginProcessor.h
    Source/PluginProcessor.cpp
    Source/PluginEditor.h
    Source/PluginEditor.cpp
    Source/Shaders.h
    Source/VideoExporter.h
    Source/VideoExporter.cpp
)

target_compile_definitions(Vizual11 PUBLIC
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0
    JUCE_DISPLAY_SPLASH_SCREEN=0
    VIZUAL11_FFT_ORDER=11
    VIZUAL11_TARGET_FPS=60
)

target_link_libraries(Vizual11 PRIVATE
    juce::juce_audio_utils
    juce::juce_dsp
    juce::juce_opengl
    juce::juce_gui_extra
    PUBLIC
    juce::juce_recommended_config_flags
    juce::juce_recommended_lto_flags
)
