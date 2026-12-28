#include "SongMap.h"
#include "VideoExporter.h"
#include <juce_audio_formats/juce_audio_formats.h>
#include <juce_events/juce_events.h>

using namespace juce;

static std::vector<float> kickTrack (double sr, double seconds, double bpm, float sustainedBass)
{
    std::vector<float> out ((size_t) (sr * seconds));
    Random random (1);
    for (size_t i = 0; i < out.size(); ++i)
    {
        const double t = (double) i / sr, beat = std::fmod (t, 60.0 / bpm);
        const double kick = std::sin (MathConstants<double>::twoPi * (50.0 * beat + 6.0 * (1.0 - std::exp (-beat * 30.0)))) * std::exp (-beat * 14.0);
        out[i] = (float) (0.7 * kick + sustainedBass * std::sin (MathConstants<double>::twoPi * 55.0 * t)) + 0.02f * (random.nextFloat() - 0.5f);
    }
    return out;
}

struct AnalyzerTests : UnitTest
{
    AnalyzerTests() : UnitTest ("Analyzer") {}

    static int countKicks (double sr, const std::vector<float>& x)
    {
        AudioAnalyzer a;
        a.prepare (sr);
        a.process (x.data(), x.data(), (int) x.size());
        return a.getFrame().kickCount;
    }

    void runTest() override
    {
        beginTest ("Counts kicks at common tempos and sample rates");
        for (double sr : { 44100.0, 48000.0, 96000.0 })
            for (double bpm : { 90.0, 128.0, 174.0 })
            {
                const int expected = (int) std::ceil (8.0 * bpm / 60.0);
                expectWithinAbsoluteError (countKicks (sr, kickTrack (sr, 8, bpm, 0)), expected, 1, String (sr) + " Hz, " + String (bpm) + " bpm");
                expectWithinAbsoluteError (countKicks (sr, kickTrack (sr, 8, bpm, 0.15f)), expected, 1, "over bass, " + String (bpm) + " bpm");
            }

        beginTest ("A steady bass note is one onset, not a stream of kicks");
        std::vector<float> sine (48000 * 5);
        for (size_t i = 0; i < sine.size(); ++i) sine[i] = 0.5f * std::sin (MathConstants<float>::twoPi * 50.0f * (float) i / 48000.0f);
        expect (countKicks (48000, sine) <= 1);

        beginTest ("Tones land in the right band, and stereo and level readings are correct");
        const float tones[] { 60, 300, 2000, 9000 };
        for (size_t band = 0; band < 4; ++band)
        {
            std::vector<float> l (48000), r (48000);
            for (size_t i = 0; i < l.size(); ++i) { l[i] = 0.5f * std::sin (MathConstants<float>::twoPi * tones[band] * (float) i / 48000.0f); r[i] = -l[i]; }
            AudioAnalyzer mono, inverted;
            mono.process (l.data(), l.data(), 48000);
            inverted.process (l.data(), r.data(), 48000);
            const auto& f = mono.getFrame();
            for (size_t b = 0; b < 4; ++b) expect (b == band ? f.bands[b] > 0.8f : f.bands[b] < 0.3f, "tone " + String (tones[band]) + " band " + String (b) + " = " + String (f.bands[b]));
            expectWithinAbsoluteError (f.peak, 0.5f, 0.02f);
            expectWithinAbsoluteError (f.correlation, 1.0f, 0.02f);
            expect (f.width < 0.02f);
            expect (inverted.getFrame().correlation < 0.02f && inverted.getFrame().width > 0.98f);
        }

        beginTest ("Input EQ removes what is outside its range");
        AnalyzerSettings s;
        s.lowCutHz = 1000;
        AudioAnalyzer a;
        a.setSettings (s);
        const auto kicks = kickTrack (48000, 4, 120, 0);
        a.process (kicks.data(), kicks.data(), (int) kicks.size());
        expectEquals (a.getFrame().kickCount, 0);

        beginTest ("Output is deterministic, in range, and survives silence and NaN");
        AudioAnalyzer x, y;
        auto dirty = kicks;
        dirty[5000] = std::numeric_limits<float>::quiet_NaN();
        x.process (dirty.data(), dirty.data(), (int) dirty.size());
        for (size_t i = 0; i < dirty.size(); i += 100) y.process (dirty.data() + i, dirty.data() + i, (int) jmin ((size_t) 100, dirty.size() - i));
        std::vector<float> fx (AnalysisFrame::numFloats), fy (AnalysisFrame::numFloats);
        x.getFrame().writeTo (fx.data());
        y.getFrame().writeTo (fy.data());
        expect (fx == fy, "block size must not matter");
        for (size_t i = 0; i < fx.size(); ++i) expect (i == 5 || (fx[i] >= 0.0f && fx[i] <= 1.0f));
        const std::vector<float> silence (96000);
        x.process (silence.data(), silence.data(), 96000);
        expect (x.getFrame().rms < 0.01f && x.getFrame().bands[0] < 0.01f);
    }
};

