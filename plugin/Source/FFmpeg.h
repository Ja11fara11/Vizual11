#pragma once
#include <juce_core/juce_core.h>
#include <atomic>

/** Child process with a writable stdin (which juce::ChildProcess lacks). Output goes to a log file. */
class PipeProcess
{
public:
    PipeProcess() = default;
    ~PipeProcess() { kill(); }

    bool start (const juce::StringArray& args, const juce::File& log);
    bool write (const void* data, size_t numBytes);
    void closeStdin();
    /** Returns the exit code, or -1 on timeout or if cancelled returns true (process is killed). */
    int wait (int timeoutMs, const std::function<bool()>& cancelled = {});
    void kill();

private:
   #if JUCE_WINDOWS
    void* process = nullptr;
    void* stdinPipe = nullptr;
   #else
    int process = -1, stdinPipe = -1;
   #endif
    JUCE_DECLARE_NON_COPYABLE (PipeProcess)
};

namespace ffmpeg
{
    /** Looks at the override, next to the plugin, common install locations, then PATH. */
    juce::File locate (const juce::File& override = {});

    /** Runs FFmpeg to completion. On failure, error holds the tail of its log. */
    bool run (const juce::File& exe, const juce::StringArray& args, juce::String& error,
              const std::function<bool()>& cancelled = {});

    /** "auto" times the available encoders on a test clip, which takes a few seconds the first time.
        The result is cached for the life of the process. */
    juce::String chooseEncoder (const juce::File& exe, const juce::String& requested, const std::function<bool()>& cancelled = {});
    juce::StringArray encoderArgs (const juce::String& encoder, bool realtime);

    juce::String logTail (const juce::File& log);

    /** Turns a clip that web views cannot play into an MP4 that all of them can. `progress` runs from 0 to 1. */
    bool makePlayable (const juce::File& exe, const juce::File& from, const juce::File& to, std::atomic<float>& progress,
                       const std::function<bool()>& cancelled = {});
}
