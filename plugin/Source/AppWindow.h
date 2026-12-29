#pragma once
#include <juce_core/juce_core.h>

/** What only the app's own window can do. In a plugin nothing happens. */
namespace appwindow
{
    /** JUCE's dialog for speakers, sound card and MIDI controllers. */
    void showSoundSettings();

    /** Once the window stands. The app itself opens no microphone, as version 2.3 did: that one is closed here.
        Returns its name if somebody was listening to it. */
    juce::String settle();
}
