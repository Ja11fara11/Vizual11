#include "VisualView.h"
#include "AppWindow.h"
#include "OutputWindow.h"

#if JUCE_WINDOWS
 #define NOMINMAX
 #define WIN32_LEAN_AND_MEAN
 #include <windows.h>
#endif

using namespace juce;

/** Never navigates away from the plugin's own page. */
class VisualView::Browser : public WebBrowserComponent
{
public:
    using WebBrowserComponent::WebBrowserComponent;
    bool pageAboutToLoad (const String& url) override { return url.startsWith ("http://127.0.0.1:") || url == "about:blank"; }
    void newWindowAttemptingToLoad (const String&) override {}
};

static WebBrowserComponent::Options browserOptions (std::function<void (const var&)> onMessage)
{
   #if JUCE_WINDOWS
    // Chromium stops drawing windows that are covered by others, which would freeze a recording.
    static const bool once = []
    {
        const wchar_t* name = L"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
        String flags ("--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling "
                      "--disable-features=CalculateNativeWinOcclusion "
                      // Laptops: Chromium ignores WebGL's powerPreference on Windows and would pick the slow GPU.
                      "--force_high_performance_gpu");
        const auto existing = SystemStats::getEnvironmentVariable (name, {});
        return SetEnvironmentVariableW (name, (existing + " " + flags).trim().toWideCharPointer()) != 0;
    }();
    ignoreUnused (once);
   #endif

    using O = WebBrowserComponent::Options;
    return O()
       #if JUCE_WINDOWS
        .withBackend (O::Backend::webview2)
        .withWinWebView2Options (O::WinWebView2()
            .withUserDataFolder (File::getSpecialLocation (File::windowsLocalAppData).getChildFile ("Vizual11/WebView2"))
            .withStatusBarDisabled()
            .withBackgroundColour (Colours::black))
       #endif
        .withKeepPageLoadedWhenBrowserIsHidden()
        .withNativeIntegrationEnabled()
        .withEventListener ("ui", [onMessage] (const var& v) { onMessage (v); });
}

VisualView::VisualView (VizualProcessor& p, Role r) : processor (p), role (r)
{
    setOpaque (true);
    const auto options = browserOptions ([this] (const var& v) { handleMessage (v); });
    if (WebBrowserComponent::areOptionsSupported (options))
    {
        browser = std::make_unique<Browser> (options);
        addAndMakeVisible (*browser);
        browser->goToURL (processor.server.getUrl (role == Role::output ? "&role=output" : ""));
        startTimer (4);
    }
}

VisualView::~VisualView()
{
    stopTimer();
    // The page draws the frames, so an export cannot outlive it. A live take is saved, a render is cancelled.
    if (role == Role::editor)
    {
        const auto state = processor.exporter.getStatus().state;
        processor.exporter.stopLive();
        if (state == VideoExporter::State::rendering || state == VideoExporter::State::preparing) processor.exporter.cancel();
    }
}

void VisualView::resized() { if (browser != nullptr) browser->setBounds (getLocalBounds()); }

void VisualView::paint (Graphics& g)
{
    g.fillAll (Colours::black);
    if (browser != nullptr) return;
    g.setColour (Colours::white);
    g.drawFittedText ("Vizual11 needs the Microsoft Edge WebView2 Runtime.\nInstall it from microsoft.com, then reopen this window.",
                      getLocalBounds().reduced (30), Justification::centred, 4);
}

void VisualView::send (DynamicObject* message) { browser->emitEventIfBrowserIsVisible ("msg", var (message)); }

