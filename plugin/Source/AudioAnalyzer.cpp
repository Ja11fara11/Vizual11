#include "AudioAnalyzer.h"

namespace
{
    constexpr std::array<float, 5> bandEdges { 20.0f, 120.0f, 700.0f, 4500.0f, 16000.0f };
    // Quietest level each band is normalised against, so near-silence stays near zero.
    constexpr std::array<float, 4> bandFloors { 0.05f, 0.04f, 0.02f, 0.008f };
    constexpr int kickTick = 32;

    float unit (float v) { return juce::jlimit (0.0f, 1.0f, v); }
    float coeff (float seconds, float ms) { return 1.0f - std::exp (-seconds * 1000.0f / juce::jmax (0.01f, ms)); }
    float follow (float current, float target, float dt, float attackMs, float releaseMs)
    {
        return current + (target - current) * coeff (dt, target > current ? attackMs : releaseMs);
    }
}

void AnalysisFrame::writeTo (float* d) const
{
    for (auto b : bands) *d++ = b;
    *d++ = kick; *d++ = (float) kickCount; *d++ = rms; *d++ = peak; *d++ = correlation; *d++ = width;
    d = std::copy (spectrum.begin(), spectrum.end(), d);
    d = std::copy (wave.begin(), wave.end(), d);
    std::copy (side.begin(), side.end(), d);
}

void AudioAnalyzer::Biquad::set (const juce::dsp::IIR::Coefficients<float>::Ptr& c)
{
    const auto* r = c->getRawCoefficients();   // a0 is already normalised out
    b0 = r[0]; b1 = r[1]; b2 = r[2]; a1 = r[3]; a2 = r[4];
}

AudioAnalyzer::AudioAnalyzer()
{
    for (size_t i = 0; i < window.size(); ++i)
        window[i] = 0.5f - 0.5f * std::cos (juce::MathConstants<float>::twoPi * (float) i / (float) fftSize);
    prepare (48000);
}

void AudioAnalyzer::prepare (double sr)
{
    sampleRate = sr;
    for (auto& h : history) h.fill (0);
    writePos = hopCounter = tickCounter = 0;
    kickFast = kickSlow = hopPeak = 0;
    sinceKick = 10;
    kickArmed = true;
    kickRising = false;
    bandReference = bandFloors;
    frame = {};
    frame.wave.fill (0.5f);
    frame.side.fill (0.5f);
    lowCut = highCut = kickLowpass = {};

    for (auto& f : kickLowpass)
        f.set (juce::dsp::IIR::Coefficients<float>::makeLowPass (sampleRate, 110.0f));

    const auto s = settings;
    settings.lowCutHz = settings.highCutHz = -1;   // force the EQ to be recomputed
    setSettings (s);
}

void AudioAnalyzer::setSettings (const AnalyzerSettings& s)
{
    using C = juce::dsp::IIR::Coefficients<float>;
    const auto nyquist = (float) sampleRate * 0.49f;

    if (! juce::exactlyEqual (s.lowCutHz, settings.lowCutHz))
        for (auto& f : lowCut) f.set (C::makeHighPass (sampleRate, juce::jlimit (10.0f, nyquist, s.lowCutHz)));
    if (! juce::exactlyEqual (s.highCutHz, settings.highCutHz))
        for (auto& f : highCut) f.set (C::makeLowPass (sampleRate, juce::jlimit (10.0f, nyquist, s.highCutHz)));

    useLowCut = s.lowCutHz > 21.0f;
    useHighCut = s.highCutHz < 19900.0f;
    settings = s;
}

