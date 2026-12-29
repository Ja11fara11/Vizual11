#include "AppWindow.h"
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_audio_plugin_client/Standalone/juce_StandaloneFilterWindow.h>

using namespace juce;

void appwindow::showSoundSettings()
{
    if (auto* app = StandalonePluginHolder::getInstance()) app->showAudioSettingsDialog();
}

String appwindow::settle()
{
    auto* app = StandalonePluginHolder::getInstance();
    if (app == nullptr) return {};
    auto& devices = app->deviceManager;
    String used;
    if (auto setup = devices.getAudioDeviceSetup(); setup.inputDeviceName.isNotEmpty())
    {
        if (! (bool) app->getMuteInputValue().getValue()) used = setup.inputDeviceName;
        setup.inputDeviceName.clear();
        setup.useDefaultInputChannels = true;
        devices.setAudioDeviceSetup (setup, true);
    }
    // Without speakers nothing would keep the time. Then any device does.
    if (devices.getCurrentAudioDevice() == nullptr) devices.initialiseWithDefaultDevices (2, 2);
    return used;
}
