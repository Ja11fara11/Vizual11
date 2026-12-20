#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_dsp/juce_dsp.h>
#include <array>
#include <atomic>

class Vizual11AudioProcessor : public juce::AudioProcessor
{
public:
    static constexpr int fftOrder = 11;
    static constexpr int fftSize  = 1 << fftOrder;

    Vizual11AudioProcessor();
    ~Vizual11AudioProcessor() override = default;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "Vizual11"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return "Default"; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock& destData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;

    struct SpectralFrame
    {
        float sub = 0.f;
        float bass = 0.f;
        float mid = 0.f;
        float high = 0.f;
        float transient = 0.f;
        std::array<float, 64> bands {};
    };

    bool pullNextFrame (SpectralFrame& outFrame);
    void loadLogoFile (const juce::File& file);
    juce::String getCurrentLogoPath() const { return currentLogoPath; }

    juce::AudioProcessorValueTreeState apvts;
    static juce::AudioProcessorValueTreeState::ParameterLayout createParams();

private:
    juce::dsp::FFT forwardFFT { fftOrder };
    juce::dsp::WindowingFunction<float> window { fftSize, juce::dsp::WindowingFunction<float>::hann };

    static constexpr int fifoCapacity = fftSize * 4;
    juce::AbstractFifo fifo { fifoCapacity };
    std::array<float, fifoCapacity> ringBuffer {};
    std::array<float, fftSize * 2> fftData {};

    float prevEnergy = 0.f;
    float smoothedSub = 0.f, smoothedBass = 0.f, smoothedMid = 0.f, smoothedHigh = 0.f;
    double currentSampleRate = 44100.0;
    juce::String currentLogoPath;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (Vizual11AudioProcessor)
};
