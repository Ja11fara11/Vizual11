#pragma once
#include "VisualView.h"

/** Borderless, UI-free window for projectors and screen capture. */
class OutputWindow : public juce::Component
{
public:
    explicit OutputWindow (VizualProcessor&);
    void resized() override { view.setBounds (getLocalBounds()); }
    void toggleFill();

private:
    VisualView view;
    juce::Rectangle<int> restoreBounds;
};
