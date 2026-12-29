#pragma once
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_formats/juce_audio_formats.h>

/** Standalone only: plays a loaded song through the visualizer, and hands the exporter a
    version of it that JUCE can decode. */
class TrackPlayer
{
public:
    TrackPlayer();
    ~TrackPlayer();

    void prepare (int blockSize, double sampleRate);
    void addTo (juce::AudioBuffer<float>&);     // audio thread

    /** Decoding happens in the background; onChange follows on the message thread. `title` is shown instead of the file's name. */
    void load (const juce::File&, const juce::File& ffmpegOverride, const juce::String& title = {});
    void togglePlay();
    void stop() { transport.stop(); }
    void seek (double seconds) { transport.setPosition (juce::jlimit (0.0, transport.getLengthInSeconds(), seconds)); }
    double getPosition() const { return transport.getCurrentPosition(); }
    bool isPlaying() const { return transport.isPlaying(); }

    juce::var toVar() const;
    bool isLoaded() const { return source != nullptr; }
    juce::File getOriginal() const { return original; }
    juce::String getTitle() const { return name; }
    juce::File getDecoded() const { const juce::ScopedLock hold (fileLock); return decoded; }      // any thread
    std::function<void()> onChange;

private:
    void finishLoading (const juce::File& originalFile, const juce::String& title, const juce::File& decodedFile, const juce::String& problem, const juce::Array<juce::var>& shape);

    juce::AudioFormatManager formats;
    juce::TimeSliceThread readAhead { "Vizual11 track" };
    std::unique_ptr<juce::AudioFormatReaderSource> source;
    juce::AudioTransportSource transport;
    juce::AudioBuffer<float> scratch;
    juce::File original, decoded, tempDir;
    juce::CriticalSection fileLock;
    juce::String error, name;
    juce::Array<juce::var> peaks;           // loudness outline, 0..100, for drawing the song
    bool loading = false;
    std::function<void()> next;             // another song was asked for meanwhile. The last one counts.
    juce::ThreadPool pool { 1 };
    JUCE_DECLARE_WEAK_REFERENCEABLE (TrackPlayer)
};
