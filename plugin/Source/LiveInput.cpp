#include "LiveInput.h"

using namespace juce;

#if ! JUCE_MAC      // there: Microphone.mm
void LiveInput::ask (std::function<void (bool)> then) { then (true); }
#endif

StringArray LiveInput::getNames()
{
    if (devices == nullptr)
    {
        devices = std::make_unique<AudioDeviceManager>();
        if (ownType != nullptr) devices->addAudioDeviceType (std::move (ownType));
        devices->addChangeListener (this);
    }
    devices->getAvailableDeviceTypes();         // makes them
    auto* type = devices->getCurrentDeviceTypeObject();
    if (type == nullptr) return {};
    type->scanForDevices();
    auto names = type->getDeviceNames (true);
    if (const int usual = type->getDefaultDeviceIndex (true); usual > 0) names.move (usual, 0);
    return names;
}

String LiveInput::getName() const
{
    return isActive() ? devices->getAudioDeviceSetup().inputDeviceName : String();
}

void LiveInput::start (const String& name, double sampleRate, bool allowed)
{
    stop();
    if (! allowed)
    {
        problem = "macOS does not let Vizual11 hear the microphone. Allow it in System Settings, under Privacy & Security and Microphone, then open Vizual11 again.";
        return;
    }
    rate = sampleRate;
    sound.prepare (sampleRate);
    const auto names = getNames();
    if (names.isEmpty()) { problem = "No microphone or line input was found."; return; }

    AudioDeviceManager::AudioDeviceSetup setup;
    setup.inputDeviceName = names.contains (name) ? name : names[0];
    setup.sampleRate = sampleRate;
    const auto error = devices->initialise (2, 0, nullptr, false, {}, &setup);
    if (error.isNotEmpty() || ! isActive())
    {
        devices->closeAudioDevice();
        problem = setup.inputDeviceName + " could not be opened. Is another app using it, or do the privacy settings keep apps from the microphone?";
        return;
    }
    devices->addAudioCallback (this);
}

void LiveInput::stop()
{
    problem.clear();
    if (devices == nullptr) return;
    devices->removeAudioCallback (this);
    devices->closeAudioDevice();
}

void LiveInput::audioDeviceAboutToStart (AudioIODevice* device)
{
    constexpr int room = 4096;
    ratio = device->getCurrentSampleRate() / rate;
    waiting.setSize (2, room);
    converted.setSize (2, (int) (room / ratio) + 8);
    numWaiting = 0;
    for (auto& c : convert) c.reset();
}

void LiveInput::audioDeviceIOCallbackWithContext (const float* const* in, int channels, float* const* out, int outputs, int n, const AudioIODeviceCallbackContext&)
{
    for (int c = 0; c < outputs; ++c) if (out[c] != nullptr) FloatVectorOperations::clear (out[c], n);
    if (channels < 1 || in[0] == nullptr) return;
    const float* heard[] { in[0], channels > 1 && in[1] != nullptr ? in[1] : in[0] };       // one microphone is heard on both sides
    if (approximatelyEqual (ratio, 1.0)) { sound.push (heard[0], heard[1], n); return; }

    for (int done = 0; done < n;)
    {
        const int taken = jmin (n - done, waiting.getNumSamples() - numWaiting);
        for (int c = 0; c < 2; ++c) waiting.copyFrom (c, numWaiting, heard[c] + done, taken);
        numWaiting += taken;
        done += taken;
        const int made = jmin (converted.getNumSamples(), (int) ((numWaiting - 1) / ratio));
        int used = 0;
        for (int c = 0; c < 2; ++c) used = convert[c].process (ratio, waiting.getReadPointer (c), converted.getWritePointer (c), made);
        sound.push (converted.getReadPointer (0), converted.getReadPointer (1), made);
        numWaiting -= used;
        for (int c = 0; c < 2; ++c) std::memmove (waiting.getWritePointer (c), waiting.getReadPointer (c, used), (size_t) numWaiting * sizeof (float));
    }
}
