#pragma once
#include "StereoFifo.h"
#include <juce_core/juce_core.h>

/** Listens to whatever the computer is playing (Windows only). start/stop on the message thread, `sound` is read on the audio thread. */
class ComputerAudio : private juce::Thread
{
public:
    ComputerAudio() : Thread ("Vizual11 computer audio") {}
    ~ComputerAudio() override { stop(); }

   #if JUCE_WINDOWS
    static constexpr bool isSupported = true;
   #else
    static constexpr bool isSupported = false;
   #endif

    void start (double sampleRate);
    void stop() { stopThread (3000); }
    juce::String getProblem() const { const juce::ScopedLock l (lock); return problem; }

    OtherClock sound;

private:
    void run() override;
    juce::String capture();
    double rate = 48000;
    mutable juce::CriticalSection lock;
    juce::String problem;
};
