#include "SongMap.h"
#include <juce_dsp/juce_dsp.h>

using namespace juce;

namespace
{
    /** The strongest beginnings of a song should all count about the same, whatever its level. */
    void writeScaled (MemoryOutputStream& out, const std::vector<float>& v)
    {
        auto sorted = v;
        const auto at = (size_t) ((double) (sorted.size() - 1) * 0.985);
        std::nth_element (sorted.begin(), sorted.begin() + (std::ptrdiff_t) at, sorted.end());
        const float top = jmax (1.0e-6f, sorted[at]);
        for (auto x : v) out.writeByte ((char) (uint8) jlimit (0, 255, roundToInt (x / top * 200.0f)));
    }
}

MemoryBlock songmap::listen (AudioFormatReader& reader, const std::function<bool()>& shouldStop)
{
    constexpr int size = 1 << fftOrder, bins = size / 2 + 1, chunk = 64;
    const auto steps = (int) (reader.lengthInSamples / hop);
    if (steps < 100) return {};

    dsp::FFT fft (fftOrder);
    std::vector<float> window ((size_t) size), recent ((size_t) size, 0.0f), data ((size_t) size * 2), now ((size_t) bins, 0.0f), before ((size_t) bins, 0.0f), all, low;
    for (int i = 0; i < size; ++i) window[(size_t) i] = 0.5f - 0.5f * std::cos (MathConstants<float>::twoPi * (float) i / (float) size);
    all.reserve ((size_t) steps);
    low.reserve ((size_t) steps);

    const float binHz = (float) reader.sampleRate / (float) size;
    const int lowBins = jlimit (3, bins, roundToInt (160.0f / binHz));
    std::array<int, numBands + 1> edges {};
    for (int b = 0; b <= numBands; ++b) edges[(size_t) b] = jlimit (1, bins - 1, roundToInt (40.0f * std::pow (350.0f, (float) b / (float) numBands) / binHz));     // 40 Hz to 14 kHz

    MemoryOutputStream columns;
    std::array<float, numBands> power {};
    float loudness = 0;
    int inColumn = 0, numColumns = 0;
    AudioBuffer<float> block (2, hop * chunk);

    for (int step = 0; step < steps; ++step)
    {
        const int offset = (step % chunk) * hop;
        if (offset == 0)
        {
            if (shouldStop && shouldStop()) return {};
            block.clear();
            reader.read (&block, 0, (int) jmin ((int64) block.getNumSamples(), reader.lengthInSamples - (int64) step * hop), (int64) step * hop, true, true);
        }
        std::copy (recent.begin() + hop, recent.end(), recent.begin());
        const auto* l = block.getReadPointer (0, offset);
        const auto* r = block.getReadPointer (1, offset);
        for (int i = 0; i < hop; ++i) { const float x = 0.5f * (l[i] + r[i]); recent[(size_t) (size - hop + i)] = std::isfinite (x) ? x : 0.0f; }

        std::fill (data.begin(), data.end(), 0.0f);
        for (size_t i = 0; i < (size_t) size; ++i) data[i] = recent[i] * window[i];
        fft.performFrequencyOnlyForwardTransform (data.data(), true);

        // Something begins where a tone is louder than it, or its neighbours, were a moment ago.
        float any = 0, deep = 0;
        for (int k = 0; k < bins; ++k)
        {
            now[(size_t) k] = std::log1p (400.0f * data[(size_t) k] / (float) size);
            float was = before[(size_t) k];
            if (k > 0)        was = jmax (was, before[(size_t) k - 1]);
            if (k < bins - 1) was = jmax (was, before[(size_t) k + 1]);
            const float more = jmax (0.0f, now[(size_t) k] - was);
            any += more;
            if (k < lowBins) deep += more;
        }
        std::swap (now, before);
        all.push_back (any);
        low.push_back (deep);

        for (size_t b = 0; b < numBands; ++b)
        {
            float sum = 0;
            const int from = edges[b], to = jmax (from + 1, edges[b + 1]);
            for (int k = from; k < to; ++k) sum += square (4.0f * data[(size_t) k] / (float) size);
            power[b] += sum;
        }
        for (int i = size - hop; i < size; ++i) loudness += square (recent[(size_t) i]);

        if (++inColumn == stepsPerColumn)
        {
            const auto level = [] (float p, float floorDb) { return (char) (uint8) jlimit (0, 255, roundToInt ((10.0f * std::log10 (p + 1.0e-12f) - floorDb) / -floorDb * 255.0f)); };
            for (auto& p : power) { columns.writeByte (level (p / (float) stepsPerColumn, -80.0f)); p = 0; }
            columns.writeByte (level (loudness / (float) (stepsPerColumn * hop), -50.0f));
            loudness = 0;
            inColumn = 0;
            ++numColumns;
        }
    }

    MemoryOutputStream out;
    for (const float f : { (float) (reader.sampleRate / hop), (float) steps, (float) numColumns, (float) (numBands + 1) }) out.writeFloat (f);
    writeScaled (out, all);
    writeScaled (out, low);
    out.write (columns.getData(), columns.getDataSize());
    return out.getMemoryBlock();
}
