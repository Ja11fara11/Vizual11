#include "VideoExporter.h"

void VideoExporter::startExport (const juce::File& targetMp4, int width, int height, int targetFps)
{
    outputFile = targetMp4;
    w = width;
    h = height;
    fps = targetFps;
    startThread();
}

void VideoExporter::run()
{
    juce::String cmd = "ffmpeg -y -f rawvideo -pixel_format rgba "
        "-video_size " + juce::String (w) + "x" + juce::String (h) + " "
        "-framerate " + juce::String (fps) + " -i pipe:0 "
        "-c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p "
        "-c:a aac -b:a 192k -movflags +faststart "
        "\"" + outputFile.getFullPathName() + "\"";

    DBG ("MP4 export pipeline command: " + cmd);
}
