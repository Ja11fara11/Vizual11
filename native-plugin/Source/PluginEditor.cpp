#include "PluginEditor.h"
#include "Shaders.h"

Vizual11AudioProcessorEditor::Vizual11AudioProcessorEditor (Vizual11AudioProcessor& p)
    : AudioProcessorEditor (&p), processor (p)
{
    setSize (1180, 720);
    setResizable (true, true);
    setResizeLimits (640, 420, 3840, 2160);

    modeBox.addItemList ({ "Halftone Matrix", "Liquid Shockwave", "Phosphor CRT", "Kinetic Echo", "Solar Halo", "Particle Dissolve" }, 1);
    modeAttachment = std::make_unique<juce::AudioProcessorValueTreeState::ComboBoxAttachment> (processor.apvts, "mode", modeBox);
    addAndMakeVisible (modeBox);

    loadLogoBtn.onClick = [this] {
        fileChooser = std::make_unique<juce::FileChooser> ("Select PNG or SVG Logo", juce::File(), "*.png;*.svg;*.jpg;*.webp");
        fileChooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
            [this] (const juce::FileChooser& fc) {
                auto f = fc.getResult();
                if (f.existsAsFile())
                {
                    pendingLogoFile = f;
                    processor.loadLogoFile (f);
                    needsTextureUpload.store (true);
                }
            });
    };
    addAndMakeVisible (loadLogoBtn);

    exportBtn.onClick = [this] {
        fileChooser = std::make_unique<juce::FileChooser> ("Export MP4 Video", juce::File::getSpecialLocation (juce::File::userMoviesDirectory), "*.mp4");
        fileChooser->launchAsync (juce::FileBrowserComponent::saveMode,
            [this] (const juce::FileChooser& fc) {
                auto out = fc.getResult();
                if (out != juce::File())
                    exporter.startExport (out, 1920, 1080, 60);
            });
    };
    addAndMakeVisible (exportBtn);

    glContext.setOpenGLVersionRequired (juce::OpenGLContext::openGL3_2);
    glContext.setRenderer (this);
    glContext.setContinuousRepainting (true);
    glContext.attachTo (*this);

    startTimerHz (60);
}

Vizual11AudioProcessorEditor::~Vizual11AudioProcessorEditor()
{
    stopTimer();
    glContext.detach();
}

void Vizual11AudioProcessorEditor::timerCallback()
{
    processor.pullNextFrame (frame);
    elapsedTime += 1.f / 60.f;
}

void Vizual11AudioProcessorEditor::newOpenGLContextCreated()
{
    shader = std::make_unique<juce::OpenGLShaderProgram> (glContext);
    if (! shader->addVertexShader (Shaders::vertex) || ! shader->addFragmentShader (Shaders::fragmentLogoReactive) || ! shader->link())
    {
        DBG ("Shader compile error: " + shader->getLastError());
    }

    static constexpr float quadVerts[] = {
        -1.f, -1.f,
         1.f, -1.f,
        -1.f,  1.f,
         1.f,  1.f
    };

    glContext.extensions.glGenVertexArrays (1, &quadVao);
    glContext.extensions.glBindVertexArray (quadVao);
    glContext.extensions.glGenBuffers (1, &quadVbo);
    glContext.extensions.glBindBuffer (juce::gl::GL_ARRAY_BUFFER, quadVbo);
    glContext.extensions.glBufferData (juce::gl::GL_ARRAY_BUFFER, sizeof (quadVerts), quadVerts, juce::gl::GL_STATIC_DRAW);
    glContext.extensions.glEnableVertexAttribArray (0);
    glContext.extensions.glVertexAttribPointer (0, 2, juce::gl::GL_FLOAT, juce::gl::GL_FALSE, 2 * sizeof (float), nullptr);
    glContext.extensions.glBindVertexArray (0);

    uploadDefaultLogoTexture();
}

