// Loads the built VST3 the way a DAW does. Usage: Vizual11HostTest <path to Vizual11.vst3 or .component> [--window]
#include <juce_audio_processors/juce_audio_processors.h>
#include <iostream>
#include <thread>

using namespace juce;

static int failures = 0;
static void expect (bool ok, const String& what)
{
    std::cout << (ok ? "ok    " : "FAIL  ") << what << std::endl;
    if (! ok) ++failures;
}

/** Keeps a plugin window open and plays a beat to it for 45 seconds, as a DAW would. Someone else looks and presses keys. */
static int showWindow (const String& path)
{
    AudioPluginFormatManager formats;
    formats.addFormat (new VST3PluginFormat());
   #if JUCE_PLUGINHOST_AU && JUCE_MAC
    formats.addFormat (new AudioUnitPluginFormat());
   #endif
    OwnedArray<PluginDescription> found;
    for (auto* f : formats.getFormats()) if (f->fileMightContainThisPluginType (path)) f->findAllTypesForFile (found, path);
    expect (found.size() == 1, "found in " + path);
    if (found.isEmpty()) return 1;
    String error;
    auto plugin = formats.createPluginInstance (*found[0], 48000, 512, error);
    expect (plugin != nullptr, "instantiates " + error);
    if (plugin == nullptr) return 1;
    plugin->prepareToPlay (48000, 512);
    std::unique_ptr<AudioProcessorEditor> editor (plugin->createEditorAndMakeActive());
    expect (editor != nullptr, "opens its window");
    if (editor == nullptr) return 1;
    Process::makeForegroundProcess();
    DocumentWindow window ("Host", Colours::black, DocumentWindow::closeButton);
    window.setUsingNativeTitleBar (true);
    window.setContentNonOwned (editor.get(), true);
    window.setTopLeftPosition (40, 60);
    window.setVisible (true);
    window.toFront (true);

    std::atomic<bool> playing { true };
    std::thread audio ([&]
    {
        AudioBuffer<float> buffer (2, 512);
        MidiBuffer midi;
        const auto start = Time::getMillisecondCounterHiRes();
        for (int64 at = 0; playing; at += 512)
        {
            for (int i = 0; i < 512; ++i)
            {
                const double t = std::fmod ((double) (at + i) / 48000.0, 0.5);
                const auto v = (float) (0.8 * std::exp (-t * 14.0) * std::sin (MathConstants<double>::twoPi * (50.0 * t - 4.0 * std::exp (-t * 30.0))));
                buffer.setSample (0, i, v); buffer.setSample (1, i, v);
            }
            plugin->processBlock (buffer, midi);
            while (playing && Time::getMillisecondCounterHiRes() - start < (double) at / 48.0) Thread::sleep (1);
        }
    });
    MessageManager::getInstance()->runDispatchLoopUntil (45000);
    playing = false;
    audio.join();
    window.clearContentComponent();
    editor.reset();
    plugin.reset();
    MessageManager::getInstance()->runDispatchLoopUntil (300);
    return failures == 0 ? 0 : 1;
}

static AudioProcessorParameter* find (AudioPluginInstance& p, const String& name)
{
    for (auto* x : p.getParameters()) if (x->getName (64) == name) return x;
    return nullptr;
}

int main (int argc, char** argv)
{
    if (argc < 2) return 2;
    const ScopedJuceInitialiser_GUI gui;
    if (argc > 2 && String (argv[2]) == "--window") return showWindow (String::fromUTF8 (argv[1]));
    VST3PluginFormat format;
    OwnedArray<PluginDescription> found;
    format.findAllTypesForFile (found, File::getCurrentWorkingDirectory().getChildFile (String::fromUTF8 (argv[1])).getFullPathName());
    expect (found.size() == 1, "one plugin in the bundle");
    if (found.isEmpty()) return 1;
    expect (! found[0]->isInstrument, "is an effect");

    String error;
    auto plugin = format.createInstanceFromDescription (*found[0], 48000, 512, error);
    expect (plugin != nullptr, "instantiates " + error);
    if (plugin == nullptr) return 1;
    expect (plugin->hasEditor() && plugin->getLatencySamples() == 0, "has an editor and adds no latency");

    Random random (7);
    bool identical = true;
    for (double rate : { 44100.0, 96000.0 })
        for (int size : { 1, 64, 511, 2048 })
        {
            plugin->setPlayConfigDetails (2, 2, rate, size);
            plugin->prepareToPlay (rate, size);
            AudioBuffer<float> in (2, size), out;
            MidiBuffer midi;
            for (int block = 0; block < 50; ++block)
            {
                for (int ch = 0; ch < 2; ++ch) for (int i = 0; i < size; ++i) in.setSample (ch, i, random.nextFloat() * 4.0f - 2.0f);
                out.makeCopyOf (in);
                plugin->processBlock (out, midi);
                for (int ch = 0; ch < 2; ++ch) identical = identical && std::memcmp (in.getReadPointer (ch), out.getReadPointer (ch), sizeof (float) * (size_t) size) == 0;
            }
            plugin->releaseResources();
        }
    expect (identical, "passes audio through bit for bit");

    auto *scene = find (*plugin, "Scene"), *intensity = find (*plugin, "Intensity");
    expect (scene != nullptr && intensity != nullptr && intensity->isAutomatable(), "exposes automatable macros");
    if (scene == nullptr || intensity == nullptr) return 1;

    MemoryBlock state;
    scene->setValue (1.0f);
    intensity->setValue (0.25f);
    AudioBuffer<float> buffer (2, 64);
    MidiBuffer midi;
    plugin->setPlayConfigDetails (2, 2, 48000, 64);
    plugin->prepareToPlay (48000, 64);
    buffer.clear();
    plugin->processBlock (buffer, midi);       // hosts deliver parameter changes with the audio
    MessageManager::getInstance()->runDispatchLoopUntil (100);
    plugin->getStateInformation (state);

    auto second = format.createInstanceFromDescription (*found[0], 48000, 512, error);
    second->setStateInformation (state.getData(), (int) state.getSize());
    MessageManager::getInstance()->runDispatchLoopUntil (100);
    expect (approximatelyEqual (find (*second, "Scene")->getValue(), 1.0f) && std::abs (find (*second, "Intensity")->getValue() - 0.25f) < 0.001f, "restores its state in a new instance");
    const char rubbish[] = "not a state";
    second->setStateInformation (rubbish, sizeof (rubbish));
    expect (true, "survives a corrupt state");
    return failures == 0 ? 0 : 1;
}
