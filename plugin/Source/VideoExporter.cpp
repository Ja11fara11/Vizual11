#include "VideoExporter.h"
#include <juce_audio_formats/juce_audio_formats.h>

#if JUCE_WINDOWS
 #define NOMINMAX
 #define WIN32_LEAN_AND_MEAN
 #include <windows.h>
#elif JUCE_MAC
 #include <IOKit/pwr_mgt/IOPMLib.h>
#endif

using namespace juce;

/** An unattended render must not be interrupted by the computer going to sleep. */
struct KeepAwake
{
   #if JUCE_WINDOWS
    KeepAwake()  { SetThreadExecutionState (ES_CONTINUOUS | ES_SYSTEM_REQUIRED); }
    ~KeepAwake() { SetThreadExecutionState (ES_CONTINUOUS); }
   #elif JUCE_MAC
    KeepAwake()  { IOPMAssertionCreateWithName (kIOPMAssertionTypePreventUserIdleSystemSleep, kIOPMAssertionLevelOn, CFSTR ("Vizual11 video export"), &id); }
    ~KeepAwake() { IOPMAssertionRelease (id); }
    IOPMAssertionID id = 0;
   #endif
};

/** What went wrong, and FFmpeg's own words where there are no plainer ones. */
static String failed (const String& what, const String& said)
{
    if (said.containsIgnoreCase ("No space left")) return "The disk is full. Make room, or choose another folder under Export.";
    return said.isEmpty() ? what + "." : what + ": " + said;
}

VideoExporter::VideoExporter() : Thread ("Vizual11 export") { fifo.resize (48000 * 4); }

VideoExporter::~VideoExporter()
{
    if (offlineMode) cancel(); else stopLive();
    // A live take is worth waiting for: it only has to finish encoding what is queued.
    if (! waitForThreadToExit (20000)) { cancel(); stopThread (5000); }
}

void VideoExporter::prepare (double sr)
{
    if (approximatelyEqual (sr, sampleRate)) return;
    stopLive();
    waitForThreadToExit (20000);
    sampleRate = sr;
    fifo.resize ((int) (sr * 4));
}

template <typename Fn> void VideoExporter::updateStatus (Fn&& fn)
{
    { const std::scoped_lock lock (mutex); fn (status); ++status.revision; }
    changed.notify_all();
}

VideoExporter::Status VideoExporter::getStatus() const { const std::scoped_lock lock (mutex); return status; }
std::shared_ptr<const std::vector<float>> VideoExporter::getFeatures() const { const std::scoped_lock lock (mutex); return features; }

/** The page may ask for the next video the moment it hears that the last one is done, while the thread still says goodbye. */
bool VideoExporter::isFree() { return ! isBusy() && (! isThreadRunning() || waitForThreadToExit (2000)); }

bool VideoExporter::begin (const ExportSettings& s, bool offline)
{
    if (! isFree()) return false;
    settings = s;
    settings.width  = jlimit (64, 7680, s.width)  / 4 * 4;    // NV12 is packed four pixels per texel
    settings.height = jlimit (64, 7680, s.height) / 2 * 2;
    settings.fps = jlimit (1, 120, s.fps);
    offlineMode = offline;
    stopRequested = hostStopped = false;
    audioSamples = 0;
    lastSamples = 0;
    lastPolled = -1;
    { const std::scoped_lock lock (mutex); queue.clear(); features.reset(); }
    updateStatus ([&] (Status& st)
    {
        const Status last = st;
        st = {};
        st.state = State::preparing;
        st.session = last.session + 1;
        st.revision = last.revision;
        st.width = settings.width; st.height = settings.height; st.fps = settings.fps;
    });
    return startThread();
}

bool VideoExporter::startLive (const ExportSettings& s, bool withHost)
{
    if (! isFree()) return false;
    followHost = withHost;
    auto plain = s;
    plain.kind = ExportSettings::Kind::mp4;
    return begin (plain, false);
}

bool VideoExporter::startOffline (const ExportSettings& s, const File& decoded, const File& original, const AnalyzerSettings& a)
{
    if (! isFree()) return false;
    decodedTrack = decoded;
    originalTrack = original;
    analyzerSettings = a;
    followHost = false;
    return begin (s, true);
}

void VideoExporter::stopLive()
{
    if (offlineMode) return;
    stopRequested = true;
    changed.notify_all();
}

void VideoExporter::cancel()
{
    signalThreadShouldExit();
    stopRequested = true;
    changed.notify_all();
}

