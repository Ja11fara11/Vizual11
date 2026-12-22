#pragma once
#include "AudioAnalyzer.h"
#include "LocalServer.h"
#include "TrackPlayer.h"
#include "VideoExporter.h"
#include <juce_audio_processors/juce_audio_processors.h>

class OutputWindow;

class VizualProcessor : public juce::AudioProcessor
{
public:
    VizualProcessor();
    ~VizualProcessor() override;

    void prepareToPlay (double, int) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout&) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }
    const juce::String getName() const override { return "Vizual11"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}
    void getStateInformation (juce::MemoryBlock&) override;
    void setStateInformation (const void*, int) override;

    bool isStandalone() const { return wrapperType == wrapperType_Standalone; }

    /** Everything that is not a host parameter (logo, palette, modulation), owned by the UI as JSON. */
    juce::String getDocument() const;
    void setDocument (const juce::String&);
    int getDocumentRevision() const { return documentRevision; }

    AnalyzerSettings analyzerSettings() const;
    ExportSettings exportSettings (const juce::var& request);
    /** Finds the best encoder in the background, so that the first recording starts at once. */
    void warmUpEncoder();
    void toggleOutputWindow();
    void closeOutputWindow();
    bool isOutputOpen() const { return output != nullptr; }

    juce::AudioProcessorValueTreeState apvts;
    AnalysisThread analysis;
    VideoExporter exporter;
    TrackPlayer track;
    LocalServer server;
    juce::PropertiesFile preferences;       // per user, shared by all instances
    std::atomic<int> trackRevision { 0 };
    int editorWidth = 1100, editorHeight = 680;

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();
    LocalServer::Response handle (const LocalServer::Request&);

    mutable juce::CriticalSection documentLock;
    juce::String document;
    std::atomic<int> documentRevision { 0 };
    juce::File uploadDir;
    std::unique_ptr<OutputWindow> output;
    std::array<std::atomic<float>*, 9> analysisParams {};
    std::atomic<bool> closing { false }, warmedUp { false };
    juce::ThreadPool warmUpPool { 1 };

    JUCE_DECLARE_WEAK_REFERENCEABLE (VizualProcessor)
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (VizualProcessor)
};
