#include "PluginProcessor.h"
#include "AppWindow.h"
#include <juce_cryptography/juce_cryptography.h>
#include "OutputWindow.h"
#include "SongMap.h"
#include "PluginEditor.h"
#include <BinaryData.h>

using namespace juce;

static PropertiesFile::Options preferenceOptions()
{
    PropertiesFile::Options o;
    o.applicationName = "Vizual11 Preferences";     // "Vizual11" itself is JUCE's standalone settings file
    o.filenameSuffix = ".settings";
    o.folderName = "Vizual11";
    o.osxLibrarySubFolder = "Application Support";
    return o;
}

/** Presets, media and preferences. Tests name a folder of their own, so that they never touch those of the person at this computer. */
static File dataFolder()
{
    if (const auto own = SystemStats::getEnvironmentVariable ("VIZUAL11_DATA", {}); File::isAbsolutePath (own)) return File (own);
    return File::getSpecialLocation (File::userApplicationDataDirectory)
       #if JUCE_MAC
        .getChildFile ("Application Support")
       #endif
        .getChildFile ("Vizual11");
}

/** The app has no input of its own. It would open a microphone at every start; LiveInput does that when somebody asks for it. */
AudioProcessor::BusesProperties VizualProcessor::buses()
{
    const auto out = BusesProperties().withOutput ("Output", AudioChannelSet::stereo());
    return PluginHostType::getPluginLoadedAs() == wrapperType_Standalone ? out : out.withInput ("Input", AudioChannelSet::stereo());
}

VizualProcessor::VizualProcessor()
    : AudioProcessor (buses()),
      apvts (*this, nullptr, "Vizual11", createLayout()),
      parts (dataFolder()),
      preferences (dataFolder().getChildFile ("Vizual11 Preferences.settings"), preferenceOptions()),
      uploadDir (File::getSpecialLocation (File::tempDirectory).getChildFile ("Vizual11").getChildFile (Uuid().toString()))
{
    size_t i = 0;
    for (auto* id : { "attack", "release", "kickSens", "eqLow", "eqHigh", "gainSub", "gainLowMid", "gainHighMid", "gainHigh", "inputGain" })
        analysisParams[i++] = apvts.getRawParameterValue (id);

    analysis.settingsSource = [this] { return analyzerSettings(); };
    track.onChange = [this] { ++trackRevision; };
    input.onChange = [this] { ++listeningRevision; };
    server.start ([this] (const LocalServer::Request& r) { return handle (r); },
                  [this] (std::vector<char> message)
                  {
                      // A video frame: session and index as little-endian int32, then its pixels.
                      if (message.size() < 8) return false;
                      const int session = (int) ByteOrder::littleEndianInt (message.data()), index = (int) ByteOrder::littleEndianInt (message.data() + 4);
                      message.erase (message.begin(), message.begin() + 8);
                      if (session == -2) return spout.push (index & 0xffff, (index >> 16) & 0xffff, message);
                      return exporter.pushFrame (session, index, std::move (message));
                  },
                  [this] (const String& id, const std::vector<char>& piece)
                  {
                      const auto file = uploaded (id);
                      if (file == File() || ! file.getParentDirectory().createDirectory()) return false;
                      FileOutputStream out (file);
                      return out.openedOk() && out.getPosition() + (int64) piece.size() <= (int64) 4096 << 20 && out.write (piece.data(), piece.size());
                  });
}

VizualProcessor::~VizualProcessor()
{
    closing = true;
    warmUpPool.removeAllJobs (true, 10000);
    output.reset();
    analysis.stop();
    exporter.cancel();      // also releases a connection thread blocked in pushFrame()
    server.stop();
    uploadDir.deleteRecursively();
}

