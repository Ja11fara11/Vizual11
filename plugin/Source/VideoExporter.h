#pragma once
#include "AudioAnalyzer.h"
#include "FFmpeg.h"
#include <condition_variable>
#include <deque>
#include <mutex>

struct ExportSettings
{
    int width = 1920, height = 1080, fps = 60;
    juce::String encoder = "auto";
    juce::File outputDir, ffmpegOverride;
    double start = 0, length = 0;       // offline: part of the song, in seconds; 0 means to the end
};

/** Turns NV12 frames from the WebView, plus audio, into an MP4.

    Live:    the audio clock is the master. Each video frame carries the index it was drawn for;
             gaps are filled by repeating a frame, so picture and sound cannot drift apart.
    Offline: the track is analysed up front, one feature vector per video frame. The WebView then
             renders at whatever speed it manages, so no frame is ever dropped. */
class VideoExporter : private juce::Thread
{
public:
    enum class State { idle, preparing, recording, rendering, finalising };

    struct Status
    {
        State state = State::idle;
        int session = 0, revision = 0;
        int width = 0, height = 0, fps = 0, totalFrames = 0;
        double progress = 0;
        juce::String encoder, error;
        juce::File output;          // set when the last export succeeded
    };

    VideoExporter();
    ~VideoExporter() override;

    void prepare (double newSampleRate);

    /** Audio thread, lock-free. */
    void pushAudio (const float* l, const float* r, int n, bool hostPlaying = true) noexcept
    {
        // In step with the DAW: the take starts on the first sample that plays and ends where it stops.
        if (followHost.load (std::memory_order_relaxed) && ! hostPlaying)
        {
            if (audioSamples.load (std::memory_order_relaxed) > 0) hostStopped.store (true, std::memory_order_release);
            return;
        }
        if (audioActive.load (std::memory_order_acquire))
            audioSamples.fetch_add (fifo.push (l, r, n), std::memory_order_release);
    }

    // Message thread
    bool startLive (const ExportSettings&, bool withHost = false);
    bool isWaitingForHost() const { return followHost && audioSamples == 0; }
    void stopLive();
    /** decoded is a file JUCE can read; original is what gets muxed. Pass no exit condition: use cancel(). */
    bool startOffline (const ExportSettings&, const juce::File& decoded, const juce::File& original, const AnalyzerSettings&);
    void cancel();
    /** Index of the live video frame that is now due, or -1. */
    int pollLiveFrame();
    bool waitUntilIdle (int timeoutMs) { return waitForThreadToExit (timeoutMs); }

    /** Marks a take as still being made. On macOS an InterProcessLock does not keep out other plugin instances
        in the same DAW, because POSIX locks belong to the whole process, so those are tracked separately. */
    struct TakeLock
    {
        explicit TakeLock (const juce::File& work);
        ~TakeLock();
        const juce::String name;
        juce::InterProcessLock elsewhere;
        bool held = false;
        JUCE_DECLARE_NON_COPYABLE (TakeLock)
    };

    /** Finishes live takes that a crash or power cut left behind. Slow; call it on a background thread. */
    static juce::Array<juce::File> recoverTakes (const juce::File& ffmpegExe, const std::function<bool()>& cancelled);
    static juce::File workFolder() { return juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("Vizual11"); }

    // Any thread
    Status getStatus() const;
    bool isBusy() const { return getStatus().state != State::idle; }
    /** Offline blocks until there is room; live drops instead. False means the export is over. */
    bool pushFrame (int session, int index, std::vector<char> nv12);
    std::shared_ptr<const std::vector<float>> getFeatures() const;

private:
    struct Frame { int index; std::vector<char> data; };

    void run() override;
    bool begin (const ExportSettings&, bool offline);
    juce::String runLive (const juce::File& exe, const juce::File& work, const juce::File& target);
    juce::String runOffline (const juce::File& exe, const juce::File& work, const juce::File& target);
    juce::StringArray videoInputArgs() const;
    bool popFrame (Frame&, int timeoutMs);
    template <typename Fn> void updateStatus (Fn&&);

    ExportSettings settings;
    AnalyzerSettings analyzerSettings;
    juce::File decodedTrack, originalTrack;
    bool offlineMode = false;

    StereoFifo fifo;
    double sampleRate = 48000;
    std::atomic<bool> audioActive { false }, stopRequested { false }, followHost { false }, hostStopped { false };
    std::atomic<juce::int64> audioSamples { 0 };

    // pollLiveFrame() state
    juce::int64 lastSamples = 0;
    double clockOffset = 0;
    int lastPolled = -1;

    mutable std::mutex mutex;
    std::condition_variable changed;
    std::deque<Frame> queue;
    Status status;
    std::shared_ptr<const std::vector<float>> features;
};
