#include "OutputWindow.h"

using namespace juce;

OutputWindow::OutputWindow (VizualProcessor& p) : Component ("Vizual11 Output"), processor (p), view (p, VisualView::Role::output)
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
    // Back to where it was, unless that screen is no longer connected.
    const auto last = Rectangle<int>::fromString (p.preferences.getValue ("outputBounds"));
    for (auto& d : displays.displays)
        if (last.getWidth() >= 160 && last.getHeight() >= 90 && d.logicalBounds.toNearestInt().intersects (last.reduced (40)))
        {
            setBounds (last);
            if (p.preferences.getBoolValue ("outputFilled")) toggleFill();
            break;
        }
    setVisible (true);
    toFront (true);
}

OutputWindow::~OutputWindow()
{
    const bool filled = ! restoreBounds.isEmpty();
    processor.preferences.setValue ("outputBounds", (filled ? restoreBounds : getBounds()).toString());
    processor.preferences.setValue ("outputFilled", filled);
}

void OutputWindow::userTriedToCloseWindow()
{
    // Closing deletes this object, so not from inside its own callback.
    MessageManager::callAsync ([weak = WeakReference<VizualProcessor> (&processor)] { if (weak != nullptr) weak->closeOutputWindow(); });
}

void OutputWindow::toggleFill()
{
    if (! restoreBounds.isEmpty()) { setBounds (std::exchange (restoreBounds, {})); return; }
    restoreBounds = getBounds();
    if (auto* d = Desktop::getInstance().getDisplays().getDisplayForRect (getBounds())) setBounds (d->logicalBounds.toNearestInt());
}