void AudioAnalyzer::process (const float* left, const float* right, int num)
{
    const float dt = 1.0f / (float) sampleRate;
    const float fastUp = coeff (dt, 2), fastDown = coeff (dt, 50), slowUp = coeff (dt, 200), slowDown = coeff (dt, 140);

    for (int i = 0; i < num; ++i)
    {
        float x[2] { left[i] * settings.inputGain, right[i] * settings.inputGain };
        for (size_t ch = 0; ch < 2; ++ch)
        {
            if (! std::isfinite (x[ch])) x[ch] = 0;   // one bad host sample must not poison the filters
            if (useLowCut)  for (auto& f : lowCut)  x[ch] = f.tick (x[ch], ch);
            if (useHighCut) for (auto& f : highCut) x[ch] = f.tick (x[ch], ch);
            history[ch][(size_t) writePos] = x[ch];
            hopPeak = juce::jmax (hopPeak, std::abs (x[ch]));
        }
        writePos = (writePos + 1) & (fftSize - 1);

        float low = 0.5f * (x[0] + x[1]);
        for (auto& f : kickLowpass) low = f.tick (low, 0);
        low = std::abs (low);
        kickFast += (low - kickFast) * (low > kickFast ? fastUp : fastDown);
        kickSlow += (kickFast - kickSlow) * (kickFast > kickSlow ? slowUp : slowDown);

        if (++tickCounter == kickTick) { tickCounter = 0; updateKick(); }
        if (++hopCounter == hopSize)   { hopCounter = 0;  analyseHop(); }
    }
}

void AudioAnalyzer::updateKick()
{
    const float dt = (float) kickTick / (float) sampleRate;
    const float threshold = 2.3f - 1.2f * settings.kickSensitivity;
    const float ratio = kickFast / juce::jmax (1.0e-4f, kickSlow);
    sinceKick += dt;

    if (! kickArmed && ratio < threshold * 0.8f)
        kickArmed = true;

    if (kickArmed && ratio > threshold && kickFast > 0.02f && sinceKick > 0.12f)
    {
        kickArmed = false;
        kickRising = true;
        sinceKick = 0;
        ++frame.kickCount;
    }

    if (kickRising)
    {
        frame.kick += dt * 1000.0f / juce::jmax (0.5f, settings.attackMs);
        if (frame.kick >= 1.0f) { frame.kick = 1.0f; kickRising = false; }
    }
    else
    {
        // The release slider is the time to fall to about 5 %.
        frame.kick -= frame.kick * coeff (dt, settings.releaseMs / 3.0f);
    }
}

