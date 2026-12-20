#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <memory>
#include <vector>

Vizual11AudioProcessor::Vizual11AudioProcessor()
    : AudioProcessor (BusesProperties()
                        .withInput  ("Input",  juce::AudioChannelSet::stereo(), true)
                        .withOutput ("Output", juce::AudioChannelSet::stereo(), true)),
      apvts (*this, nullptr, "PARAMETERS", createParams())
{
}

juce::AudioProcessorValueTreeState::ParameterLayout Vizual11AudioProcessor::createParams()
{
    std::vector<std::unique_ptr<juce::RangedAudioParameter>> p;
    p.push_back (std::make_unique<juce::AudioParameterChoice> (
        juce::ParameterID { "mode", 1 }, "Visual Mode",
        juce::StringArray { "Halftone Matrix", "Liquid Shockwave", "Phosphor CRT", "Kinetic Echo", "Solar Halo", "Particle Dissolve" }, 0));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "intensity", 1 }, "Intensity", 0.f, 2.f, 1.15f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "distortion", 1 }, "Distortion", 0.f, 1.5f, 0.6f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "glow", 1 }, "Bloom Glow", 0.f, 1.5f, 0.7f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "chromatic", 1 }, "Chromatic Split", 0.f, 1.5f, 0.35f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "reactivity", 1 }, "Reactivity", 0.2f, 3.0f, 1.25f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "logoScale", 1 }, "Logo Scale", 0.25f, 1.35f, 0.85f));
    p.push_back (std::make_unique<juce::AudioParameterBool> (
        juce::ParameterID { "removeBg", 1 }, "Luminance Key BG", false));
    return { p.begin(), p.end() };
}

void Vizual11AudioProcessor::prepareToPlay (double sampleRate, int)
{
    currentSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
    fifo.reset();
    ringBuffer.fill (0.f);
}

bool Vizual11AudioProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    const auto out = layouts.getMainOutputChannelSet();
    return out == juce::AudioChannelSet::stereo() || out == juce::AudioChannelSet::mono();
}

void Vizual11AudioProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    juce::ScopedNoDenormals noDenormals;
    const int numSamples = buffer.getNumSamples();
    const int numChannels = buffer.getNumChannels();
    if (numSamples <= 0 || numChannels <= 0)
        return;

    int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
    fifo.prepareToWrite (numSamples, start1, size1, start2, size2);
    const float* L = buffer.getReadPointer (0);
    const float* R = numChannels > 1 ? buffer.getReadPointer (1) : L;

    for (int i = 0; i < size1; ++i)
        ringBuffer[static_cast<size_t> (start1 + i)] = 0.5f * (L[i] + R[i]);
    for (int i = 0; i < size2; ++i)
        ringBuffer[static_cast<size_t> (start2 + i)] = 0.5f * (L[size1 + i] + R[size1 + i]);
    fifo.finishedWrite (size1 + size2);
}

bool Vizual11AudioProcessor::pullNextFrame (SpectralFrame& out)
{
    if (fifo.getNumReady() < fftSize)
        return false;

    int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
    fifo.prepareToRead (fftSize, start1, size1, start2, size2);
    std::copy_n (ringBuffer.data() + start1, size1, fftData.data());
    if (size2 > 0)
        std::copy_n (ringBuffer.data() + start2, size2, fftData.data() + size1);
    fifo.finishedRead (std::min (fftSize / 2, size1 + size2));

    std::fill (fftData.begin() + fftSize, fftData.end(), 0.f);
    window.multiplyWithWindowingTable (fftData.data(), fftSize);
    forwardFFT.performFrequencyOnlyForwardTransform (fftData.data());

    const float gain = apvts.getRawParameterValue ("reactivity")->load();
    const float nyquist = static_cast<float> (currentSampleRate * 0.5);
    const float hzPerBin = nyquist / static_cast<float> (fftSize / 2);

    auto bandAvg = [&] (float lo, float hi)
    {
        const int b0 = juce::jlimit (0, fftSize / 2 - 1, static_cast<int> (lo / hzPerBin));
        const int b1 = juce::jlimit (b0, fftSize / 2 - 1, static_cast<int> (hi / hzPerBin));
        float sum = 0.f;
        for (int b = b0; b <= b1; ++b)
            sum += juce::Decibels::gainToDecibels (fftData[static_cast<size_t> (b)] / static_cast<float> (fftSize) + 1e-6f);
        const float avgDb = sum / static_cast<float> (b1 - b0 + 1);
        return juce::jlimit (0.f, 1.f, juce::jmap (avgDb, -84.f, -10.f, 0.f, 1.f) * gain);
    };

    const float rawSub  = bandAvg (20.f, 80.f);
    const float rawBass = bandAvg (80.f, 250.f);
    const float rawMid  = bandAvg (250.f, 2400.f);
    const float rawHigh = bandAvg (2400.f, 14000.f);

    smoothedSub  += (rawSub  - smoothedSub)  * (rawSub  > smoothedSub  ? 0.72f : 0.22f);
    smoothedBass += (rawBass - smoothedBass) * (rawBass > smoothedBass ? 0.72f : 0.22f);
    smoothedMid  += (rawMid  - smoothedMid)  * (rawMid  > smoothedMid  ? 0.65f : 0.24f);
    smoothedHigh += (rawHigh - smoothedHigh) * (rawHigh > smoothedHigh ? 0.78f : 0.28f);

    const float energy = rawSub * 0.5f + rawBass * 0.35f + rawMid * 0.15f;
    const float flux = juce::jmax (0.f, energy - prevEnergy * 0.96f);
    prevEnergy = prevEnergy * 0.8f + energy * 0.2f;

    out.sub = smoothedSub;
    out.bass = smoothedBass;
    out.mid = smoothedMid;
    out.high = smoothedHigh;
    out.transient = juce::jlimit (0.f, 1.f, flux * 3.8f);
    return true;
}

void Vizual11AudioProcessor::loadLogoFile (const juce::File& file)
{
    currentLogoPath = file.getFullPathName();
}

void Vizual11AudioProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    if (auto xml = apvts.copyState().createXml())
    {
        xml->setAttribute ("logoPath", currentLogoPath);
        copyXmlToBinary (*xml, destData);
    }
}

void Vizual11AudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    if (auto xml = getXmlFromBinary (data, sizeInBytes))
    {
        currentLogoPath = xml->getStringAttribute ("logoPath");
        apvts.replaceState (juce::ValueTree::fromXml (*xml));
    }
}

juce::AudioProcessorEditor* Vizual11AudioProcessor::createEditor()
{
    return new Vizual11AudioProcessorEditor (*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new Vizual11AudioProcessor();
}