AudioProcessorValueTreeState::ParameterLayout VizualProcessor::createLayout()
{
    AudioProcessorValueTreeState::ParameterLayout layout;
    const auto table = JSON::parse (String::fromUTF8 (BinaryData::params_json, BinaryData::params_jsonSize));
    jassert (table.isArray());

    for (auto& p : *table.getArray())
    {
        const ParameterID id (p["id"].toString(), p.hasProperty ("since") ? (int) p["since"] : 1);
        const auto name = p["name"].toString(), type = p["type"].toString();
        if (type == "choice")
        {
            StringArray options;
            for (auto& o : *p["options"].getArray()) options.add (o.toString());
            layout.add (std::make_unique<AudioParameterChoice> (id, name, options, (int) p["default"]));
        }
        else if (type == "int")
            layout.add (std::make_unique<AudioParameterInt> (id, name, (int) p["min"], (int) p["max"], (int) p["default"]));
        else
        {
            NormalisableRange<float> range ((float) p["min"], (float) p["max"]);
            if (p.hasProperty ("centre")) range.setSkewForCentre ((float) p["centre"]);
            layout.add (std::make_unique<AudioParameterFloat> (id, name, range, (float) p["default"],
                                                               AudioParameterFloatAttributes().withLabel (p["unit"].toString())));
        }
    }
    return layout;
}

bool VizualProcessor::isBusesLayoutSupported (const BusesLayout& l) const
{
    const auto in = l.getMainInputChannelSet(), out = l.getMainOutputChannelSet();
    return (in == out || (isStandalone() && in.isDisabled())) && (out == AudioChannelSet::stereo() || out == AudioChannelSet::mono());
}

void VizualProcessor::prepareToPlay (double newRate, int newBlockSize)
{
    exporter.prepare (newRate);
    analysis.start (newRate);
    parts.prepare (newRate);
    if (isStandalone())
    {
        track.prepare (newBlockSize, newRate);
        heard.setSize (2, newBlockSize);
        if (elsewhere != nullptr && ! approximatelyEqual (newRate, listeningRate))
            MessageManager::callAsync ([weak = WeakReference<VizualProcessor> (this)] { if (weak != nullptr) weak->listenTo (weak->listensTo, weak->input.getName()); });
    }
}

void VizualProcessor::processBlock (AudioBuffer<float>& buffer, MidiBuffer& midi)
{
    const int n = buffer.getNumSamples();

    for (const auto m : midi)
        if (m.numBytes >= 2 && m.numBytes <= 3)
            midiFifo.write (1).forEach ([&] (int i) { midiEvents[(size_t) i] = { m.data[0], m.data[1], m.numBytes > 2 ? m.data[2] : (uint8) 0 }; });

    bool playing = true;
    if (auto* head = getPlayHead(); head != nullptr && ! isStandalone())
        if (const auto p = head->getPosition())
        {
            playing = p->getIsPlaying();
            if (const auto bpm = p->getBpm()) transport.bpm = *bpm;
            if (const auto ppq = p->getPpqPosition()) transport.beat = *ppq;
            if (const auto seconds = p->getTimeInSeconds()) transport.seconds = *seconds;
            transport.playing = playing;
            transport.known = true;
        }

    if (n == 0 || buffer.getNumChannels() == 0) return;

    if (isStandalone()) { buffer.clear(); track.addTo (buffer); }

    // Read only: whatever came in goes out bit for bit.
    const auto* l = buffer.getReadPointer (0);
    const auto* r = buffer.getReadPointer (buffer.getNumChannels() > 1 ? 1 : 0);
    if (auto* other = elsewhere.load(); other != nullptr && ! track.isPlaying() && n <= heard.getNumSamples())
    {
        other->read (heard.getWritePointer (0), heard.getWritePointer (1), n);       // never sent to the output: that would feed back
        l = heard.getReadPointer (0);
        r = heard.getReadPointer (1);
    }
    analysis.push (l, r, n);
    parts.push (l, r, n);
    exporter.pushAudio (l, r, n, playing);
}

AnalyzerSettings VizualProcessor::analyzerSettings() const
{
    const auto v = [this] (size_t i) { return analysisParams[i]->load (std::memory_order_relaxed); };
    return { v (0), v (1), v (2), v (3), v (4), { v (5), v (6), v (7), v (8) }, Decibels::decibelsToGain (v (9)) };
}

