#include "PluginEditor.h"

void VizualEditor::resized()
{
    view.setBounds (getLocalBounds());
    owner.editorWidth = getWidth();
    owner.editorHeight = getHeight();
}
