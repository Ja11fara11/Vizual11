#pragma once
#include <juce_audio_basics/juce_audio_basics.h>

/** Single-producer / single-consumer stereo ring buffer. push() is wait-free and
    allocation-free, so it is safe on the audio thread. */
class StereoFifo
{
public:
    /** Not thread-safe: call only while neither side is running. */
    void resize (int capacity)
    {
        buffer.setSize (2, capacity);
        fifo.setTotalSize (capacity);
        fifo.reset();
    }

    void reset() { fifo.reset(); }
    int available() const noexcept { return fifo.getNumReady(); }

    /** Returns the number of samples stored; the rest is dropped when full. */
    int push (const float* left, const float* right, int num) noexcept
    {
        const auto scope = fifo.write (num);
        copyIn (left, right, 0, scope.startIndex1, scope.blockSize1);
        copyIn (left, right, scope.blockSize1, scope.startIndex2, scope.blockSize2);
        return scope.blockSize1 + scope.blockSize2;
    }

    int pop (float* left, float* right, int maxNum) noexcept
    {
        const auto scope = fifo.read (juce::jmin (maxNum, fifo.getNumReady()));
        copyOut (left, right, 0, scope.startIndex1, scope.blockSize1);
        copyOut (left, right, scope.blockSize1, scope.startIndex2, scope.blockSize2);
        return scope.blockSize1 + scope.blockSize2;
    }

private:
    void copyIn (const float* l, const float* r, int offset, int start, int n) noexcept
    {
        if (n <= 0) return;
        juce::FloatVectorOperations::copy (buffer.getWritePointer (0, start), l + offset, n);
        juce::FloatVectorOperations::copy (buffer.getWritePointer (1, start), r + offset, n);
    }

    void copyOut (float* l, float* r, int offset, int start, int n) const noexcept
    {
        if (n <= 0) return;
        juce::FloatVectorOperations::copy (l + offset, buffer.getReadPointer (0, start), n);
        juce::FloatVectorOperations::copy (r + offset, buffer.getReadPointer (1, start), n);
    }

    juce::AudioBuffer<float> buffer { 2, 1 };
    juce::AbstractFifo fifo { 1 };
};
