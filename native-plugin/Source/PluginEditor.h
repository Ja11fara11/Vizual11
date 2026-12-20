#pragma once
#include <juce_opengl/juce_opengl.h>
#include "PluginProcessor.h"
#include "VideoExporter.h"

class Vizual11AudioProcessorEditor : public juce::AudioProcessorEditor,
                                     public juce::OpenGLRenderer,
                                     public juce::FileDragAndDropTarget,
                                     private juce::Timer
{
public:
    explicit Vizual11AudioProcessorEditor (Vizual11AudioProcessor&);
    ~Vizual11AudioProcessorEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

    void newOpenGLContextCreated() override;
    void renderOpenGL() override;
    void openGLContextClosing() override;

    bool isInterestedInFileDrag (const juce::StringArray& files) override;
    void filesDropped (const juce::StringArray& files, int x, int y) override;

private:
    void timerCallback() override;
    void uploadLogoTexture (const juce::File& file);
    void uploadDefaultLogoTexture();

    Vizual11AudioProcessor& processor;
    juce::OpenGLContext glContext;
    juce::OpenGLTexture logoTexture;
    std::unique_ptr<juce::OpenGLShaderProgram> shader;
    juce::gl::GLuint quadVao = 0;
    juce::gl::GLuint quadVbo = 0;

    Vizual11AudioProcessor::SpectralFrame frame;
    float elapsedTime = 0.f;
    std::atomic<bool> needsTextureUpload { false };
    juce::File pendingLogoFile;

    juce::ComboBox modeBox;
    juce::TextButton loadLogoBtn { "Load PNG/SVG" };
    juce::TextButton exportBtn { "Export MP4" };
    std::unique_ptr<juce::AudioProcessorValueTreeState::ComboBoxAttachment> modeAttachment;
    std::unique_ptr<juce::FileChooser> fileChooser;
    VideoExporter exporter;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (Vizual11AudioProcessorEditor)
};
