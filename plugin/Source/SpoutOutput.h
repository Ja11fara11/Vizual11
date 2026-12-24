#pragma once
#include <juce_core/juce_core.h>
#include <mutex>

/** Shares the picture with OBS, Resolume, TouchDesigner and other Spout receivers on this computer (Windows). */
class SpoutOutput
{
public:
   #if JUCE_WINDOWS
    static constexpr bool isSupported = true;
   #else
    static constexpr bool isSupported = false;
   #endif

    SpoutOutput();
    ~SpoutOutput();

    void setActive (bool);
    bool isActive() const { return active; }
    /** NV12, as made for the exporter. Any thread. False once sending is off. */
    bool push (int width, int height, const std::vector<char>& nv12);

private:
    struct Sender;
    std::mutex mutex;
    std::unique_ptr<Sender> sender;
    std::atomic<bool> active { false };
};
