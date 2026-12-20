#pragma once
#include <juce_core/juce_core.h>

class VideoExporter : public juce::Thread
{
public:
    VideoExporter() : juce::Thread ("Vizual11MP4Exporter") {}
    ~VideoExporter() override { stopThread (2000); }

    void startExport (const juce::File& targetMp4, int width, int height, int fps);
    void run() override;

private:
    juce::File outputFile;
    int w = 1920, h = 1080, fps = 60;
};