//==============================================================================
void VisualView::timerCallback()
{
    if (! ready) return;

    const auto now = Time::getMillisecondCounterHiRes();
    const auto status = processor.exporter.getStatus();
    const bool recording = role == Role::editor && status.state == VideoExporter::State::recording;
    const int due = recording ? processor.exporter.pollLiveFrame() : -1;

    // While recording, one message per video frame. Otherwise a steady 60 Hz.
    if (due < 0 && now < nextFrameTime) return;
    nextFrameTime = jmax (now, nextFrameTime + 1000.0 / 60.0);

    const auto& f = processor.analysis.latest();
    auto* o = new DynamicObject();
    const auto fine = [] (float v) { return std::round (v * 1000.0) / 1000.0; };
    const auto bytes = [] (const auto& values)
    {
        Array<var> a;
        a.ensureStorageAllocated ((int) values.size());
        for (auto v : values) a.add (roundToInt (v * 255.0f));
        return a;
    };
    Array<var> scalars;
    for (auto b : f.bands) scalars.add (fine (b));
    for (auto v : { f.kick, (float) f.kickCount, f.rms, f.peak, f.correlation, f.width }) scalars.add (fine (v));
    o->setProperty ("a", scalars);
    o->setProperty ("s", bytes (f.spectrum));
    o->setProperty ("w", bytes (f.wave));
    o->setProperty ("d", bytes (f.side));
    if (due >= 0) o->setProperty ("rec", due);
    if (processor.transport.known) o->setProperty ("c", Array<var> { processor.transport.bpm.load(), processor.transport.beat.load(), processor.transport.playing.load(), processor.transport.seconds.load() });
    if (processor.track.isLoaded()) o->setProperty ("t", processor.track.getPosition());
    if (const auto told = processor.parts.read(); told.heard != 0 || sentParts)
    {
        sentParts = told.heard != 0;
        Array<var> q { told.heard };
        for (auto v : told.level) q.add (fine (v));
        for (auto v : told.hits) q.add (v);
        o->setProperty ("q", q);
    }
    if (role == Role::editor)
    {
        Array<var> midi;
        processor.readMidi ([&] (const std::array<uint8, 3>& e) { midi.add (Array<var> { (int) e[0], (int) e[1], (int) e[2] }); });
        if (! midi.isEmpty()) o->setProperty ("m", midi);
    }

    // Parameters: only what changed since the last message, whoever changed it.
    auto& params = processor.getParameters();
    sentParams.resize ((size_t) params.size(), std::numeric_limits<float>::quiet_NaN());
    DynamicObject::Ptr changed;
    for (int i = 0; i < params.size(); ++i)
        if (auto* p = dynamic_cast<RangedAudioParameter*> (params[i]))
        {
            const float v = p->getValue();
            if (exactlyEqual (v, sentParams[(size_t) i])) continue;
            sentParams[(size_t) i] = v;
            if (changed == nullptr) changed = new DynamicObject();
            changed->setProperty (p->getParameterID(), p->convertFrom0to1 (v));
        }
    if (changed != nullptr) o->setProperty ("p", var (changed.get()));
    browser->emitEventIfBrowserIsVisible ("frame", var (o));

    if (const int revision = processor.getDocumentRevision(); revision != sentDocument)
    {
        sentDocument = revision;
        auto* m = new DynamicObject();
        m->setProperty ("type", "document");
        send (m);
    }
    if (processor.spout.isActive() != sentSpout)
    {
        sentSpout = processor.spout.isActive();
        auto* m = new DynamicObject();
        m->setProperty ("type", "spout");
        m->setProperty ("on", sentSpout);
        send (m);
    }
    if (const int revision = processor.listeningRevision; revision != sentListening)
    {
        sentListening = revision;
        auto* m = new DynamicObject();
        m->setProperty ("type", "listening");
        m->setProperty ("listening", processor.getListening());
        send (m);
    }
    if (status.revision != sentStatus) { sentStatus = status.revision; sendExportStatus(); }
    const bool playing = processor.isStandalone() && processor.track.isPlaying();
    if (processor.trackRevision != sentTrack || playing != sentPlaying) { sentTrack = processor.trackRevision; sentPlaying = playing; sendTrack(); }
    if (role == Role::editor)
    {
        if (processor.recovered.isNotEmpty())
        {
            auto* m = new DynamicObject();
            m->setProperty ("type", "recovered");
            m->setProperty ("file", std::exchange (processor.recovered, {}));
            send (m);
        }
        if (processor.isOutputOpen() != sentOutput)
        {
            sentOutput = processor.isOutputOpen();
            auto* m = new DynamicObject();
            m->setProperty ("type", "output");
            m->setProperty ("open", sentOutput);
            send (m);
        }
    }
}

void VisualView::sendHello()
{
    const auto settings = processor.exportSettings ({});
    auto* m = new DynamicObject();
    m->setProperty ("type", "hello");
    m->setProperty ("standalone", processor.isStandalone());
    m->setProperty ("version", VIZUAL11_VERSION);
    m->setProperty ("computerAudio", processor.isStandalone() && ComputerAudio::isSupported);
    m->setProperty ("listening", processor.getListening());
    m->setProperty ("spout", SpoutOutput::isSupported);
    m->setProperty ("tells", processor.parts.getSending());
    m->setProperty ("ffmpeg", ffmpeg::locate (settings.ffmpegOverride).getFullPathName());
    m->setProperty ("outputDir", settings.outputDir.getFullPathName());
    send (m);
}