struct FifoTests : UnitTest
{
    FifoTests() : UnitTest ("Fifo") {}
    void runTest() override
    {
        beginTest ("Keeps order across threads");
        StereoFifo fifo;
        fifo.resize (1000);
        constexpr int total = 300000;
        std::thread producer ([&]
        {
            std::array<float, 64> l, r;
            for (int i = 0; i < total;)
            {
                const int n = jmin (64, total - i);
                for (int k = 0; k < n; ++k) { l[(size_t) k] = (float) (i + k); r[(size_t) k] = -(float) (i + k); }
                i += fifo.push (l.data(), r.data(), n);
            }
        });
        std::array<float, 100> l, r;
        bool ok = true;
        for (int i = 0; i < total;)
        {
            const int n = fifo.pop (l.data(), r.data(), 100);
            for (int k = 0; k < n; ++k) ok = ok && exactlyEqual (l[(size_t) k], (float) (i + k)) && exactlyEqual (r[(size_t) k], -(float) (i + k));
            i += n;
        }
        producer.join();
        expect (ok);
    }
};

struct ExportTests : UnitTest
{
    ExportTests() : UnitTest ("Export") {}

    static std::vector<char> frame (int w, int h, char luma)
    {
        std::vector<char> f ((size_t) (w * h * 3 / 2), (char) -128);   // 0x80, neutral chroma
        std::fill_n (f.begin(), w * h, luma);
        return f;
    }

    /** Decodes the result again, so the checks do not rely on container metadata. */
    void check (const File& mp4, int w, int h, int fps, double seconds)
    {
        const auto exe = ffmpeg::locate();
        TemporaryFile raw (".raw"), wav (".wav");
        String error;
        expect (ffmpeg::run (exe, { "-i", mp4.getFullPathName(), "-map", "0:v:0", "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "rawvideo", raw.getFile().getFullPathName(),
                                    "-map", "0:a:0", wav.getFile().getFullPathName() }, error), error);
        const auto frames = raw.getFile().getSize() / (w * h);
        expect (std::abs ((double) frames - seconds * fps) <= 1.0, "frames: " + String (frames));
        std::unique_ptr<AudioFormatReader> r (WavAudioFormat().createReaderFor (new FileInputStream (wav.getFile()), true));
        expect (r != nullptr);
        if (r != nullptr) expectWithinAbsoluteError ((double) r->lengthInSamples / r->sampleRate, seconds, 0.06);
    }