int VideoExporter::pollLiveFrame()
{
    const auto samples = audioSamples.load (std::memory_order_acquire);
    if (! audioActive || samples == 0) return -1;

    // Audio arrives in blocks; interpolate with the wall clock and steer it towards the sample count.
    const double now = Time::getMillisecondCounterHiRes() * 0.001, audio = (double) samples / sampleRate;
    if (samples != lastSamples)
    {
        const double error = audio - (now + clockOffset);
        clockOffset += (lastSamples == 0 || std::abs (error) > 0.1) ? error : error * 0.05;
        lastSamples = samples;
    }
    const int index = (int) (jmin (now + clockOffset, audio + 0.05) * settings.fps);
    if (index <= lastPolled) return -1;
    return lastPolled = index;
}

bool VideoExporter::pushFrame (int session, int index, std::vector<char> data)
{
    std::unique_lock lock (mutex);
    const auto active = [&]
    {
        return session == status.session && ! threadShouldExit()
            && status.state == (offlineMode ? State::rendering : State::recording);
    };
    if (offlineMode)
        changed.wait (lock, [&] { return ! active() || queue.size() < 4; });

    if (! active() || data.size() != settings.frameBytes()) return false;
    if (queue.size() < 8) queue.push_back ({ index, std::move (data) });
    lock.unlock();
    changed.notify_all();
    return true;
}

bool VideoExporter::popFrame (Frame& f, int timeoutMs)
{
    {
        std::unique_lock lock (mutex);
        changed.wait_for (lock, std::chrono::milliseconds (timeoutMs), [&] { return ! queue.empty() || stopRequested || threadShouldExit(); });
        if (queue.empty()) return false;
        f = std::move (queue.front());
        queue.pop_front();
    }
    changed.notify_all();
    return true;
}

StringArray VideoExporter::videoInputArgs() const
{
    const bool nv12 = settings.kind == ExportSettings::Kind::mp4;
    StringArray args { "-f", "rawvideo", "-pix_fmt", nv12 ? "nv12" : "rgba", "-s", String (settings.width) + "x" + String (settings.height), "-r", String (settings.fps) };
    if (nv12) args.addArray (StringArray { "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709" });
    args.addArray (StringArray { "-i", "-" });
    return args;
}

static StringArray outputColourArgs()
{
    return { "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709" };
}

static StringArray audioArgs (double sampleRate)
{
    StringArray a { "-c:a", "aac", "-b:a", "320k", "-ac", "2" };
    if (sampleRate > 48000.0) a.addArray (StringArray { "-ar", "48000" });
    return a;
}

static std::mutex takesMutex;
static StringArray takesHere;

VideoExporter::TakeLock::TakeLock (const File& work) : name (work.getFileName()), elsewhere ("Vizual11 take " + name)
{
    const std::scoped_lock lock (takesMutex);
    held = ! takesHere.contains (name) && elsewhere.enter (0);
    if (held) takesHere.add (name);
}

VideoExporter::TakeLock::~TakeLock()
{
    if (! held) return;
    const std::scoped_lock lock (takesMutex);
    elsewhere.exit();
    takesHere.removeString (name);
}