void VisualView::sendExportStatus()
{
    static constexpr const char* names[] { "idle", "preparing", "recording", "rendering", "finalising" };
    const auto s = processor.exporter.getStatus();
    auto* m = new DynamicObject();
    m->setProperty ("type", "export");
    m->setProperty ("state", names[(int) s.state]);
    m->setProperty ("session", s.session);
    m->setProperty ("width", s.width);
    m->setProperty ("height", s.height);
    m->setProperty ("fps", s.fps);
    m->setProperty ("totalFrames", s.totalFrames);
    m->setProperty ("lead", s.leadFrames);
    m->setProperty ("repeated", s.repeated);
    m->setProperty ("progress", s.progress);
    m->setProperty ("encoder", s.encoder);
    m->setProperty ("error", s.error);
    m->setProperty ("output", s.output == File() ? String() : s.output.getFullPathName());
    send (m);
}

void VisualView::sendTrack()
{
    auto* m = new DynamicObject();
    m->setProperty ("type", "track");
    m->setProperty ("track", processor.track.toVar());
    send (m);
}

void VisualView::choose (const String& title, const String& start, const String& pattern, int chooserFlags, std::function<void (const File&)> done)
{
    chooser = std::make_unique<FileChooser> (title, File (start), pattern);
    chooser->launchAsync (chooserFlags, [done = std::move (done)] (const FileChooser& c) { if (c.getResult() != File()) done (c.getResult()); });
}

