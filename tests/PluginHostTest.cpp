// Loads the built VST3 the way a DAW does. Usage: Vizual11HostTest <path to Vizual11.vst3>
#include <juce_audio_processors/juce_audio_processors.h>
#include <iostream>

using namespace juce;

static int failures = 0;
static void expect (bool ok, const String& what)
{
    std::cout << (ok ? "ok    " : "FAIL  ") << what << std::endl;
    if (! ok) ++failures;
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
