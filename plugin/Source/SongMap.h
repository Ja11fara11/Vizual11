#pragma once
#include <juce_audio_formats/juce_audio_formats.h>
#include <functional>

/** Listens to a whole song once: how strongly something begins at every moment, and how it sounds.
    ui/src/songmap.js turns this into beats, bars and parts. */
namespace songmap
{
    constexpr int fftOrder = 11, hop = 512, numBands = 32, stepsPerColumn = 8;

    /** Four floats: steps per second, steps, columns, bytes per column. Then a byte per step for everything
        that begins, a byte per step for low sounds alone, and per column the bands followed by the loudness.
        Empty if it was told to stop or the song is too short. */
    juce::MemoryBlock listen (juce::AudioFormatReader&, const std::function<bool()>& shouldStop);
}
