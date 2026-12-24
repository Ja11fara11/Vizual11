#pragma once
#include "StereoFifo.h"
#include <juce_dsp/juce_dsp.h>
#include <array>
#include <atomic>

/** One snapshot of everything the visuals react to. All values are 0..1 except kickCount. */
struct AnalysisFrame
{
    static constexpr int numBands = 4, numSpectrum = 64, numWave = 128;
    static constexpr int numScalars = 10;
    static constexpr int numFloats = numScalars + numSpectrum + numWave * 2;

    std::array<float, numBands> bands {};   // sub, low-mid, high-mid, highs
    float kick = 0;                         // attack/release envelope of the last hit
    int   kickCount = 0;                    // increments per hit, so a slow reader never misses one
    float rms = 0, peak = 0;
    float correlation = 1;                  // 0 = out of phase, 0.5 = unrelated, 1 = mono
    float width = 0;
    std::array<float, numSpectrum> spectrum {};
    std::array<float, numWave> wave {};     // left + right; 0.5 is the zero line
    std::array<float, numWave> side {};     // left - right, at the same moments

    /** Flat layout shared with ui/src/audio.js. */
    void writeTo (float* dest) const;
};

struct AnalyzerSettings
{
    float attackMs = 5, releaseMs = 220, kickSensitivity = 0.5f;
    float lowCutHz = 20, highCutHz = 20000;
    std::array<float, 4> bandGains { 1, 1, 1, 1 };
    float inputGain = 1;
};

/** Pure DSP with no threads or clocks: the same input always gives the same output,
    which is what makes offline renders deterministic. */
class AudioAnalyzer
{
public:
    static constexpr int fftOrder = 11, fftSize = 1 << fftOrder, hopSize = 512;

    AudioAnalyzer();
    void prepare (double sampleRate);
    void setSettings (const AnalyzerSettings&);
    void process (const float* left, const float* right, int numSamples);
    const AnalysisFrame& getFrame() const noexcept { return frame; }

private:
    struct Biquad
    {
        float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
        std::array<float, 2> z1 {}, z2 {};
        void set (const juce::dsp::IIR::Coefficients<float>::Ptr&);
        float tick (float x, size_t ch) noexcept
        {
            const float y = b0 * x + z1[ch];
            z1[ch] = b1 * x - a1 * y + z2[ch];
            z2[ch] = b2 * x - a2 * y;
            return y;
        }
    };

    void updateKick();
    void analyseHop();

    juce::dsp::FFT fft { fftOrder };
    std::array<float, fftSize> window {};
    std::array<float, fftSize * 2> fftData {};
    std::array<std::array<float, fftSize>, 2> history {};
    int writePos = 0, hopCounter = 0, tickCounter = 0;

    double sampleRate = 48000;
    AnalyzerSettings settings;
    bool useLowCut = false, useHighCut = false;
    std::array<Biquad, 2> lowCut, highCut, kickLowpass;

    float kickFast = 0, kickSlow = 0, sinceKick = 10;
    bool kickArmed = true, kickRising = false;
    float hopPeak = 0;
    std::array<float, 4> bandReference {};
    AnalysisFrame frame;
};

/** Background thread that drains the audio thread's FIFO into an AudioAnalyzer and
    publishes snapshots through a lock-free triple buffer. */
class AnalysisThread : private juce::Thread
{
public:
    AnalysisThread() : Thread ("Vizual11 analysis") {}
    ~AnalysisThread() override { stop(); }

    void start (double sampleRate);
    void stop() { stopThread (2000); }

    /** Audio thread. */
    void push (const float* l, const float* r, int n) noexcept { fifo.push (l, r, n); }

    std::function<AnalyzerSettings()> settingsSource;   // called on the analysis thread

    /** Message thread only (single reader). */
    const AnalysisFrame& latest();

private:
    void run() override;

    StereoFifo fifo;
    AudioAnalyzer analyzer;
    std::array<AnalysisFrame, 3> slots;
    std::atomic<int> middle { 1 };          // slot index, plus freshBit when unread
    int back = 0, front = 2;
    static constexpr int freshBit = 4;
};
