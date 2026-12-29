#pragma once
#include "PluginProcessor.h"
#include <juce_gui_extra/juce_gui_extra.h>

/** A WebView running the UI, and the bridge that feeds it ~60 times a second. The editor and
    the clean output window each own one. */
class VisualView : public juce::Component, private juce::Timer
{
public:
    enum class Role { editor, output };
    VisualView (VizualProcessor&, Role);
    ~VisualView() override;
    void resized() override;
    void paint (juce::Graphics&) override;

private:
    class Browser;
    void timerCallback() override;
    void handleMessage (const juce::var&);
    void sendHello();
    void sendExportStatus();
    void sendTrack();
    void send (juce::DynamicObject* message);
    void choose (const juce::String& title, const juce::String& startPath, const juce::String& pattern, int chooserFlags, std::function<void (const juce::File&)>);
    void forwardKeyToHost (int keyCode, bool isDown);

    VizualProcessor& processor;
    const Role role;
    std::unique_ptr<juce::WebBrowserComponent> browser;
    std::unique_ptr<juce::FileChooser> chooser;
    bool ready = false;
    double nextFrameTime = 0;
    std::vector<float> sentParams;
    int sentDocument = -1, sentStatus = -1, sentTrack = -1, sentListening = 0, ownSession = 0;
    bool sentPlaying = false, sentOutput = false, sentSpout = false, sentParts = false;
    juce::Point<int> dragStart;
    juce::Rectangle<int> dragBounds;
};
