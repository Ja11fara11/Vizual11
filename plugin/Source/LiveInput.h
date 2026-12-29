#pragma once
#include "StereoFifo.h"
#include <juce_audio_devices/juce_audio_devices.h>

/** A microphone, a mixer or a line input that the app listens to. It is opened only while somebody wants it, and what it hears
    is never played: from the speakers it would come back in. Message thread, except for reading `sound`. */
class LiveInput : private juce::AudioIODeviceCallback, private juce::ChangeListener
{
public:
    /** Tests bring devices of their own. */
    explicit LiveInput (std::unique_ptr<juce::AudioIODeviceType> own = nullptr) : ownType (std::move (own)) {}
    ~LiveInput() override { stop(); }

    /** On a Mac the person is asked, once, whether the app may hear the microphone. Elsewhere the answer is yes at once. */
    static void ask (std::function<void (bool allowed)> then);

    /** Opens the input of that name, or else the usual one. */
    void start (const juce::String& name, double sampleRate, bool allowed = true);
    void stop();
    bool isActive() const { return devices != nullptr && devices->getCurrentAudioDevice() != nullptr; }

    /** Every input there is, the usual one first. */
    juce::StringArray getNames();
    juce::String getName() const;
    juce::String getProblem() const { return problem; }
    std::function<void()> onChange;         // an input was plugged in or pulled out

    OtherClock sound;

private:
    void audioDeviceIOCallbackWithContext (const float* const*, int, float* const*, int, int, const juce::AudioIODeviceCallbackContext&) override;
    void audioDeviceAboutToStart (juce::AudioIODevice*) override;
    void audioDeviceStopped() override {}
    void changeListenerCallback (juce::ChangeBroadcaster*) override { if (onChange) onChange(); }

    std::unique_ptr<juce::AudioIODeviceType> ownType;
    std::unique_ptr<juce::AudioDeviceManager> devices;      // only once it is needed: a plugin never does
    juce::String problem;

    // From the input's sample rate to ours. Audio thread of the input.
    double rate = 48000, ratio = 1;
    juce::LagrangeInterpolator convert[2];
    juce::AudioBuffer<float> waiting, converted;
    int numWaiting = 0;
};
