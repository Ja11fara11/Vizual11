#pragma once
#include "VisualView.h"

/** Borderless, UI-free window for projectors and screen capture. */
class OutputWindow : public juce::Component
{
public:
    explicit OutputWindow (VizualProcessor&);
    ~OutputWindow() override;
    void resized() override { view.setBounds (getLocalBounds()); }
    void userTriedToCloseWindow() override;     // Alt+F4, or the taskbar
    void toggleFill();

private:
    VizualProcessor& processor;
    VisualView view;
    juce::Rectangle<int> restoreBounds;
};