ExportSettings VizualProcessor::exportSettings (const var& r)
{
    ExportSettings s;
    s.width = r["width"]; s.height = r["height"]; s.fps = r["fps"];
    s.encoder = r["encoder"].toString();
    s.start = r["start"]; s.length = r["length"]; s.lead = r["lead"];
    s.sound = ! (bool) r["silent"];
    s.suffix = File::createLegalFileName (r["suffix"].toString()).substring (0, 60);
    const auto kind = r["kind"].toString();
    s.kind = kind == "gif" ? ExportSettings::Kind::gif : kind == "overlay" ? ExportSettings::Kind::overlay : ExportSettings::Kind::mp4;
    s.outputDir = File (preferences.getValue ("outputDir", File::getSpecialLocation (File::userMoviesDirectory).getChildFile ("Vizual11").getFullPathName()));
    if (const auto p = preferences.getValue ("ffmpeg"); p.isNotEmpty()) s.ffmpegOverride = File (p);
    return s;
}

//==============================================================================
String VizualProcessor::getDocument() const { const ScopedLock l (documentLock); return document; }

void VizualProcessor::setDocument (const String& json)
{
    { const ScopedLock l (documentLock); document = json; }
    ++documentRevision;
}

void VizualProcessor::getStateInformation (MemoryBlock& dest)
{
    auto state = apvts.copyState();
    state.setProperty ("document", getDocument(), nullptr);
    state.setProperty ("editorWidth", editorWidth, nullptr);
    state.setProperty ("editorHeight", editorHeight, nullptr);
    state.setProperty ("tells", parts.getSending(), nullptr);
    MemoryOutputStream stream (dest, false);
    state.writeToStream (stream);
}

void VizualProcessor::setStateInformation (const void* data, int size)
{
    auto state = ValueTree::readFromData (data, (size_t) size);
    if (! state.hasType (apvts.state.getType())) return;
    setDocument (state["document"].toString());
    editorWidth = state.getProperty ("editorWidth", editorWidth);
    editorHeight = state.getProperty ("editorHeight", editorHeight);
    parts.setSending (state.getProperty ("tells", -1));
    state.removeProperty ("document", nullptr);     // kept once, outside the parameter tree
    apvts.replaceState (state);
}

void VizualProcessor::listenTo (const String& what, const String& name)
{
    if (! isStandalone()) return;
    const int wish = ++listeningWish;
    if (what != "input") return switchTo (what, name, true);
    LiveInput::ask ([weak = WeakReference<VizualProcessor> (this), wish, what, name] (bool allowed)
    {
        if (weak != nullptr && weak->listeningWish == wish) weak->switchTo (what, name, allowed);     // unless somebody chose anew meanwhile
    });
}

void VizualProcessor::switchTo (const String& what, const String& name, bool allowed)
{
    { const ScopedLock l (getCallbackLock()); elsewhere = nullptr; }        // from here on nobody reads
    computer.stop();
    input.stop();
    listeningRate = getSampleRate() > 0 ? getSampleRate() : 48000.0;
    listensTo.clear();
    if (what == "computer" && ComputerAudio::isSupported)
    {
        computer.start (listeningRate);
        elsewhere = &computer.sound;
        listensTo = what;
    }
    else if (what == "input")
    {
        input.start (name, listeningRate, allowed);
        if (input.isActive()) { elsewhere = &input.sound; listensTo = what; }
    }
    preferences.setValue ("listensTo", listensTo);
    if (input.isActive()) preferences.setValue ("input", input.getName());
    ++listeningRevision;
}

void VizualProcessor::restoreListening()
{
    if (! isStandalone() || std::exchange (listeningRestored, true)) return;
    if (const auto used = appwindow::settle(); used.isNotEmpty()) listenTo ("input", used);
    else if (const auto last = preferences.getValue ("listensTo"); last.isNotEmpty()) listenTo (last, preferences.getValue ("input"));
}

var VizualProcessor::getListening()
{
    auto* o = new DynamicObject();
    o->setProperty ("to", listensTo);
    o->setProperty ("problem", input.getProblem());
    if (listensTo == "input") { o->setProperty ("name", input.getName()); o->setProperty ("names", input.getNames()); }
    return o;
}

/** A file that came in pieces, by the id its sender chose. */
File VizualProcessor::uploaded (const String& id) const
{
    return id.isNotEmpty() && id.length() < 64 && id.containsOnly ("0123456789abcdefghijklmnopqrstuvwxyz") ? uploadDir.getChildFile (id + ".part") : File();
}

