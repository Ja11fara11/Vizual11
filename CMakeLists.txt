cmake_minimum_required(VERSION 3.25)
# The interface needs the WebKit of macOS 13.3 (Safari 16.4).
set(CMAKE_OSX_DEPLOYMENT_TARGET "13.3" CACHE STRING "")
set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "")
project(Vizual11 VERSION 2.4.1 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
# Static CRT: the plugin must load on machines without the VC++ redistributable.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
if(MSVC)
    add_compile_options($<$<COMPILE_LANGUAGE:C,CXX>:/MP>)
endif()
option(VIZUAL11_COPY_PLUGIN "Copy plugins to the system plugin folders after building" OFF)
option(VIZUAL11_TESTS "Build the engine tests" ON)

include(cmake/Dependencies.cmake)
include(cmake/WebUI.cmake)

if(APPLE)
    set(formats VST3 AU Standalone)
else()
    set(formats VST3 Standalone)
endif()

juce_add_plugin(Vizual11
    COMPANY_NAME "Vizual11"
    BUNDLE_ID "com.vizual11.visualizer"
    PLUGIN_MANUFACTURER_CODE Vz11
    PLUGIN_CODE Vzl1
    FORMATS ${formats}
    PRODUCT_NAME "Vizual11"
    ICON_BIG "${CMAKE_SOURCE_DIR}/assets/icon.png"
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT TRUE
    NEEDS_MIDI_OUTPUT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS TRUE
    VST3_CATEGORIES Fx Analyzer
    AU_MAIN_TYPE kAudioUnitType_Effect
    MICROPHONE_PERMISSION_ENABLED TRUE
    # macOS shows this when the microphone is switched on, and at the first start if the speakers are on a sound card that has inputs too.
    MICROPHONE_PERMISSION_TEXT "Vizual11 can move to live music from a microphone or mixer, if you switch that on. macOS also asks when your sound card has inputs. Songs play either way."
    CAMERA_PERMISSION_ENABLED TRUE
    CAMERA_PERMISSION_TEXT "Vizual11 can use your camera as a visual."
    # The UI is served from 127.0.0.1, which App Transport Security must be told about.
    PLIST_TO_MERGE "<plist><dict><key>LSMinimumSystemVersion</key><string>13.3</string><key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict></dict></plist>"
    NEEDS_WEBVIEW2 TRUE
    COPY_PLUGIN_AFTER_BUILD ${VIZUAL11_COPY_PLUGIN})

set(engine_sources
    plugin/Source/AudioAnalyzer.cpp
    plugin/Source/FFmpeg.cpp
    plugin/Source/Parts.cpp
    plugin/Source/SongMap.cpp
    plugin/Source/VideoExporter.cpp)

target_sources(Vizual11 PRIVATE
    ${engine_sources}
    plugin/Source/ComputerAudio.cpp
    plugin/Source/AppWindow.cpp
    plugin/Source/LiveInput.cpp
    plugin/Source/LocalServer.cpp
    plugin/Source/SpoutOutput.cpp
    plugin/Source/TrackPlayer.cpp
    plugin/Source/PluginProcessor.cpp
    plugin/Source/PluginEditor.cpp
    plugin/Source/VisualView.cpp
    plugin/Source/OutputWindow.cpp)

target_compile_definitions(Vizual11 PUBLIC
    JUCE_WEB_BROWSER=1
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0
    # Without this, 2,000 "MIDI CC" entries would bury the real parameters in the host's list.
    JUCE_VST3_EMULATE_MIDI_CC_WITH_PARAMETERS=0
    JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
    VIZUAL11_VERSION="${PROJECT_VERSION}")

if(WIN32)
    target_link_libraries(Vizual11 PRIVATE SpoutDX)
elseif(APPLE)
    target_sources(Vizual11 PRIVATE plugin/Source/Microphone.mm)
    target_link_libraries(Vizual11 PRIVATE "-framework AVFoundation")
endif()

target_link_libraries(Vizual11
    PRIVATE
        Vizual11Assets
        juce::juce_audio_utils
        juce::juce_cryptography
        juce::juce_audio_formats
        juce::juce_dsp
        juce::juce_gui_extra
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags
        juce::juce_recommended_warning_flags)

if(WIN32)
    # JUCE writes the version for the file properties once and never again. This renews it when the version changes.
    get_target_property(info_file Vizual11 JUCE_INFO_FILE)
    get_target_property(generated_dir Vizual11 JUCE_GENERATED_SOURCES_DIRECTORY)
    add_custom_command(OUTPUT "${generated_dir}/Vizual11_resources.rc" DEPENDS "${info_file}" APPEND)
endif()

if(VIZUAL11_TESTS)
    enable_testing()
    juce_add_console_app(Vizual11Tests PRODUCT_NAME "Vizual11Tests")
    target_sources(Vizual11Tests PRIVATE tests/EngineTests.cpp plugin/Source/LiveInput.cpp plugin/Source/LocalServer.cpp plugin/Source/TrackPlayer.cpp ${engine_sources})
    target_include_directories(Vizual11Tests PRIVATE plugin/Source)
    target_compile_definitions(Vizual11Tests PRIVATE JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_MODAL_LOOPS_PERMITTED=1)
    target_link_libraries(Vizual11Tests PRIVATE
        juce::juce_audio_devices juce::juce_audio_formats juce::juce_dsp juce::juce_events
        juce::juce_recommended_config_flags juce::juce_recommended_warning_flags)
    add_test(NAME engine COMMAND Vizual11Tests)
    add_test(NAME interface COMMAND "${NPM_EXECUTABLE}" test WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}/ui")

    if(WIN32)
        juce_add_console_app(Vizual11WindowsTest PRODUCT_NAME "Vizual11WindowsTest")
        target_sources(Vizual11WindowsTest PRIVATE tests/WindowsTest.cpp plugin/Source/SpoutOutput.cpp plugin/Source/ComputerAudio.cpp)
        target_include_directories(Vizual11WindowsTest PRIVATE plugin/Source)
        target_compile_definitions(Vizual11WindowsTest PRIVATE NOMINMAX JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0)
        target_link_libraries(Vizual11WindowsTest PRIVATE SpoutDX juce::juce_audio_devices juce::juce_recommended_config_flags)
        # Not a ctest: it needs a graphics card and a sound output, which build servers lack.
    endif()

    juce_add_console_app(Vizual11HostTest PRODUCT_NAME "Vizual11HostTest")
    target_sources(Vizual11HostTest PRIVATE tests/PluginHostTest.cpp)
    target_compile_definitions(Vizual11HostTest PRIVATE JUCE_PLUGINHOST_VST3=1 JUCE_PLUGINHOST_AU=1 JUCE_MODAL_LOOPS_PERMITTED=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0)
    target_link_libraries(Vizual11HostTest PRIVATE
        juce::juce_audio_processors juce::juce_recommended_config_flags juce::juce_recommended_warning_flags)
    if(APPLE)
        target_link_libraries(Vizual11HostTest PRIVATE "-framework CoreAudioKit")     # Audio Unit windows
    endif()
    get_target_property(vst3_bundle Vizual11_VST3 JUCE_PLUGIN_ARTEFACT_FILE)
    add_test(NAME plugin_host COMMAND Vizual11HostTest "${vst3_bundle}")
endif()