/** Joins a finished picture and its sound without encoding the picture again. */
static bool mux (const File& exe, const File& video, const File& wav, double sampleRate, const StringArray& extra, const File& target, String& error, const std::function<bool()>& cancelled)
{
    StringArray args { "-i", video.getFullPathName(), "-i", wav.getFullPathName(), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy" };
    args.addArray (audioArgs (sampleRate));
    args.addArray (extra);
    args.addArray (StringArray { "-movflags", "+faststart", target.getFullPathName() });
    return ffmpeg::run (exe, args, error, cancelled);
}

Array<File> VideoExporter::recoverTakes (const File& exe, const std::function<bool()>& cancelled)
{
    Array<File> saved;
    if (exe == File()) return saved;
    for (const auto& work : workFolder().findChildFiles (File::findDirectories, false))
    {
        const auto note = work.getChildFile ("take.json");
        if (cancelled()) break;
        if (! note.existsAsFile()) continue;
        const TakeLock mine (work);
        if (! mine.held) continue;                          // another instance is recording it right now
        const auto take = JSON::parse (note);
        const File wanted (take["target"].toString());
        const auto target = wanted.getParentDirectory().getNonexistentChildFile (wanted.getFileNameWithoutExtension() + " recovered", ".mp4");
        const auto partial = target.getSiblingFile (target.getFileNameWithoutExtension() + ".part.mp4");
        String error;
        const bool ok = target.getParentDirectory().isDirectory()
            && mux (exe, work.getChildFile ("video.mp4"), work.getChildFile ("audio.wav"), take["rate"], { "-shortest" }, partial, error, cancelled)
            && partial.moveFileTo (target);
        if (ok) { saved.add (target); work.deleteRecursively(); }
        else
        {
            partial.deleteFile();
            if (! cancelled()) note.moveFileTo (work.getChildFile ("take.failed"));     // do not try again at every start
        }
    }
    return saved;
}

void VideoExporter::run()
{
    [[maybe_unused]] const KeepAwake awake;
    String error;
    File target;
    const auto work = workFolder().getChildFile (Uuid().toString());
    const TakeLock mine (work);                         // tells other instances that this take is still being made
    const auto exe = ffmpeg::locate (settings.ffmpegOverride);

    if (exe == File())
        error = "FFmpeg was not found. Install it or choose it in the Export section.";
    else if (! work.createDirectory() || ! settings.outputDir.createDirectory())
        error = "Cannot write to " + settings.outputDir.getFullPathName();
    else
    {
        using Kind = ExportSettings::Kind;
        settings.encoder = settings.kind == Kind::mp4 ? ffmpeg::chooseEncoder (exe, settings.encoder, [this] { return threadShouldExit(); }) : String (settings.kind == Kind::gif ? "gif" : "prores_ks");
        updateStatus ([&] (Status& s) { s.encoder = settings.encoder; });
        const auto name = offlineMode ? (settings.title.isEmpty() ? originalTrack.getFileNameWithoutExtension() : settings.title) + settings.suffix : String ("Vizual11 ") + Time::getCurrentTime().formatted ("%Y-%m-%d %H.%M.%S");
        const String extension (settings.kind == Kind::gif ? ".gif" : settings.kind == Kind::overlay ? ".mov" : ".mp4");
        target = settings.outputDir.getNonexistentChildFile (name, extension);
        // Written under a temporary name in the same folder, so a half-finished file never looks complete.
        const auto partial = target.getSiblingFile (target.getFileNameWithoutExtension() + ".part" + extension);
        error = offlineMode ? runOffline (exe, work, partial) : runLive (exe, work, partial);
        audioActive = false;
        if (error.isEmpty() && ! partial.moveFileTo (target)) error = "Could not rename " + partial.getFullPathName();
        if (error.isNotEmpty()) partial.deleteFile();
    }

    work.deleteRecursively();
    { const std::scoped_lock lock (mutex); queue.clear(); features.reset(); }
    updateStatus ([&] (Status& s)
    {
        s.state = State::idle;
        s.error = error;
        s.output = error.isEmpty() ? target : File();
        s.progress = error.isEmpty() ? 1.0 : 0.0;
    });
}

String VideoExporter::runLive (const File& exe, const File& work, const File& target)
{
    const auto video = work.getChildFile ("video.mp4"), wav = work.getChildFile ("audio.wav"), log = work.getChildFile ("ffmpeg.log");

    StringArray args { exe.getFullPathName(), "-hide_banner", "-loglevel", "error", "-y" };
    args.addArray (videoInputArgs());
    args.addArray (ffmpeg::encoderArgs (settings.encoder, true));
    args.addArray (outputColourArgs());
    // In pieces, so that the file can still be read if the computer stops in the middle.
    args.addArray (StringArray { "-movflags", "+frag_keyframe+empty_moov+default_base_moof", "-frag_duration", "1000000", video.getFullPathName() });
    {
        auto* take = new DynamicObject();
        take->setProperty ("target", target.getSiblingFile (target.getFileName().replace (".part.mp4", ".mp4")).getFullPathName());
        take->setProperty ("rate", sampleRate);
        work.getChildFile ("take.json").replaceWithText (JSON::toString (var (take)));
    }
    PipeProcess encoder;
    if (! encoder.start (args, log)) return "Could not start FFmpeg";

    WavAudioFormat format;
    std::unique_ptr<OutputStream> stream (wav.createOutputStream());
    if (stream == nullptr) return "Cannot write temporary audio";
    auto writer = format.createWriterFor (stream, AudioFormatWriterOptions().withSampleRate (sampleRate).withNumChannels (2).withBitsPerSample (24));
    if (writer == nullptr) return "Cannot write temporary audio";

    AudioBuffer<float> block (2, 4096);
    int64 written = 0, flushed = 0;
    const auto drainAudio = [&]
    {
        while (const int n = fifo.pop (block.getWritePointer (0), block.getWritePointer (1), block.getNumSamples()))
        {
            writer->writeFromAudioSampleBuffer (block, 0, n);
            written += n;
        }
        if (written - flushed > (int64) sampleRate) { writer->flush(); flushed = written; }      // keeps the length in the file's header right
    };

    fifo.reset();
    audioActive.store (true, std::memory_order_release);
    updateStatus ([] (Status& s) { s.state = State::recording; });

    std::vector<char> current;
    int next = 0, repeats = 0;
    bool ok = true;
    const auto writeUntil = [&] (int end, const std::vector<char>& picture)
    {
        for (; ok && next < end && ! threadShouldExit(); ++next)
        {
            ok = encoder.write (picture.data(), picture.size());
            drainAudio();
        }
    };

    const auto handle = [&] (Frame& f)
    {
        if (f.index < next) return;
        if (next > 0) repeats += f.index - next;
        writeUntil (f.index, current.empty() ? f.data : current);
        current = std::move (f.data);
        writeUntil (f.index + 1, current);
    };

    // Frames may be drawn slightly ahead of the audio. They wait here until their sound has arrived, and
    // those it never reaches are dropped, so the picture cannot outlast the sound.
    std::deque<Frame> early;
    const auto audioFrames = [&] { return (int) std::ceil ((double) written / sampleRate * settings.fps); };
    const auto handleReady = [&]
    {
        for (; ok && ! early.empty() && early.front().index < audioFrames(); early.pop_front()) handle (early.front());
    };

    Frame f;
    while (ok && ! stopRequested && ! hostStopped && ! threadShouldExit())
    {
        drainAudio();
        if (popFrame (f, 20)) early.push_back (std::move (f));
        handleReady();
    }

    audioActive = false;
    sleep (60);     // let a processBlock that already saw the flag finish
    drainAudio();
    while (popFrame (f, 0)) early.push_back (std::move (f));
    handleReady();
    if (threadShouldExit()) return "Cancelled";

    updateStatus ([&] (Status& s) { s.state = State::finalising; s.repeated = (double) repeats / jmax (1, next); });
    writer.reset();
    if (written == 0) return "No audio reached the plugin, so nothing was recorded. Start playback (or enable audio input) first.";
    if (ok && current.empty()) return "The visuals produced no frames.";

    writeUntil (audioFrames(), current);
    if (encoder.wait (30 * 60 * 1000, [this] { return threadShouldExit(); }) != 0 || ! ok)
        return threadShouldExit() ? String ("Cancelled") : failed ("The video could not be encoded", ffmpeg::logTail (log));

    String error;
    if (! mux (exe, video, wav, sampleRate, {}, target, error, [this] { return threadShouldExit(); }))
        return threadShouldExit() ? String ("Cancelled") : failed ("The sound could not be added to the video", error);
    return {};
}

String VideoExporter::runOffline (const File& exe, const File& work, const File& target)
{
    AudioFormatManager formats;
    formats.registerBasicFormats();
    std::unique_ptr<AudioFormatReader> reader (formats.createReaderFor (decodedTrack));
    if (reader == nullptr || reader->lengthInSamples <= 0) return "Cannot read " + originalTrack.getFileName();

    // Step 1: features for every frame, through exactly the same analyser as live playback.
    const double sr = reader->sampleRate;
    const double whole = (double) reader->lengthInSamples / sr;
    const double wanted = settings.length > 0 ? jmin (settings.length, whole) : whole;
    const double start = jlimit (0.0, whole - wanted, settings.start);       // near the end, the part slides back to keep its length
    const auto offset = (int64) (start * sr);
    const int total = (int) std::ceil (wanted * settings.fps - 1.0e-4), lead = jlimit (0, 20 * settings.fps, roundToInt (settings.lead * settings.fps));
    const auto leadSamples = (int64) ((double) lead / settings.fps * sr);
    auto data = std::make_shared<std::vector<float>> ((size_t) (lead + total) * AnalysisFrame::numFloats);
    AudioAnalyzer analyzer;
    analyzer.prepare (sr);
    analyzer.setSettings (analyzerSettings);
    AudioBuffer<float> block (2, 8192);
    int64 pos = 0;
    for (int i = 0; i < lead + total; ++i)
    {
        if (threadShouldExit()) return "Cancelled";
        // One hop ahead, to cancel the analyser's own latency.
        const auto end = (int64) ((double) i / settings.fps * sr) + AudioAnalyzer::hopSize;
        while (pos < end)
        {
            const int n = (int) jmin ((int64) block.getNumSamples(), end - pos);
            block.clear();
            reader->read (&block, 0, n, offset - leadSamples + pos, true, true);   // before the start and past the end is silence
            analyzer.process (block.getReadPointer (0), block.getReadPointer (reader->numChannels > 1 ? 1 : 0), n);
            pos += n;
        }
        analyzer.getFrame().writeTo (data->data() + (size_t) i * AnalysisFrame::numFloats);
    }

    // Step 2: encode frames as they arrive, muxing the original file directly.
    using Kind = ExportSettings::Kind;
    const auto log = work.getChildFile ("ffmpeg.log"), frames = work.getChildFile ("frames.mkv");
    const bool sound = settings.sound && settings.kind != Kind::gif;
    StringArray args { exe.getFullPathName(), "-hide_banner", "-loglevel", "error", "-y" };
    args.addArray (videoInputArgs());
    if (sound)
    {
        if (settings.length > 0) args.addArray (StringArray { "-ss", String (start, 6), "-t", String (wanted, 6) });
        args.addArray (StringArray { "-i", originalTrack.getFullPathName(), "-map", "0:v:0", "-map", "1:a:0" });
    }
    if (settings.kind == Kind::gif) args.addArray (StringArray { "-c:v", "ffv1", "-pix_fmt", "bgr0", frames.getFullPathName() });      // its colours are chosen once all of it is there
    else if (settings.kind == Kind::overlay)
    {
        // A fixed quality near 50 dB. Left to itself, the encoder fills its whole budget, which is three times as much.
        args.addArray (StringArray { "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "prores_ks", "-profile:v", "4444", "-qscale:v", "11", "-vendor", "apl0", "-alpha_bits", "8", "-pix_fmt", "yuva444p10le" });
        args.addArray (outputColourArgs());
        if (sound) args.addArray (StringArray { "-c:a", "pcm_s16le", "-ac", "2" });
        args.add (target.getFullPathName());
    }
    else
    {
        args.addArray (ffmpeg::encoderArgs (settings.encoder, false));
        args.addArray (outputColourArgs());
        if (sound) args.addArray (audioArgs (sr));
        args.addArray (StringArray { "-movflags", "+faststart", target.getFullPathName() });
    }
    PipeProcess encoder;
    if (! encoder.start (args, log)) return "Could not start FFmpeg";

    { const std::scoped_lock lock (mutex); features = data; }
    updateStatus ([&] (Status& s) { s.state = State::rendering; s.totalFrames = total; s.leadFrames = lead; });

    Frame f;
    for (int next = 0; next < total && ! threadShouldExit();)
    {
        if (! popFrame (f, 200)) continue;
        if (f.index != next) return "Frames arrived out of order";
        if (! encoder.write (f.data.data(), f.data.size())) { encoder.wait (3000); return failed ("The video could not be encoded", ffmpeg::logTail (log)); }
        if (++next % 15 == 0) updateStatus ([&] (Status& s) { s.progress = (double) next / total; });
    }
    if (threadShouldExit()) return "Cancelled";

    updateStatus ([] (Status& s) { s.state = State::finalising; });
    if (encoder.wait (30 * 60 * 1000, [this] { return threadShouldExit(); }) != 0)
        return threadShouldExit() ? String ("Cancelled") : failed ("The video could not be encoded", ffmpeg::logTail (log));
    return settings.kind == Kind::gif ? makeGif (exe, work, frames, target) : String();
}

/** A GIF has 256 colours, so the best ones for this picture are found first. */
String VideoExporter::makeGif (const File& exe, const File& work, const File& frames, const File& target)
{
    const auto palette = work.getChildFile ("palette.png");
    const auto cancelled = [this] { return threadShouldExit(); };
    String error;
    const bool ok = ffmpeg::run (exe, { "-i", frames.getFullPathName(), "-vf", "palettegen=reserve_transparent=0:stats_mode=full", palette.getFullPathName() }, error, cancelled)
        && ffmpeg::run (exe, { "-i", frames.getFullPathName(), "-i", palette.getFullPathName(), "-lavfi", "paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle", "-loop", "0", target.getFullPathName() }, error, cancelled);
    return ok ? String() : cancelled() ? String ("Cancelled") : failed ("The GIF could not be made", error);
}