/** Stores what came with a request: a file that was sent before it, or its own body. */
bool VizualProcessor::saveBody (const LocalServer::Request& r, const File& file) const
{
    if (r.query["upload"].isNotEmpty()) return uploaded (r.query["upload"]).existsAsFile() && uploaded (r.query["upload"]).moveFileTo (file);
    FileOutputStream out (file);
    HeapBlock<char> chunk (1 << 18);
    for (auto left = r.contentLength; left > 0;)
    {
        const int n = (int) jmin (left, (int64) 1 << 18);
        if (! out.openedOk() || ! r.read (chunk, n) || ! out.write (chunk, (size_t) n)) return false;
        left -= n;
    }
    return out.openedOk() && out.getStatus().wasOk();
}

/** What songmap::listen() hears in the loaded song. Both windows ask for it, so it is kept. */
MemoryBlock VizualProcessor::listenToSong()
{
    const ScopedLock hold (heardLock);
    const auto file = track.getDecoded();
    const auto name = file.getFullPathName() + String (file.getLastModificationTime().toMilliseconds());
    if (name == heardFile) return heardSong;
    AudioFormatManager formats;
    formats.registerBasicFormats();
    const std::unique_ptr<AudioFormatReader> reader (formats.createReaderFor (file));
    if (reader == nullptr) return {};
    auto described = songmap::listen (*reader, [this] { return closing.load(); });
    if (closing) return {};
    heardFile = name;
    heardSong = described;
    return described;
}

/** One instrument on its own, heard from start to end. The result is kept beside the recording. */
MemoryBlock VizualProcessor::listenToPart (const File& recording, int part)
{
    const auto kept = recording.getSiblingFile (recording.getFileName() + "." + String (part) + ".heard");
    MemoryBlock described;
    if (kept.existsAsFile() && kept.loadFileAsData (described)) return described;
    AudioFormatManager formats;
    formats.registerBasicFormats();
    const auto stop = [this] { return closing.load(); };
    TemporaryFile decoded (".wav");
    std::unique_ptr<AudioFormatReader> reader (formats.createReaderFor (recording));
    if (reader == nullptr)
    {
        const auto exe = ffmpeg::locate (exportSettings ({}).ffmpegOverride);
        String error;
        if (exe == File() || ! ffmpeg::run (exe, { "-i", recording.getFullPathName(), "-map", "0:a:0", "-ac", "2", "-c:a", "pcm_s16le", decoded.getFile().getFullPathName() }, error, stop)) return {};
        reader.reset (formats.createReaderFor (decoded.getFile()));
        if (reader == nullptr) return {};
    }
    described = Parts::listen (*reader, part, stop);
    if (! described.isEmpty()) kept.replaceWithData (described.getData(), described.getSize());
    return described;
}

