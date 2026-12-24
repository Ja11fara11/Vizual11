#include "SpoutOutput.h"

#if JUCE_WINDOWS
 #ifndef NOMINMAX
  #define NOMINMAX
 #endif
 #include <SpoutDX.h>

struct SpoutOutput::Sender
{
    Sender() { dx.SetSenderName ("Vizual11"); ok = dx.OpenDirectX11(); }
    ~Sender() { dx.ReleaseSender(); dx.CloseDirectX11(); }
    spoutDX dx;
    bool ok = false;
    std::vector<juce::uint8> bgra;
};

SpoutOutput::SpoutOutput() = default;
SpoutOutput::~SpoutOutput() { setActive (false); }

void SpoutOutput::setActive (bool on)
{
    const std::scoped_lock lock (mutex);
    active = on;
    if (! on) sender.reset();
}

/** BT.709, limited range, to BGRA. Integer maths, so the compiler can vectorise it. */
static void convert (const juce::uint8* y, const juce::uint8* uv, juce::uint8* out, int width) noexcept
{
    const auto clip = [] (int v) { return (juce::uint8) (v < 0 ? 0 : v > 255 ? 255 : v); };
    for (int x = 0; x < width; ++x)
    {
        const int l = 298 * (y[x] - 16) + 128, u = uv[x & ~1] - 128, v = uv[x | 1] - 128;
        out[x * 4]     = clip ((l + 541 * u) >> 8);
        out[x * 4 + 1] = clip ((l - 55 * u - 136 * v) >> 8);
        out[x * 4 + 2] = clip ((l + 459 * v) >> 8);
        out[x * 4 + 3] = 255;
    }
}

bool SpoutOutput::push (int w, int h, const std::vector<char>& nv12)
{
    if (! active) return false;
    if (w < 16 || h < 16 || w % 2 != 0 || nv12.size() != (size_t) w * (size_t) h * 3 / 2) return true;
    const std::scoped_lock lock (mutex);
    if (! active) return false;
    if (sender == nullptr) sender = std::make_unique<Sender>();
    if (! sender->ok) return false;
    auto& bgra = sender->bgra;
    bgra.resize ((size_t) w * (size_t) h * 4);
    const auto* data = reinterpret_cast<const juce::uint8*> (nv12.data());
    for (int row = 0; row < h; ++row)
        convert (data + (size_t) row * (size_t) w, data + (size_t) w * (size_t) (h + row / 2), bgra.data() + (size_t) row * (size_t) w * 4, w);
    sender->dx.SendImage (bgra.data(), (unsigned) w, (unsigned) h);
    return true;
}
#else
struct SpoutOutput::Sender {};
SpoutOutput::SpoutOutput() = default;
SpoutOutput::~SpoutOutput() = default;
void SpoutOutput::setActive (bool) {}
bool SpoutOutput::push (int, int, const std::vector<char>&) { return false; }
#endif