void AudioAnalyzer::analyseHop()
{
    const float dt = (float) hopSize / (float) sampleRate;
    const float attack = settings.attackMs, release = settings.releaseMs / 3.0f;

    double ll = 0, rr = 0, lr = 0;
    fftData.fill (0);
    for (int i = 0; i < fftSize; ++i)
    {
        const auto p = (size_t) ((writePos + i) & (fftSize - 1));
        const float l = history[0][p], r = history[1][p];
        ll += l * l; rr += r * r; lr += l * r;
        fftData[(size_t) i] = 0.5f * (l + r) * window[(size_t) i];
    }

    // Levels
    const auto toUnit = [] (double amplitude) { return unit ((float) (juce::Decibels::gainToDecibels (amplitude, -100.0) + 48.0) / 48.0f); };
    frame.rms  = follow (frame.rms, toUnit (std::sqrt ((ll + rr) / (2.0 * fftSize))), dt, attack, release);
    frame.peak = juce::jmax (unit (hopPeak), frame.peak - frame.peak * coeff (dt, 150));
    hopPeak = 0;

    // Stereo image
    const bool silent = ll + rr < 1.0e-6;
    const double corr = silent ? 1.0 : lr / std::sqrt (juce::jmax (1.0e-12, ll * rr));
    const double mid = std::sqrt (juce::jmax (0.0, ll + rr + 2 * lr)), side = std::sqrt (juce::jmax (0.0, ll + rr - 2 * lr));
    frame.correlation = follow (frame.correlation, unit ((float) (corr * 0.5 + 0.5)), dt, 80, 80);
    frame.width = follow (frame.width, silent ? 0.0f : unit ((float) (side / juce::jmax (1.0e-9, mid + side))), dt, 80, 80);

    // Spectrum, scaled so that a full-scale sine reads 1.0
    fft.performFrequencyOnlyForwardTransform (fftData.data(), true);
    juce::FloatVectorOperations::multiply (fftData.data(), 4.0f / (float) fftSize, fftSize / 2 + 1);
    const float binHz = (float) sampleRate / (float) fftSize;

    for (size_t b = 0; b < 4; ++b)
    {
        const int first = juce::jmax (1, juce::roundToInt (bandEdges[b] / binHz));
        const int last  = juce::jlimit (first + 1, fftSize / 2, juce::roundToInt (bandEdges[b + 1] / binHz));
        float power = 0;
        for (int i = first; i < last; ++i) power += fftData[(size_t) i] * fftData[(size_t) i];
        const float amplitude = std::sqrt (power);

        // Normalise against a slowly decaying maximum, so quiet mixes still move the visuals.
        auto& ref = bandReference[b];
        ref = juce::jmax (amplitude, bandFloors[b], ref - ref * coeff (dt, 8000));
        frame.bands[b] = follow (frame.bands[b], unit (std::pow (amplitude / ref, 0.9f) * settings.bandGains[b]), dt, attack, release);
    }

    constexpr float lowHz = 30.0f, highHz = 16000.0f;
    for (int i = 0; i < AnalysisFrame::numSpectrum; ++i)
    {
        const auto edge = [&] (int k) { return lowHz * std::pow (highHz / lowHz, (float) k / (float) AnalysisFrame::numSpectrum) / binHz; };
        const float a = juce::jmin (edge (i), fftSize * 0.5f - 2), z = juce::jmin (edge (i + 1), fftSize * 0.5f - 1);
        const int ia = (int) a;
        float m = fftData[(size_t) ia] + (a - (float) ia) * (fftData[(size_t) ia + 1] - fftData[(size_t) ia]);
        for (int k = ia + 1; k <= (int) z; ++k) m = juce::jmax (m, fftData[(size_t) k]);

        const float hz = juce::jmax (lowHz, a * binHz);
        const float db = juce::Decibels::gainToDecibels (m, -120.0f) + 3.0f * std::log2 (hz / 1000.0f);   // pink tilt
        auto& s = frame.spectrum[(size_t) i];
        s = follow (s, unit ((db + 66.0f) / 60.0f), dt, 4, 90);
    }

    constexpr int step = 8;
    static_assert (step * AnalysisFrame::numWave <= fftSize);
    for (int i = 0; i < AnalysisFrame::numWave; ++i)
    {
        const auto p = (size_t) ((writePos + fftSize - step * (AnalysisFrame::numWave - i)) & (fftSize - 1));
        frame.wave[(size_t) i] = unit (0.5f + 0.25f * (history[0][p] + history[1][p]));
        frame.side[(size_t) i] = unit (0.5f + 0.25f * (history[0][p] - history[1][p]));
    }
}

//==============================================================================
void AnalysisThread::start (double sampleRate)
{
    stop();
    fifo.resize ((int) sampleRate);     // one second of headroom
    analyzer.prepare (sampleRate);
    startThread (Priority::high);
}

void AnalysisThread::run()
{
    std::array<float, 1024> l, r;
    while (! threadShouldExit())
    {
        if (settingsSource) analyzer.setSettings (settingsSource());

        bool any = false;
        while (const int n = fifo.pop (l.data(), r.data(), (int) l.size()))
        {
            analyzer.process (l.data(), r.data(), n);
            any = true;
        }

        if (any)
        {
            slots[(size_t) back] = analyzer.getFrame();
            back = middle.exchange (back | freshBit, std::memory_order_acq_rel) & 3;
        }

        // The audio thread never signals us (that could block it), so poll faster than any display.
        wait (3);
    }
}

const AnalysisFrame& AnalysisThread::latest()
{
    if (middle.load (std::memory_order_relaxed) & freshBit)
        front = middle.exchange (front, std::memory_order_acq_rel) & 3;
    return slots[(size_t) front];
}
