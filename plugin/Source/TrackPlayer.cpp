#include "TrackPlayer.h"
#include "FFmpeg.h"

using namespace juce;

TrackPlayer::TrackPlayer()
    : tempDir (File::getSpecialLocation (File::tempDirectory).getChildFile ("Vizual11").getChildFile (Uuid().toString()))
{
    formats.registerBasicFormats();
}

TrackPlayer::~TrackPlayer()
{
    pool.removeAllJobs (true, 30000);
    transport.setSource (nullptr);
    source.reset();
    tempDir.deleteRecursively();
}

void TrackPlayer::prepare (int blockSize, double sampleRate)
{
    scratch.setSize (2, blockSize);
    transport.prepareToPlay (blockSize, sampleRate);
}

void TrackPlayer::addTo (AudioBuffer<float>& buffer)
{
    if (buffer.getNumSamples() > scratch.getNumSamples()) return;
    transport.getNextAudioBlock ({ &scratch, 0, buffer.getNumSamples() });      // after a pause as well: this fades out, and stop() waits for it
    for (int ch = 0; ch < jmin (2, buffer.getNumChannels()); ++ch)
        buffer.addFrom (ch, 0, scratch, ch, 0, buffer.getNumSamples());
}

void TrackPlayer::load (const File& file, const File& ffmpegOverride, const String& title)
{
    if (loading) { next = [this, file, ffmpegOverride, title] { load (file, ffmpegOverride, title); }; return; }
    loading = true;
    error.clear();
    if (onChange) onChange();

    pool.addJob ([this, file, ffmpegOverride, shown = title.isEmpty() ? file.getFileName() : title, weak = WeakReference<TrackPlayer> (this)]
    {
        String problem;
        auto playable = file;
        if (std::unique_ptr<AudioFormatReader> probe (formats.createReaderFor (file)); probe == nullptr)
        {
            // MP3, AAC and friends: let FFmpeg decode them.
            const auto exe = ffmpeg::locate (ffmpegOverride);
            tempDir.createDirectory();
            playable = tempDir.getChildFile (Uuid().toString() + ".wav");
            if (exe == File()) problem = "FFmpeg is needed to open this file type.";
            else if (! ffmpeg::run (exe, { "-i", file.getFullPathName(), "-map", "0:a:0", "-ac", "2", "-c:a", "pcm_f32le", playable.getFullPathName() }, problem))
                problem = problem.containsIgnoreCase ("No space left") ? "There is not enough free space on the disk to open " + shown + "." : shown + " has no sound that can be read.";
        }
        Array<var> shape;
        if (std::unique_ptr<AudioFormatReader> reader (problem.isEmpty() ? formats.createReaderFor (playable) : nullptr); reader != nullptr)
        {
            constexpr int columns = 1200;
            AudioBuffer<float> block (2, 4096);
            for (int c = 0; c < columns; ++c)
            {
                const auto from = reader->lengthInSamples * c / columns, to = reader->lengthInSamples * (c + 1) / columns;
                float peak = 0;
                for (auto p = from; p < to; p += 4096)
                {
                    const int n = (int) jmin ((int64) 4096, to - p);
                    reader->read (&block, 0, n, p, true, true);
                    peak = jmax (peak, block.getMagnitude (0, 0, n));
                }
                shape.add (roundToInt (jmin (1.0f, peak) * 100.0f));
            }
        }
        MessageManager::callAsync ([weak, file, shown, playable, problem, shape] { if (weak != nullptr) weak->finishLoading (file, shown, playable, problem, shape); });
    });
}

void TrackPlayer::finishLoading (const File& originalFile, const String& title, const File& decodedFile, const String& problem, const Array<var>& shape)
{
    loading = false;
    error = problem;
    if (error.isEmpty())
    {
        if (std::unique_ptr<AudioFormatReader> reader (formats.createReaderFor (decodedFile)); reader != nullptr)
        {
            transport.stop();
            transport.setSource (nullptr);
            const auto rate = reader->sampleRate;
            source = std::make_unique<AudioFormatReaderSource> (reader.release(), true);
            if (! readAhead.isThreadRunning()) readAhead.startThread();
            transport.setSource (source.get(), 65536, &readAhead, rate, 2);
            original = originalFile;
            name = title;
            { const ScopedLock hold (fileLock); decoded = decodedFile; }
            peaks = shape;
        }
        else error = title + " could not be opened.";
    }
    if (onChange) onChange();
    if (const auto wish = std::exchange (next, nullptr)) wish();
}

void TrackPlayer::togglePlay()
{
    if (source == nullptr) return;
    if (transport.isPlaying()) transport.stop();
    else
    {
        if (transport.hasStreamFinished() || transport.getCurrentPosition() >= transport.getLengthInSeconds() - 0.05) transport.setPosition (0);
        transport.start();
    }
}

var TrackPlayer::toVar() const
{
    auto* o = new DynamicObject();
    o->setProperty ("name", source != nullptr ? name : String());
    o->setProperty ("loading", loading);
    o->setProperty ("error", error);
    o->setProperty ("playing", transport.isPlaying());
    o->setProperty ("position", transport.getCurrentPosition());
    o->setProperty ("peaks", peaks);
    o->setProperty ("length", transport.getLengthInSeconds());
    return o;
}