void VisualView::handleMessage (const var& m)
{
    const auto type = m["type"].toString();
    using F = FileBrowserComponent;

    if (type == "ready")
    {
        ready = true;
        sentParams.clear();
        sentDocument = processor.getDocumentRevision();     // the page fetches it on start-up
        sentStatus = sentTrack = -1;
        sentListening = processor.listeningRevision;
        sentOutput = sentSpout = false;
        sendHello();
        if (role == Role::editor)
        {
            processor.warmUpEncoder();
            MessageManager::callAsync ([weak = WeakReference<VizualProcessor> (&processor)] { if (weak != nullptr) { weak->restoreListening(); weak->restoreOutputWindow(); } });
        }
    }
    else if (type == "params")     // many at once: a preset, or automation
    {
        if (auto* all = m["values"].getDynamicObject())
            for (auto& v : all->getProperties())
                if (auto* p = processor.apvts.getParameter (v.name.toString())) p->setValueNotifyingHost (p->convertTo0to1 ((float) v.value));
    }
    else if (type == "param" || type == "gesture")
    {
        auto* p = processor.apvts.getParameter (m["id"].toString());
        if (p == nullptr) return;
        if (type == "param")       p->setValueNotifyingHost (p->convertTo0to1 ((float) m["value"]));
        else if ((bool) m["down"]) p->beginChangeGesture();
        else                       p->endChangeGesture();
    }
    else if (type == "record")
    {
        if (processor.exporter.isBusy()) processor.exporter.stopLive();
        else processor.exporter.startLive (processor.exportSettings (m), (bool) m["withHost"] && ! processor.isStandalone());
    }
    else if (type == "render" && processor.isStandalone() && processor.track.isLoaded())
    {
        processor.track.stop();
        auto settings = processor.exportSettings (m);
        settings.title = File::createLegalFileName (processor.track.getTitle().upToLastOccurrenceOf (".", false, false));
        processor.exporter.startOffline (settings, processor.track.getDecoded(), processor.track.getOriginal(), processor.analyzerSettings());
    }
    else if (type == "cancel")       processor.exporter.cancel();
    else if (type == "toggleOutput") processor.toggleOutputWindow();
    else if (type == "seek")         processor.track.seek ((double) m["to"]);
    else if (type == "listenTo")     processor.listenTo (m["to"].toString(), m["name"].toString());
    else if (type == "soundSettings") appwindow::showSoundSettings();
    else if (type == "spout")        processor.spout.setActive ((bool) m["on"]);
    else if (type == "tells")        { processor.parts.setSending ((int) m["part"]); processor.updateHostDisplay (AudioProcessorListener::ChangeDetails().withNonParameterStateChanged (true)); }
    else if (type == "fullscreen" && processor.isStandalone())
    {
        auto& desktop = Desktop::getInstance();
        desktop.setKioskModeComponent (desktop.getKioskModeComponent() == nullptr ? getTopLevelComponent() : nullptr, false);
    }
    else if (type == "play")         processor.track.togglePlay();
    else if (type == "openTrack" && processor.isStandalone())
        choose ("Open a song", {}, "*.wav;*.mp3;*.flac;*.aif;*.aiff;*.m4a;*.ogg", F::openMode | F::canSelectFiles,
                [this] (const File& f) { processor.track.load (f, processor.exportSettings ({}).ffmpegOverride); });
    else if (type == "chooseOutputDir")
        choose ("Save videos to", processor.exportSettings ({}).outputDir.getFullPathName(), {}, F::openMode | F::canSelectDirectories,
                [this] (const File& f) { processor.preferences.setValue ("outputDir", f.getFullPathName()); processor.preferences.saveIfNeeded(); sendHello(); });
    else if (type == "chooseFFmpeg")
        choose ("Locate the FFmpeg program", {}, {}, F::openMode | F::canSelectFiles,
                [this] (const File& f) { processor.preferences.setValue ("ffmpeg", f.getFullPathName()); processor.preferences.saveIfNeeded(); sendHello(); });
    else if (type == "downloadPage") URL ("https://github.com/Ja11fara11/Vizual11/releases/latest").launchInDefaultBrowser();
    else if (type == "reveal")
    {
        if (const auto f = processor.exporter.getStatus().output; f.existsAsFile()) f.revealToUser();
    }
    else if (type == "savePreset")
        choose ("Save preset", File::getSpecialLocation (File::userDocumentsDirectory).getChildFile ("Vizual11").getChildFile (File::createLegalFileName (m["name"].toString()) + ".json").getFullPathName(), "*.json",
                F::saveMode | F::canSelectFiles | F::warnAboutOverwriting,
                [json = m["json"].toString()] (const File& f) { f.getParentDirectory().createDirectory(); f.withFileExtension ("json").replaceWithText (json); });
    else if (type == "loadPreset")
        choose ("Load preset", File::getSpecialLocation (File::userDocumentsDirectory).getChildFile ("Vizual11").getFullPathName(), "*.json", F::openMode | F::canSelectFiles,
                [this] (const File& f)
                {
                    auto* o = new DynamicObject();
                    o->setProperty ("type", "preset");
                    o->setProperty ("json", f.loadFileAsString());
                    send (o);
                });
    else if (type == "hostKey" && ! processor.isStandalone())
        forwardKeyToHost ((int) m["code"], (bool) m["down"]);
    else if (role == Role::output)
    {
        auto* window = getTopLevelComponent();
        if (type == "windowGrab") { dragStart = Desktop::getMousePosition(); dragBounds = window->getBounds(); }
        else if (type == "windowDrag")
        {
            const auto d = Desktop::getMousePosition() - dragStart;
            window->setBounds ((bool) m["resize"] ? dragBounds.withSize (jmax (160, dragBounds.getWidth() + d.x), jmax (90, dragBounds.getHeight() + d.y))
                                                  : dragBounds + d);
        }
        else if (type == "windowFill")  { if (auto* w = dynamic_cast<OutputWindow*> (window)) w->toggleFill(); }
        // Deleting the window from inside its own callback would free this object while it runs.
        else if (type == "windowClose") MessageManager::callAsync ([weak = WeakReference<VizualProcessor> (&processor)] { if (weak != nullptr) weak->closeOutputWindow(); });
    }
}

void VisualView::forwardKeyToHost (int keyCode, bool isDown)
{
   #if JUCE_WINDOWS
    // A focused WebView2 swallows every key. Hand unused ones to the DAW so space and musical typing keep working.
    // (On macOS WebKit passes unused keys up the responder chain by itself.)
    if (auto* peer = getPeer(); peer != nullptr && keyCode > 0 && keyCode < 256)
    {
        HWND root = GetAncestor ((HWND) peer->getNativeHandle(), GA_ROOT);
        if (HWND owner = GetWindow (root, GW_OWNER)) root = owner;
        const auto scan = (LPARAM) MapVirtualKeyW ((UINT) keyCode, MAPVK_VK_TO_VSC) << 16;
        PostMessageW (root, isDown ? WM_KEYDOWN : WM_KEYUP, (WPARAM) keyCode, isDown ? (scan | 1) : (scan | 1 | (LPARAM) 0xC0000000));
    }
   #else
    ignoreUnused (keyCode, isDown);
   #endif
}
