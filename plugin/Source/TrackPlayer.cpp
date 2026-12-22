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
    if (! transport.isPlaying() || buffer.getNumSamples() > scratch.getNumSamples()) return;
    transport.getNextAudioBlock ({ &scratch, 0, buffer.getNumSamples() });
    for (int ch = 0; ch < jmin (2, buffer.getNumChannels()); ++ch)
        buffer.addFrom (ch, 0, scratch, ch, 0, buffer.getNumSamples());
}

void TrackPlayer::load (const File& file, const File& ffmpegOverride)
{
    if (loading) return;
    loading = true;
    error.clear();
    if (onChange) onChange();

    pool.addJob ([this, file, ffmpegOverride, weak = WeakReference<TrackPlayer> (this)]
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
            else if (! ffmpeg::run (exe, { "-i", file.getFullPathName(), "-map", "0:a:0", "-ac", "2", "-c:a", "pcm_f32le", playable.getFullPathName() }, problem)
                     && problem.isEmpty()) problem = "Could not decode this file.";
        }
        MessageManager::callAsync ([weak, file, playable, problem] { if (weak != nullptr) weak->finishLoading (file, playable, problem); });
    });
}

void TrackPlayer::finishLoading (const File& originalFile, const File& decodedFile, const String& problem)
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
            decoded = decodedFile;
        }
        else error = "Could not open this file.";
    }
    if (onChange) onChange();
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
    o->setProperty ("name", source != nullptr ? original.getFileName() : String());
    o->setProperty ("loading", loading);
    o->setProperty ("error", error);
    o->setProperty ("playing", transport.isPlaying());
    o->setProperty ("position", transport.getCurrentPosition());
    o->setProperty ("length", transport.getLengthInSeconds());
    return o;
}
