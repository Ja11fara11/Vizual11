#pragma once
#include "StereoFifo.h"
#include <juce_core/juce_core.h>

/** Listens to whatever the computer is playing (Windows only). start/stop on the message thread, read on the audio thread. */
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
    void stop() { active = false; stopThread (3000); }
    bool isActive() const noexcept { return active.load (std::memory_order_relaxed); }
    juce::String getProblem() const { const juce::ScopedLock l (lock); return problem; }

    /** Fills the block, with silence where nothing is playing. */
    void read (float* l, float* r, int n) noexcept;

private:
    void run() override;
    juce::String capture();
    StereoFifo fifo;
    std::atomic<bool> active { false };
    bool filling = true;            // audio thread
    double rate = 48000;
    mutable juce::CriticalSection lock;
    juce::String problem;
};