    void runTest() override
    {
        if (ffmpeg::locate() == File()) { logMessage ("FFmpeg not found: export tests skipped"); return; }
        const auto dir = File::getSpecialLocation (File::tempDirectory).getChildFile (String::fromUTF8 ("Vizual11 t\xc3\xa9st ") + Uuid().toString());
        ExportSettings s;
        s.width = 640; s.height = 360; s.fps = 30; s.outputDir = dir;

        beginTest ("Live: video length follows the audio clock even when frames go missing");
        {
            VideoExporter e;
            e.prepare (44100);
            expect (e.startLive (s));
            while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
            logMessage ("auto encoder: " + e.getStatus().encoder);
            const int session = e.getStatus().session;
            std::vector<float> audio (441);
            for (int block = 0; block < 200; ++block)       // two seconds
            {
                e.pushAudio (audio.data(), audio.data(), 441);
                const int index = e.pollLiveFrame();
                if (index >= 0 && (index < 20 || index > 35)) expect (e.pushFrame (session, index, frame (640, 360, (char) 100)));
                Thread::sleep (9);
            }
            expect (! e.pushFrame (session + 1, 0, frame (640, 360, 0)), "stale sessions are refused");
            e.stopLive();
            expect (e.waitUntilIdle (30000));
            expect (e.getStatus().error.isEmpty(), e.getStatus().error);
            check (e.getStatus().output, 640, 360, 30, 2.0);
        }

        beginTest ("Live: starts and stops with the DAW");
        {
            VideoExporter e;
            e.prepare (44100);
            expect (e.startLive (s, true));
            while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
            const int session = e.getStatus().session;
            std::vector<float> audio (441);
            for (int block = 0; block < 250; ++block)       // half a second stopped, one playing, then stopped again
            {
                e.pushAudio (audio.data(), audio.data(), 441, block >= 50 && block < 150);
                if (block == 40) expect (e.isWaitingForHost());
                const int index = e.pollLiveFrame();
                if (index >= 0) e.pushFrame (session, index, frame (640, 360, (char) 100));
                Thread::sleep (9);
            }
            expect (e.waitUntilIdle (30000), "ends by itself");
            expect (e.getStatus().error.isEmpty(), e.getStatus().error);
            check (e.getStatus().output, 640, 360, 30, 1.0);
        }

        beginTest ("Live: a take left behind by a crash is finished later");
        {
            // What a crash leaves: the pieces and the note, but nobody holding the lock.
            const auto work = VideoExporter::workFolder().getChildFile (Uuid().toString()), exe = ffmpeg::locate();
            work.createDirectory();
            String error;
            const auto cut = work.getChildFile ("whole.mp4"), video = work.getChildFile ("video.mp4");
            expect (ffmpeg::run (exe, { "-f", "lavfi", "-i", "testsrc=s=640x360:r=30:d=4", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-movflags", "+frag_keyframe+empty_moov+default_base_moof",
                                        "-frag_duration", "1000000", cut.getFullPathName(), "-f", "lavfi", "-i", "sine=d=4:r=44100", "-map", "1:a", "-ac", "2", work.getChildFile ("audio.wav").getFullPathName() }, error), error);
            MemoryBlock data;
            cut.loadFileAsData (data);
            video.replaceWithData (data.getData(), data.getSize() * 7 / 10);         // stopped in the middle of a write
            auto* take = new DynamicObject();
            take->setProperty ("target", dir.getChildFile ("Lost.mp4").getFullPathName());
            take->setProperty ("rate", 44100.0);
            work.getChildFile ("take.json").replaceWithText (JSON::toString (var (take)));
            {
                WaitableEvent held, done;                        // still recording elsewhere: hands off
                std::thread other ([&] { const VideoExporter::TakeLock busy (work); expect (busy.held); held.signal(); done.wait(); });
                held.wait();
                expectEquals (VideoExporter::recoverTakes (exe, [] { return false; }).size(), 0);
                done.signal();
                other.join();
            }
            const auto files = VideoExporter::recoverTakes (exe, [] { return false; });
            expectEquals (files.size(), 1);
            expect (! work.exists());
            if (! files.isEmpty())
            {
                expectEquals (files[0].getFileName(), String ("Lost recovered.mp4"));
                expect (ffmpeg::run (exe, { "-v", "error", "-ss", "1", "-i", files[0].getFullPathName(), "-frames:v", "1", "-f", "null", "-" }, error), error);
            }
        }

        beginTest ("Live: reports an error when no audio arrives");
        {
            VideoExporter e;
            e.startLive (s);
            while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
            e.stopLive();
            expect (e.waitUntilIdle (30000));
            expect (e.getStatus().error.contains ("No audio"));
        }

        beginTest ("Offline: exact frame count, software encoder, then cancel");
        {
            const auto track = dir.getChildFile ("song.wav");
            {
                auto kicks = kickTrack (48000, 3, 120, 0);
                std::unique_ptr<OutputStream> stream (track.createOutputStream());
                auto w = WavAudioFormat().createWriterFor (stream, AudioFormatWriterOptions().withSampleRate (48000).withNumChannels (1).withBitsPerSample (16));
                const float* channels[] { kicks.data() };
                w->writeFromFloatArrays (channels, 1, (int) kicks.size());
            }
            VideoExporter e;
            s.encoder = "libx264";
            expect (e.startOffline (s, track, track, {}));
            while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
            const auto status = e.getStatus();
            expectEquals (status.totalFrames, 90);
            const auto features = e.getFeatures();
            expect (features != nullptr && features->size() == (size_t) (90 * AnalysisFrame::numFloats));
            for (int i = 0; i < status.totalFrames; ++i) expect (e.pushFrame (status.session, i, frame (640, 360, (char) i)));
            expect (e.waitUntilIdle (30000));
            expect (e.getStatus().error.isEmpty(), e.getStatus().error);
            check (e.getStatus().output, 640, 360, 30, 3.0);

            auto part = s;                                   // a stretch from the middle
            part.start = 1.0; part.length = 1.5;
            expect (e.startOffline (part, track, track, {}));
            while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
            const auto partStatus = e.getStatus();
            expectEquals (partStatus.totalFrames, 45);
            for (int i = 0; i < partStatus.totalFrames; ++i) expect (e.pushFrame (partStatus.session, i, frame (640, 360, (char) i)));
            expect (e.waitUntilIdle (30000));
            expect (e.getStatus().error.isEmpty(), e.getStatus().error);
            check (e.getStatus().output, 640, 360, 30, 1.5);

            expect (e.startOffline (s, track, track, {}));
            while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
            e.cancel();
            expect (e.waitUntilIdle (5000));
            expectEquals (dir.findChildFiles (File::findFiles, false, "*.part.mp4").size(), 0);
        }
        dir.deleteRecursively();
    }
};

