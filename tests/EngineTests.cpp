#include "LiveInput.h"
#include "LocalServer.h"
#include "Parts.h"
#include "SongMap.h"
#include "TrackPlayer.h"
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

        beginTest ("A clip that web views cannot play becomes one that they can");
        {
            const auto exe = ffmpeg::locate();
            TemporaryFile odd (".avi"), good (".mp4");
            std::atomic<float> progress { 0.0f };
            String error;
            expect (ffmpeg::run (exe, { "-f", "lavfi", "-i", "testsrc=s=321x241:r=25:d=2", "-c:v", "mpeg4", "-pix_fmt", "yuv420p", "-vf", "scale=322:242", odd.getFile().getFullPathName() }, error), error);
            expect (ffmpeg::makePlayable (exe, odd.getFile(), good.getFile(), progress));
            TemporaryFile raw (".raw");
            expect (ffmpeg::run (exe, { "-i", good.getFile().getFullPathName(), "-map", "0:v:0", "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "rawvideo", raw.getFile().getFullPathName() }, error), error);
            expectEquals ((int) (raw.getFile().getSize() / (322 * 242)), 50);
            expect (! ffmpeg::makePlayable (exe, raw.getFile(), good.getFile(), progress), "nonsense is refused");
            expect (! ffmpeg::makePlayable (exe, odd.getFile(), good.getFile(), progress, [] { return true; }), "can be given up");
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

            auto loop = part;                                // drawn from a little earlier, without sound, under a name of its own
            loop.lead = 0.5; loop.sound = false; loop.title = "My song"; loop.suffix = " loop";
            expect (e.startOffline (loop, track, track, {}));
            while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
            const auto loopStatus = e.getStatus();
            expectEquals (loopStatus.totalFrames, 45);
            expectEquals (loopStatus.leadFrames, 15);
            expectEquals ((int) e.getFeatures()->size(), 60 * AnalysisFrame::numFloats);
            for (int i = 0; i < loopStatus.totalFrames; ++i) expect (e.pushFrame (loopStatus.session, i, frame (640, 360, (char) i)));
            expect (e.waitUntilIdle (30000));
            expectEquals (e.getStatus().output.getFileName(), String ("My song loop.mp4"));
            String error;
            const auto exe = ffmpeg::locate();
            TemporaryFile sound (".wav");
            expect (! ffmpeg::run (exe, { "-i", e.getStatus().output.getFullPathName(), "-map", "0:a:0", sound.getFile().getFullPathName() }, error), "has no sound");

            // Every pixel keeps its colour and how far you can see through it.
            std::vector<char> pixels ((size_t) (640 * 360 * 4));
            for (size_t i = 0; i < pixels.size(); i += 4) { pixels[i] = (char) -56; pixels[i + 1] = (char) 60; pixels[i + 2] = (char) 20; pixels[i + 3] = (char) (i % (640 * 4) < 320 * 4 ? 0 : -128); }
            for (const auto kind : { ExportSettings::Kind::overlay, ExportSettings::Kind::gif })
            {
                const bool gif = kind == ExportSettings::Kind::gif;
                auto other = part;
                other.kind = kind; other.start = 0; other.length = 1;
                expect (e.startOffline (other, track, track, {}));
                while (e.getStatus().state == VideoExporter::State::preparing) Thread::sleep (5);
                const auto status2 = e.getStatus();
                expect (! e.pushFrame (status2.session, 0, frame (640, 360, 0)), "frames of the wrong kind are refused");
                for (int i = 0; i < status2.totalFrames; ++i) expect (e.pushFrame (status2.session, i, pixels));
                expect (e.waitUntilIdle (60000));
                expect (e.getStatus().error.isEmpty(), e.getStatus().error);
                expect (e.getStatus().output.hasFileExtension (gif ? "gif" : "mov"));
                TemporaryFile raw (".raw");
                expect (ffmpeg::run (exe, { "-i", e.getStatus().output.getFullPathName(), "-map", "0:v:0", "-fps_mode", "passthrough", "-pix_fmt", "rgba", "-f", "rawvideo", raw.getFile().getFullPathName() }, error), error);
                MemoryBlock back;
                raw.getFile().loadFileAsData (back);
                expectEquals ((int) (back.getSize() / pixels.size()), 30);
                const auto* p = static_cast<const uint8*> (back.getData()) + (180 * 640 + 480) * 4;
                expect (std::abs (p[0] - 200) < 6 && std::abs (p[1] - 60) < 6 && std::abs (p[2] - 20) < 6, "colour " + String (p[0]) + " " + String (p[1]) + " " + String (p[2]));
                if (! gif) expect (std::abs (p[3] - 128) < 3 && p[3 - 320 * 4] < 3, "alpha " + String (p[3]) + " and " + String (p[3 - 320 * 4]));
            }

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

struct PartsTests : UnitTest
{
    PartsTests() : UnitTest ("Parts") {}
    void runTest() override
    {
        beginTest ("hears each strike of one instrument, whoever plays along");
        const auto kicks = kickTrack (44100, 8, 126, 0);
        {
            PartEar ear;
            ear.prepare (44100, PartEar::kick);
            ear.process (kicks.data(), kicks.data(), (int) kicks.size());
            expectWithinAbsoluteError (ear.getHits(), 17, 1);

            std::vector<float> hats (44100 * 8);                         // eight a second, over a loud bass
            Random random (3);
            for (size_t i = 0; i < hats.size(); ++i)
            {
                const double t = (double) i / 44100, since = std::fmod (t, 0.125);
                hats[i] = (float) (0.3 * std::exp (-since * 60) * (random.nextFloat() - 0.5f) + 0.6 * std::sin (MathConstants<double>::twoPi * 55 * t));
            }
            ear.prepare (44100, PartEar::hats);
            ear.process (hats.data(), hats.data(), (int) hats.size());
            expectWithinAbsoluteError (ear.getHits(), 64, 2);

            const std::vector<float> silence (44100);
            ear.prepare (44100, PartEar::vocals);
            ear.process (silence.data(), silence.data(), 44100);
            expect (ear.getHits() == 0 && ear.getLevel() < 0.01f, "silence is silent");
        }

        beginTest ("one Vizual11 tells the others");
        const auto folder = File::getSpecialLocation (File::tempDirectory).getChildFile ("Vizual11 parts " + Uuid().toString());
        {
            Parts drum (folder), main (folder);
            expectEquals (main.read().heard, 0);
            drum.prepare (44100);
            drum.setSending (PartEar::snare);
            for (size_t i = 0; i + 441 <= 44100; i += 441) drum.push (kicks.data() + i, kicks.data() + i, 441);
            const auto told = main.read();
            expectEquals (told.heard, 1 << PartEar::snare);
            expect (told.hits[PartEar::snare] >= 1);
            drum.setSending (-1);
            expectEquals (main.read().heard, 0);
        }
        folder.deleteRecursively();
    }
};

/** Two microphones that hum, at a rate and with as many channels as they please. The test itself plays the part of the sound card. */
struct Hum : AudioIODeviceType
{
    struct Device : AudioIODevice
    {
        Device (const String& name) : AudioIODevice (name, "Hum"), channels (name == "Webcam" ? 1 : 2) {}
        StringArray getOutputChannelNames() override { return {}; }
        StringArray getInputChannelNames() override { return channels == 1 ? StringArray { "Only" } : StringArray { "Left", "Right" }; }
        Array<double> getAvailableSampleRates() override { return { channels == 1 ? 48000.0 : 44100.0 }; }
        Array<int> getAvailableBufferSizes() override { return { 441 }; }
        int getDefaultBufferSize() override { return 441; }
        String open (const BigInteger& in, const BigInteger&, double, int) override { active = in; active.setRange (channels, 64, false); return {}; }
        void close() override { stop(); }
        bool isOpen() override { return true; }
        void start (AudioIODeviceCallback* c) override { callback = c; c->audioDeviceAboutToStart (this); }
        void stop() override { if (auto* c = std::exchange (callback, nullptr)) c->audioDeviceStopped(); }
        bool isPlaying() override { return callback != nullptr; }
        String getLastError() override { return {}; }
        int getCurrentBufferSizeSamples() override { return 441; }
        double getCurrentSampleRate() override { return getAvailableSampleRates()[0]; }
        int getCurrentBitDepth() override { return 32; }
        BigInteger getActiveOutputChannels() const override { return {}; }
        BigInteger getActiveInputChannels() const override { return active; }
        int getOutputLatencyInSamples() override { return 0; }
        int getInputLatencyInSamples() override { return 0; }

        /** The next block of 1 kHz on the left and 500 Hz on the right. */
        void play()
        {
            std::array<float, 441> l, r;
            for (size_t i = 0; i < l.size(); ++i, ++at)
            {
                const auto x = MathConstants<double>::twoPi * 1000.0 * (double) at / getCurrentSampleRate();
                l[i] = 0.5f * (float) std::sin (x);
                r[i] = 0.25f * (float) std::sin (x * 0.5);
            }
            const float* in[] { l.data(), r.data() };
            if (callback != nullptr) callback->audioDeviceIOCallbackWithContext (in, channels, nullptr, 0, (int) l.size(), {});
        }

        const int channels;
        AudioIODeviceCallback* callback = nullptr;
        BigInteger active;
        int64 at = 0;
    };

    explicit Hum (StringArray n) : AudioIODeviceType ("Hum"), names (std::move (n)) {}
    void scanForDevices() override {}
    StringArray getDeviceNames (bool isInput) const override { return isInput ? names : StringArray(); }
    int getDefaultDeviceIndex (bool isInput) const override { return isInput ? names.size() - 1 : -1; }
    int getIndexOfDevice (AudioIODevice* d, bool) const override { return d != nullptr ? names.indexOf (d->getName()) : -1; }
    bool hasSeparateInputsAndOutputs() const override { return true; }
    AudioIODevice* createDevice (const String&, const String& in) override { return last = new Device (in); }

    const StringArray names;
    static inline Device* last = nullptr;
};

struct LiveInputTests : UnitTest
{
    LiveInputTests() : UnitTest ("Live input") {}

    struct Heard { float peak; int turns; };
    /** Two seconds of it, read in blocks of another size. How often it rises through zero in the last one is its pitch. */
    static std::pair<Heard, Heard> hear (LiveInput& input, double rate)
    {
        std::vector<float> l, r;
        std::array<float, 512> a, b;
        double played = 0;
        while ((double) l.size() < rate * 2)
        {
            for (; played * rate <= (double) l.size() + 1000; played += 441 / Hum::last->getCurrentSampleRate()) Hum::last->play();
            input.sound.read (a.data(), b.data(), 512);
            l.insert (l.end(), a.begin(), a.end());
            r.insert (r.end(), b.begin(), b.end());
        }
        const auto measure = [rate] (const std::vector<float>& v)
        {
            Heard h { 0, 0 };
            for (size_t i = v.size() - (size_t) rate; i < v.size(); ++i) { h.peak = jmax (h.peak, std::abs (v[i])); h.turns += v[i - 1] < 0 && v[i] >= 0; }
            return h;
        };
        return { measure (l), measure (r) };
    }

    void runTest() override
    {
        const ScopedJuceInitialiser_GUI messages;
        LiveInput input (std::make_unique<Hum> (StringArray { "Webcam", "Mixer" }));

        beginTest ("opens the usual input, or the one that was chosen");
        expect (input.getNames() == StringArray { "Mixer", "Webcam" }, input.getNames().joinIntoString (", "));
        expect (! input.isActive() && input.getName().isEmpty());
        input.start ({}, 48000);
        expect (input.isActive() && input.getProblem().isEmpty(), input.getProblem());
        expectEquals (input.getName(), String ("Mixer"));

        beginTest ("keeps the pitch when the input has another sample rate");
        const auto two = hear (input, 48000);
        expectWithinAbsoluteError (two.first.turns, 1000, 3);
        expectWithinAbsoluteError (two.second.turns, 500, 3);
        expectWithinAbsoluteError (two.first.peak, 0.5f, 0.02f);
        expectWithinAbsoluteError (two.second.peak, 0.25f, 0.02f);

        beginTest ("hears a single microphone on both sides");
        input.start ("Webcam", 48000);
        expectEquals (input.getName(), String ("Webcam"));
        const auto one = hear (input, 48000);
        expect (one.first.turns == one.second.turns && exactlyEqual (one.first.peak, one.second.peak), String (one.first.turns) + " / " + String (one.second.turns));
        expectWithinAbsoluteError (one.first.turns, 1000, 1);

        beginTest ("closes, and says when there is nothing to open");
        input.stop();
        expect (! input.isActive());
        input.start ("Pulled out", 48000);
        expectEquals (input.getName(), String ("Mixer"));
        LiveInput none (std::make_unique<Hum> (StringArray()));
        none.start ({}, 48000);
        expect (! none.isActive() && none.getProblem().isNotEmpty());
        input.start ({}, 48000, false);
        expect (! input.isActive() && input.getProblem().contains ("Privacy"), "macOS said no");
    }
};

struct ServerTests : UnitTest
{
    ServerTests() : UnitTest ("Server") {}
    void runTest() override
    {
        beginTest ("sends files whole or in pieces, and only to its own page");
        TemporaryFile clip (".mp4");
        clip.getFile().replaceWithText ("0123456789abcdef");
        LocalServer server;
        expect (server.start ([&] (const LocalServer::Request&) { return LocalServer::Response { 200, "video/mp4", {}, clip.getFile() }; }, [] (std::vector<char>) { return false; }));
        const auto url = server.getUrl ({});
        const int port = url.fromFirstOccurrenceOf ("127.0.0.1:", false, false).getIntValue();
        const auto token = url.fromFirstOccurrenceOf ("token=", false, false);
        const auto ask = [&] (const String& path, const String& range)
        {
            StreamingSocket socket;
            expect (socket.connect ("127.0.0.1", port));
            const auto text = "GET " + path + " HTTP/1.1\r\n" + (range.isEmpty() ? String() : "Range: " + range + "\r\n") + "\r\n";
            socket.write (text.toRawUTF8(), (int) text.getNumBytesAsUTF8());
            String answer;
            char data[512];
            while (socket.waitUntilReady (true, 400) == 1) { const int n = socket.read (data, sizeof (data), false); if (n <= 0) break; answer << String::fromUTF8 (data, n); }
            return answer;
        };
        const auto path = "/api/media?id=x&token=" + token;
        const auto whole = ask (path, {}), piece = ask (path, "bytes=4-7"), rest = ask (path, "bytes=12-"), last = ask (path, "bytes=-3"), beyond = ask (path, "bytes=40-");
        expect (whole.startsWith ("HTTP/1.1 200") && whole.endsWith ("0123456789abcdef"), whole);
        expect (piece.startsWith ("HTTP/1.1 206") && piece.contains ("Content-Range: bytes 4-7/16") && piece.endsWith ("\r\n\r\n4567"), piece);
        expect (rest.endsWith ("\r\n\r\ncdef") && last.endsWith ("\r\n\r\ndef"), rest + last);
        expect (beyond.startsWith ("HTTP/1.1 416"), beyond);
        expect (ask ("/api/media?id=x", {}).startsWith ("HTTP/1.1 403") && ask ("/api/document?token=" + token, {}).startsWith ("HTTP/1.1 403"), "strangers get nothing");
        server.stop();

        beginTest ("takes a file in pieces through a socket");
        LocalServer other;
        String from, content;
        expect (other.start ([] (const LocalServer::Request&) { return LocalServer::Response::text (200, "{}"); }, [] (std::vector<char>) { return false; },
                             [&] (const String& id, const std::vector<char>& data) { from = id; content << String::fromUTF8 (data.data(), (int) data.size()); return content.length() < 9; }));
        const auto address = other.getUrl ({});
        const auto shake = [&] (StreamingSocket& socket, const String& key)
        {
            expect (socket.connect ("127.0.0.1", address.fromFirstOccurrenceOf ("127.0.0.1:", false, false).getIntValue()));
            const auto text = "GET /api/upload?id=abc1&token=" + key + " HTTP/1.1\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n";
            socket.write (text.toRawUTF8(), (int) text.getNumBytesAsUTF8());
            char data[512];
            const int n = socket.waitUntilReady (true, 1000) == 1 ? socket.read (data, sizeof (data), false) : 0;
            return String::fromUTF8 (data, n);
        };
        StreamingSocket sender, stranger;
        expect (shake (sender, address.fromFirstOccurrenceOf ("token=", false, false)).contains ("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="));       // the example of RFC 6455
        const auto post = [&] (const char* four)
        {
            const uint8 mask[] { 1, 2, 3, 4 };
            uint8 frame[] { 0x82, 0x84, mask[0], mask[1], mask[2], mask[3], 0, 0, 0, 0 }, reply[3] {};
            for (int i = 0; i < 4; ++i) frame[6 + i] = (uint8) four[i] ^ mask[i];
            sender.write (frame, sizeof (frame));
            return sender.read (reply, 3, true) == 3 ? (int) reply[2] : -1;
        };
        expectEquals (post ("abcd"), 1);
        expectEquals (post ("efgh"), 1);
        expectEquals (post ("ijkl"), 0);
        expectEquals (from + " " + content, String ("abc1 abcdefghijkl"));
        expect (! shake (stranger, "wrong").contains ("101"));
        sender.close();
        stranger.close();
        other.stop();
    }
};

static AnalyzerTests analyzerTests;
static PartsTests partsTests;
static LiveInputTests liveInputTests;
static ServerTests serverTests;
struct TrackPlayerTests : UnitTest
{
    TrackPlayerTests() : UnitTest ("Song player") {}

    void runTest() override
    {
        const ScopedJuceInitialiser_GUI messages;
        const TemporaryFile file (".wav");
        {
            AudioBuffer<float> tone (2, 48000 * 3);         // at its loudest wherever a block of 480 ends
            for (int i = 0; i < tone.getNumSamples(); ++i)
                for (int c = 0; c < 2; ++c) tone.setSample (c, i, 0.5f * std::cos (MathConstants<float>::twoPi * 200.0f * (float) (i % 480) / 48000.0f));
            std::unique_ptr<OutputStream> stream (file.getFile().createOutputStream());
            const auto writer = WavAudioFormat().createWriterFor (stream, AudioFormatWriterOptions().withSampleRate (48000).withNumChannels (2).withBitsPerSample (16));
            writer->writeFromAudioSampleBuffer (tone, 0, tone.getNumSamples());
        }
        TrackPlayer player;
        player.prepare (480, 48000);
        player.load (file.getFile(), {});
        for (int i = 0; i < 500 && ! player.isLoaded(); ++i) MessageManager::getInstance()->runDispatchLoopUntil (10);

        beginTest ("pauses at once, and fades out instead of breaking off");
        std::atomic<bool> on { true };
        std::vector<float> heard;
        std::thread card ([&]
        {
            for (AudioBuffer<float> block (2, 480); on; Thread::sleep (10))
            {
                block.clear();
                player.addTo (block);
                heard.insert (heard.end(), block.getReadPointer (0), block.getReadPointer (0) + 480);
            }
        });
        player.togglePlay();
        Thread::sleep (400);
        expect (player.isPlaying());
        const auto from = Time::getMillisecondCounterHiRes();
        player.togglePlay();
        const auto took = Time::getMillisecondCounterHiRes() - from;
        expect (! player.isPlaying());
        expectLessThan (took, 300.0);
        Thread::sleep (60);
        on = false;
        card.join();

        auto end = heard.size();
        while (end > 0 && std::abs (heard[end - 1]) < 0.0005f) --end;
        float step = 0;
        for (size_t i = jmax ((size_t) 1, end - jmin (end, (size_t) 1000)); i < jmin (end + 1, heard.size()); ++i) step = jmax (step, std::abs (heard[i] - heard[i - 1]));
        expect (end > 2000, "the song was heard");
        expectLessThan (step, 0.03f);

        beginTest ("the last of several songs counts");
        for (const auto* title : { "one", "two", "three" }) player.load (file.getFile(), {}, title);
        for (int i = 0; i < 500 && player.getTitle() != "three"; ++i) MessageManager::getInstance()->runDispatchLoopUntil (10);
        expectEquals (player.getTitle(), String ("three"));

        beginTest ("a file that is no song is named in a plain sentence, and the open song stays");
        const TemporaryFile other (".mp3");
        other.getFile().replaceWithText ("This is no song.");
        player.load (other.getFile(), {});
        const auto said = [&] { return player.toVar()["error"].toString(); };
        for (int i = 0; i < 2000 && said().isEmpty(); ++i) MessageManager::getInstance()->runDispatchLoopUntil (10);
        expect (said().endsWithChar ('.') && ! said().containsAnyOf ("\\/[\n"), said());
        expectEquals (player.getTitle(), String ("three"));
    }
};

static TrackPlayerTests trackPlayerTests;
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