void Vizual11AudioProcessorEditor::renderOpenGL()
{
    if (needsTextureUpload.exchange (false) && pendingLogoFile.existsAsFile())
        uploadLogoTexture (pendingLogoFile);

    const float scale = static_cast<float> (glContext.getRenderingScale());
    juce::gl::glViewport (0, 0, static_cast<juce::gl::GLsizei> (getWidth() * scale),
                          static_cast<juce::gl::GLsizei> (getHeight() * scale));
    juce::OpenGLHelpers::clear (juce::Colour::fromRGB (9, 9, 11));

    if (! shader)
        return;

    shader->use();
    shader->setUniform ("u_time", elapsedTime);
    shader->setUniform ("u_sub", frame.sub);
    shader->setUniform ("u_bass", frame.bass);
    shader->setUniform ("u_mid", frame.mid);
    shader->setUniform ("u_high", frame.high);
    shader->setUniform ("u_transient", frame.transient);
    shader->setUniform ("u_resolution", static_cast<float> (getWidth()) * scale, static_cast<float> (getHeight()) * scale);
    shader->setUniform ("u_mode", static_cast<int> (processor.apvts.getRawParameterValue ("mode")->load()));
    shader->setUniform ("u_distortion", processor.apvts.getRawParameterValue ("distortion")->load());
    shader->setUniform ("u_chromatic", processor.apvts.getRawParameterValue ("chromatic")->load());
    shader->setUniform ("u_scale", processor.apvts.getRawParameterValue ("logoScale")->load());

    glContext.extensions.glActiveTexture (juce::gl::GL_TEXTURE0);
    logoTexture.bind();
    shader->setUniform ("u_logoTex", 0);

    glContext.extensions.glBindVertexArray (quadVao);
    juce::gl::glDrawArrays (juce::gl::GL_TRIANGLE_STRIP, 0, 4);
    glContext.extensions.glBindVertexArray (0);
}

void Vizual11AudioProcessorEditor::openGLContextClosing()
{
    logoTexture.release();
    if (quadVbo != 0)
    {
        glContext.extensions.glDeleteBuffers (1, &quadVbo);
        quadVbo = 0;
    }
    if (quadVao != 0)
    {
        glContext.extensions.glDeleteVertexArrays (1, &quadVao);
        quadVao = 0;
    }
    shader.reset();
}

void Vizual11AudioProcessorEditor::uploadDefaultLogoTexture()
{
    juce::Image img (juce::Image::ARGB, 512, 512, true);
    juce::Graphics g (img);
    g.setColour (juce::Colours::white);
    g.drawEllipse (40.f, 40.f, 432.f, 432.f, 18.f);
    g.fillEllipse (210.f, 210.f, 92.f, 92.f);
    for (int i = 0; i < 6; ++i)
    {
        const float angle = static_cast<float> (i) * juce::MathConstants<float>::twoPi / 6.f;
        juce::Path blade;
        blade.addTriangle (256.f, 68.f, 314.f, 198.f, 256.f, 170.f);
        blade.applyTransform (juce::AffineTransform::rotation (angle, 256.f, 256.f));
        g.fillPath (blade);
    }
    logoTexture.loadImage (img);
}

void Vizual11AudioProcessorEditor::uploadLogoTexture (const juce::File& file)
{
    juce::Image img;
    if (file.hasFileExtension ("svg"))
    {
        if (auto drawable = juce::Drawable::createFromSVGFile (file))
        {
            img = juce::Image (juce::Image::ARGB, 1024, 1024, true);
            juce::Graphics g (img);
            drawable->drawWithin (g, img.getBounds().toFloat(), juce::RectanglePlacement::centred, 1.0f);
        }
    }
    else
    {
        img = juce::ImageFileFormat::loadFrom (file);
    }

    if (img.isValid())
        logoTexture.loadImage (img);
}

bool Vizual11AudioProcessorEditor::isInterestedInFileDrag (const juce::StringArray& files)
{
    if (files.isEmpty())
        return false;
    const auto& f = files[0];
    return f.endsWithIgnoreCase (".png") || f.endsWithIgnoreCase (".svg")
        || f.endsWithIgnoreCase (".jpg") || f.endsWithIgnoreCase (".webp");
}

void Vizual11AudioProcessorEditor::filesDropped (const juce::StringArray& files, int, int)
{
    pendingLogoFile = juce::File (files[0]);
    processor.loadLogoFile (pendingLogoFile);
    needsTextureUpload.store (true);
}

void Vizual11AudioProcessorEditor::paint (juce::Graphics&) {}

void Vizual11AudioProcessorEditor::resized()
{
    auto top = getLocalBounds().reduced (16).removeFromTop (32);
    exportBtn.setBounds (top.removeFromRight (120));
    top.removeFromRight (8);
    loadLogoBtn.setBounds (top.removeFromRight (128));
    top.removeFromRight (8);
    modeBox.setBounds (top.removeFromRight (176));
}