LocalServer::Response VizualProcessor::handle (const LocalServer::Request& r)
{
    using R = LocalServer::Response;
    const auto asset = [] (const char* data, int size, const char* type) { return R { 200, type, MemoryBlock (data, (size_t) size), {} }; };
    const auto mediaFolder = dataFolder().getChildFile ("media");
    const auto stored = [&] (const String& id) { return id.isNotEmpty() && id.containsOnly ("0123456789abcdefghijklmnopqrstuvwxyz.") ? mediaFolder.getChildFile (id) : File(); };

    if (r.path == "/")        return asset (BinaryData::index_html, BinaryData::index_htmlSize, "text/html; charset=utf-8");
    if (r.path == "/app.js")  return asset (BinaryData::app_js, BinaryData::app_jsSize, "text/javascript; charset=utf-8");
    if (r.path == "/app.css") return asset (BinaryData::app_css, BinaryData::app_cssSize, "text/css; charset=utf-8");

    if (r.path == "/api/document")
    {
        if (r.method == "GET") return R::text (200, getDocument().isEmpty() ? String ("null") : getDocument());
        const auto data = r.readAll();
        const auto json = String::fromUTF8 (data.data(), (int) data.size());
        if (! JSON::parse (json).isObject()) return R::text (400, "{}");
        setDocument (json);
        MessageManager::callAsync ([weak = WeakReference<VizualProcessor> (this)]
        {
            if (weak != nullptr) weak->updateHostDisplay (ChangeDetails().withNonParameterStateChanged (true));
        });
        return R::text (200, "{}");
    }

    if (r.path == "/api/features")
    {
        const auto f = exporter.getFeatures();
        if (f == nullptr) return R::text (409, "{}");
        return { 200, "application/octet-stream", MemoryBlock (f->data(), f->size() * sizeof (float)), {} };
    }

    if (r.path == "/api/analysis")      // the whole song at once, for its beats and parts
    {
        auto described = listenToSong();
        if (described.isEmpty()) return R::text (409, "{}");
        return { 200, "application/octet-stream", std::move (described), {} };
    }

    if (r.path == "/api/part")          // one instrument of the song, from a recording of its own
    {
        const auto file = stored (r.query["id"]);
        auto described = file.existsAsFile() ? listenToPart (file, r.query["part"].getIntValue()) : MemoryBlock();
        if (described.isEmpty()) return R::text (409, "{}");
        return { 200, "application/octet-stream", std::move (described), {} };
    }

    if (r.path == "/api/fonts")         // the names of all fonts on this computer
    {
        struct Names { StringArray list; WaitableEvent ready; };
        const auto names = std::make_shared<Names>();
        MessageManager::callAsync ([names] { names->list = Font::findAllTypefaceNames(); names->ready.signal(); });
        bool done = false;
        for (int i = 0; i < 100 && ! done && ! closing; ++i) done = names->ready.wait (50);
        return done ? R::text (200, JSON::toString (var (names->list), true)) : R::text (503, "[]");
    }

    if (r.path == "/api/media")
    {
        const auto& folder = mediaFolder;
        if (r.method == "GET")
        {
            const auto file = stored (r.query["id"]);
            if (! file.existsAsFile()) return R::text (404, "{}");
            const auto type = file.hasFileExtension ("mp4;m4v") ? "video/mp4" : file.hasFileExtension ("mov") ? "video/quicktime" : file.hasFileExtension ("webm") ? "video/webm" : "application/octet-stream";
            return { 200, type, {}, file };
        }
        // Named after its content, so the same file is only kept once.
        const auto temporary = folder.getChildFile (Uuid().toString() + ".tmp");
        if (! folder.createDirectory() || ! saveBody (r, temporary)) { temporary.deleteFile(); return R::text (500, "{}"); }
        const auto extension = r.query["name"].fromLastOccurrenceOf (".", false, false).toLowerCase().retainCharacters ("0123456789abcdefghijklmnopqrstuvwxyz").substring (0, 8);
        const auto id = MD5 (temporary).toHexString() + "." + extension;
        const auto file = folder.getChildFile (id);
        if (file.existsAsFile()) temporary.deleteFile();
        else if (! temporary.moveFileTo (file)) { temporary.deleteFile(); return R::text (500, "{}"); }
        return R::text (200, "{\"id\":\"" + id + "\"}");
    }

    if (r.path == "/api/convert")       // POST begins it, GET asks how far it is, until there is an id
    {
        const auto id = r.query["id"], playable = id.upToFirstOccurrenceOf (".", false, false) + "c.mp4";
        const auto from = stored (id), to = stored (playable);
        if (to.existsAsFile()) return R::text (200, "{\"id\":\"" + playable + "\"}");
        const auto exe = ffmpeg::locate (exportSettings ({}).ffmpegOverride);
        const ScopedLock hold (conversionLock);
        auto& job = conversions[id];
        if (r.method == "POST" && (job == nullptr || job->failed))
        {
            if (! from.existsAsFile() || exe == File()) return R::text (404, "{}");
            for (auto& other : conversions) if (other.second != nullptr) other.second->dropped = true;      // the newest clip is the wanted one
            job = std::make_shared<Conversion>();
            warmUpPool.addJob ([this, job, from, to, exe]
            {
                if (ffmpeg::makePlayable (exe, from, to, job->progress, [this, job] { return closing || job->dropped; })) from.deleteFile();      // our own copy, which nothing could play
                else job->failed = true;
            });
        }
        if (job == nullptr || job->failed) return R::text (409, "{}");
        return R::text (200, "{\"progress\":" + String (job->progress.load(), 3) + "}");
    }

    if (r.path == "/api/library")       // presets, favourites and MIDI assignments, shared by the app and every plugin
    {
        const auto file = dataFolder().getChildFile ("library.json");
        InterProcessLock shared ("Vizual11 library");
        const InterProcessLock::ScopedLockType hold (shared);
        if (r.method == "GET") return R::text (200, file.existsAsFile() ? file.loadFileAsString() : String ("null"));
        const auto data = r.readAll();
        const auto json = String::fromUTF8 (data.data(), (int) data.size());
        const bool ok = JSON::parse (json).isObject() && dataFolder().createDirectory() && file.replaceWithText (json, false, false, "\n");
        return R::text (ok ? 200 : 500, "{}");
    }

    if (r.path == "/api/still" && r.method == "POST")
    {
        const auto folder = exportSettings ({}).outputDir;
        const auto file = folder.getNonexistentChildFile ("Vizual11 " + Time::getCurrentTime().formatted ("%Y-%m-%d %H.%M.%S"), ".png");
        if (! folder.createDirectory() || ! saveBody (r, file)) return R::text (500, "{}");
        return R::text (200, "{\"file\":" + JSON::toString (file.getFullPathName()) + "}");
    }

    if (r.path == "/api/track" && r.method == "POST" && isStandalone())
    {
        if (const auto clip = stored (r.query["media"]); clip.existsAsFile())       // the sound of a clip that is already here
        {
            MessageManager::callAsync ([weak = WeakReference<VizualProcessor> (this), clip, title = r.query["name"]]
            {
                if (weak != nullptr) weak->track.load (clip, weak->exportSettings ({}).ffmpegOverride, title);
            });
            return R::text (200, "{}");
        }
        // Dropped files arrive as bytes, because browsers hide their path. Keep the name for the MP4.
        const auto dir = uploadDir.getChildFile (Uuid().toString());
        const auto file = dir.getChildFile (File::createLegalFileName (r.query["name"]));
        if (! dir.createDirectory() || file == dir) return R::text (500, "{}");
        if (! saveBody (r, file)) return R::text (500, "{}");
        MessageManager::callAsync ([weak = WeakReference<VizualProcessor> (this), file]
        {
            if (weak != nullptr) weak->track.load (file, weak->exportSettings ({}).ffmpegOverride);
        });
        return R::text (200, "{}");
    }

    return R::text (404, "{}");
}

