#pragma once
#include <juce_audio_formats/juce_audio_formats.h>
#include <array>
#include <atomic>

/** Hears one instrument on its own: how loud it is now, and every time it is struck. Pure DSP, like AudioAnalyzer. */
class PartEar
{
public:
    /** The order of PARTS in ui/src/audio.js. */
    enum Part { kick, snare, hats, percussion, bass, vocals, lead, pads, numParts };

    void prepare (double sampleRate, int part);
    void process (const float* left, const float* right, int numSamples) noexcept;
    float getLevel() const noexcept { return juce::jlimit (0.0f, 1.0f, smooth); }
    int getHits() const noexcept { return hits; }

private:
    double rate = 48000;
    float lowKeep = 0, highKeep = 0;        // one-pole filters, twice each: only the range of the instrument counts
    std::array<float, 4> held {};
    float fast = 0, slow = 0, smooth = 0, loudest = 0, since = 1;
    bool armed = true;
    int hits = 0;
};

/** Lets one Vizual11 tell all others on this computer what its track is doing, from plugin to plugin and from a DAW to the app.
    The numbers travel through a small file in shared memory, so nothing waits for anything. */
class Parts
{
public:
    struct Reading
    {
        std::array<float, PartEar::numParts> level {};
        std::array<int, PartEar::numParts> hits {};
        int heard = 0;                      // one bit for each part that somebody sends
    };

    /** `folder` must be the same for everyone who should hear each other. */
    explicit Parts (const juce::File& folder);
    ~Parts() { setSending (-1); }

    void prepare (double sampleRate);
    /** What this track is, or -1 to only listen. Message thread. */
    void setSending (int part);
    int getSending() const noexcept { return sending; }
    /** Audio thread. */
    void push (const float* left, const float* right, int numSamples) noexcept;
    /** Any thread. */
    Reading read() const noexcept;

    /** What a recording of one instrument does, 86 times a second or so: { rate, steps } as floats, then a level and a strike per step as bytes. */
    static juce::MemoryBlock listen (juce::AudioFormatReader&, int part, const std::function<bool()>& cancelled);

private:
    /** One per part. Whoever wrote last owns it, and it goes quiet when nobody writes any more. */
    struct Slot
    {
        std::atomic<juce::uint32> stamp;    // milliseconds since the computer started
        std::atomic<float> level;
        std::atomic<juce::uint32> hits;
        juce::uint32 spare[13];
    };
    static_assert (sizeof (Slot) == 64 && std::atomic<float>::is_always_lock_free);

    std::unique_ptr<juce::MemoryMappedFile> shared;
    Slot* slots = nullptr;
    std::atomic<int> sending { -1 };
    std::atomic<bool> changed { false };
    double sampleRate = 48000;
    PartEar ear;
};
