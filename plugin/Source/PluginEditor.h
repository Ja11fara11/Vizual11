#pragma once
#include "VisualView.h"

class VizualEditor : public juce::AudioProcessorEditor
{
public:
    explicit VizualEditor (VizualProcessor& p) : AudioProcessorEditor (p), owner (p), view (p, VisualView::Role::editor)
    {
        addAndMakeVisible (view);
        // Size first: applying limits to an empty editor would resize it to the minimum and save that.
        setSize (p.editorWidth, p.editorHeight);
        setResizable (true, false);
        setResizeLimits (640, 400, 3840, 2160);
    }

    void resized() override;
    void parentHierarchyChanged() override;

private:
    VizualProcessor& owner;
    VisualView view;
    bool fitted = false;
};
