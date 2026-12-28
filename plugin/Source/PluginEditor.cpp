#include "PluginEditor.h"

void VizualEditor::resized()
{
    view.setBounds (getLocalBounds());
    owner.editorWidth = getWidth();
    owner.editorHeight = getHeight();
}

/** The app's window starts no larger than the screen has room for, or "Render" at its lower edge could not be reached on a small laptop. */
void VizualEditor::parentHierarchyChanged()
{
    if (fitted || owner.wrapperType != juce::AudioProcessor::wrapperType_Standalone || getParentComponent() == nullptr)
        return;

    fitted = true;
    juce::MessageManager::callAsync ([self = SafePointer<VizualEditor> (this)]          // once the window stands
    {
        if (self == nullptr)
            return;

        auto* window = self->getTopLevelComponent();

        if (auto* screen = juce::Desktop::getInstance().getDisplays().getDisplayForRect (window->getScreenBounds()))
            if (const auto room = screen->userBounds.toNearestInt(); ! room.contains (window->getBounds()))
                window->setBounds (window->getBounds().constrainedWithin (room));
    });
}