//==============================================================================
void VizualProcessor::warmUpEncoder()
{
    if (warmedUp.exchange (true)) return;
    warmUpPool.addJob ([this, weak = WeakReference<VizualProcessor> (this), exe = ffmpeg::locate (exportSettings ({}).ffmpegOverride)]
    {
        const auto files = VideoExporter::recoverTakes (exe, [this] { return closing.load(); });
        if (! files.isEmpty()) MessageManager::callAsync ([weak, file = files.getLast().getFullPathName()] { if (weak != nullptr) weak->recovered = file; });
    });
    warmUpPool.addJob ([this, exe = ffmpeg::locate (exportSettings ({}).ffmpegOverride)]
    {
        if (exe != File()) ffmpeg::chooseEncoder (exe, "auto", [this] { return closing.load(); });
    });
}

void VizualProcessor::toggleOutputWindow()
{
    if (output != nullptr) output.reset();
    else output = std::make_unique<OutputWindow> (*this);
    if (isStandalone()) preferences.setValue ("outputOpen", output != nullptr);
}

void VizualProcessor::restoreOutputWindow()
{
    if (isStandalone() && ! std::exchange (outputRestored, true) && output == nullptr && preferences.getBoolValue ("outputOpen")) toggleOutputWindow();
}

void VizualProcessor::closeOutputWindow() { if (output != nullptr) toggleOutputWindow(); }

AudioProcessorEditor* VizualProcessor::createEditor() { return new VizualEditor (*this); }
AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new VizualProcessor(); }
