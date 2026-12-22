#include "OutputWindow.h"

using namespace juce;

OutputWindow::OutputWindow (VizualProcessor& p) : Component ("Vizual11 Output"), view (p, VisualView::Role::output)
{
    setOpaque (true);
    addAndMakeVisible (view);
    addToDesktop (ComponentPeer::windowAppearsOnTaskbar);

    // Prefer a second display, which is usually the projector.
    const auto& displays = Desktop::getInstance().getDisplays();
    const Displays::Display* target = displays.getPrimaryDisplay();
    for (auto& d : displays.displays)
        if (! d.isMain) { target = &d; break; }
    setBounds (target != nullptr ? Rectangle<int> (960, 540).withCentre (target->userBounds.toNearestInt().getCentre()) : Rectangle<int> (60, 60, 960, 540));
    setVisible (true);
    toFront (true);
}

void OutputWindow::toggleFill()
{
    if (! restoreBounds.isEmpty()) { setBounds (std::exchange (restoreBounds, {})); return; }
    restoreBounds = getBounds();
    if (auto* d = Desktop::getInstance().getDisplays().getDisplayForRect (getBounds())) setBounds (d->logicalBounds.toNearestInt());
}