struct SongMapTests : UnitTest
{
    SongMapTests() : UnitTest ("Song map") {}
    void runTest() override
    {
        beginTest ("every beat of a drum is found where it is");
        constexpr double rate = 44100, bpm = 126;
        AudioBuffer<float> song (2, (int) (rate * 20));
        for (int i = 0; i < song.getNumSamples(); ++i)
        {
            const double t = i / rate, beat = t * bpm / 60, since = (beat - std::floor (beat)) * 60 / bpm;
            const auto x = (float) (0.8 * std::exp (-since * 18) * std::sin (MathConstants<double>::twoPi * (50 * since + 4 * (1 - std::exp (-since * 60)))));
            song.setSample (0, i, x); song.setSample (1, i, x);
        }
        TemporaryFile wav (".wav");
        {
            WavAudioFormat format;
            std::unique_ptr<OutputStream> stream (wav.getFile().createOutputStream());
            const auto writer = format.createWriterFor (stream, AudioFormatWriterOptions().withSampleRate (rate).withNumChannels (2).withBitsPerSample (16));
            expect (writer != nullptr && writer->writeFromAudioSampleBuffer (song, 0, song.getNumSamples()));
        }
        WavAudioFormat format;
        const std::unique_ptr<AudioFormatReader> reader (format.createReaderFor (wav.getFile().createInputStream().release(), true));
        const auto map = songmap::listen (*reader, {});
        const auto* head = static_cast<const float*> (map.getData());
        const auto steps = (int) head[1], columns = (int) head[2];
        expectWithinAbsoluteError (head[0], (float) (rate / songmap::hop), 0.001f);
        expectEquals (steps, song.getNumSamples() / songmap::hop);
        expectEquals ((int) map.getSize(), 16 + steps * 2 + columns * (songmap::numBands + 1));

        const auto* low = static_cast<const uint8*> (map.getData()) + 16 + steps;
        int right = 0, beats = 0;
        for (double t = 1; t < 19; ++beats)
        {
            const double at = std::ceil (t * bpm / 60 - 1.0e-6) * 60 / bpm;
            const int from = (int) ((at - 0.2) * head[0]);
            int best = from;
            for (int i = from; i < from + (int) (0.4 * head[0]); ++i) if (low[i] > low[best]) best = i;
            right += std::abs (best / head[0] - at) < 0.03 ? 1 : 0;
            t = at + 0.01;
        }
        expect (right >= beats - 1, String (right) + " of " + String (beats));
        expect (songmap::listen (*reader, [] { return true; }).isEmpty(), "can be stopped");
    }
};

static AnalyzerTests analyzerTests;
static SongMapTests songMapTests;
static FifoTests fifoTests;
static ExportTests exportTests;

int main (int argc, char** argv)
{
    // --map song.wav map.bin writes what the interface gets to find the beats and parts, for tests/ui.
    if (argc == 4 && String (argv[1]) == "--map")
    {
        AudioFormatManager formats;
        formats.registerBasicFormats();
        const std::unique_ptr<AudioFormatReader> reader (formats.createReaderFor (File (String::fromUTF8 (argv[2]))));
        const auto map = reader != nullptr ? songmap::listen (*reader, {}) : MemoryBlock();
        return ! map.isEmpty() && File (String::fromUTF8 (argv[3])).replaceWithData (map.getData(), map.getSize()) ? 0 : 1;
    }
    struct Runner : UnitTestRunner { void logMessage (const String& m) override { std::cout << m << std::endl; } } runner;
    runner.runAllTests();
    int failures = 0;
    for (int i = 0; i < runner.getNumResults(); ++i) failures += runner.getResult (i)->failures;
    return failures == 0 ? 0 : 1;
}
