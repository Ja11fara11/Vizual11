#pragma once
#include "AudioAnalyzer.h"
#include "ComputerAudio.h"
#include "LiveInput.h"
#include "LocalServer.h"
#include "Parts.h"
#include "SpoutOutput.h"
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
    bool acceptsMidi() const override { return true; }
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
    /** The app opens it again if it was open last time. */
    void restoreOutputWindow();
    bool isOutputOpen() const { return output != nullptr; }

    /** What the app reacts to besides the songs opened in it: "computer", "input" (a microphone or a mixer, by its name) or nothing.
        Remembered for the next start. */
    void listenTo (const juce::String& what, const juce::String& name = {});
    void restoreListening();
    /** The same, for the interface: to, name, names, problem. */
    juce::var getListening();

    /** Where the DAW is in the song, for bar-synced changes, waves and timed words. */
    struct Transport { std::atomic<double> bpm { 120 }, beat { 0 }, seconds { 0 }; std::atomic<bool> playing { false }, known { false }; } transport;

    /** Notes, controllers and program changes, for MIDI learn. Message thread. */
    template <typename Fn> void readMidi (Fn&& fn)
    {
        const auto scope = midiFifo.read (midiFifo.getNumReady());
        scope.forEach ([&] (int i) { fn (midiEvents[(size_t) i]); });
    }

    juce::AudioProcessorValueTreeState apvts;
    AnalysisThread analysis;
    VideoExporter exporter;
    TrackPlayer track;
    SpoutOutput spout;
    Parts parts;                            // what other tracks say about themselves, and what this one tells them
    LocalServer server;
    juce::PropertiesFile preferences;       // per user, shared by all instances
    std::atomic<int> trackRevision { 0 }, listeningRevision { 0 };
    juce::String recovered;                 // a take saved after a crash. Message thread.
    int editorWidth = 1100, editorHeight = 680;

private:
    static BusesProperties buses();
    void switchTo (const juce::String& what, const juce::String& name, bool allowed);
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();
    LocalServer::Response handle (const LocalServer::Request&);
    juce::File uploaded (const juce::String& id) const;
    bool saveBody (const LocalServer::Request&, const juce::File&) const;
    juce::MemoryBlock listenToSong();
    juce::MemoryBlock listenToPart (const juce::File& recording, int part);

    mutable juce::CriticalSection documentLock;
    juce::String document;
    std::atomic<int> documentRevision { 0 };
    juce::File uploadDir;
    juce::CriticalSection heardLock;
    juce::String heardFile;                 // the song that `heardSong` describes
    juce::MemoryBlock heardSong;
    std::unique_ptr<OutputWindow> output;
    juce::AbstractFifo midiFifo { 512 };
    std::array<std::array<juce::uint8, 3>, 512> midiEvents {};
    ComputerAudio computer;
    LiveInput input;
    juce::String listensTo;                 // message thread, like the two above
    int listeningWish = 0;
    double listeningRate = 0;
    std::atomic<OtherClock*> elsewhere { nullptr };     // where the sound comes from while no song plays
    juce::AudioBuffer<float> heard;                     // that sound: seen, but not passed on
    std::array<std::atomic<float>*, 10> analysisParams {};
    std::atomic<bool> closing { false }, warmedUp { false };
    bool outputRestored = false, listeningRestored = false;
    struct Conversion { std::atomic<float> progress { 0.0f }; std::atomic<bool> failed { false }, dropped { false }; };
    std::map<juce::String, std::shared_ptr<Conversion>> conversions;
    juce::CriticalSection conversionLock;
    juce::ThreadPool warmUpPool { 1 };

    JUCE_DECLARE_WEAK_REFERENCEABLE (VizualProcessor)
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (VizualProcessor)
};
