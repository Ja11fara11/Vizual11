// Run by hand: sends a picture through Spout and reads it back, and plays a quiet tone and listens for it.
#include "ComputerAudio.h"
#include "SpoutOutput.h"
#include <SpoutDX.h>
#include <juce_audio_devices/juce_audio_devices.h>
#include <iostream>

struct Tone : juce::AudioIODeviceCallback
{
    void audioDeviceIOCallbackWithContext (const float* const*, int, float* const* out, int channels, int n, const juce::AudioIODeviceCallbackContext&) override
    {
        for (int i = 0; i < n; ++i, phase += 0.05)
            for (int c = 0; c < channels; ++c) out[c][i] = 0.02f * (float) std::sin (phase);
    }
    void audioDeviceAboutToStart (juce::AudioIODevice*) override {}
    void audioDeviceStopped() override {}
    double phase = 0;
};

/** "receive": reports what a running Vizual11 sends. */
static int receive()
{
    spoutDX in;
    in.OpenDirectX11();
    in.SetReceiverName ("Vizual11");
    std::vector<unsigned char> got (4096 * 4096 * 4);
    int frames = 0;
    juce::uint64 last = 0;
    for (int i = 0; i < 500; ++i)
    {
        const bool ok = in.ReceiveImage (got.data(), in.GetSenderWidth(), in.GetSenderHeight());
        in.IsUpdated();
        juce::uint64 sum = 0;           // a picture that moves changes every time
        for (size_t k = 0; ok && k < (size_t) in.GetSenderWidth() * in.GetSenderHeight() * 4; k += 97) sum = sum * 31 + got[k];
        if (ok && sum != last) { ++frames; last = sum; }
        juce::Thread::sleep (6);
    }
    const auto size = (size_t) in.GetSenderWidth() * in.GetSenderHeight() * 4;
    double sum = 0;
    for (size_t i = 0; i < size; ++i) sum += i % 4 == 3 ? 0 : got[i];
    std::cout << in.GetSenderWidth() << " x " << in.GetSenderHeight() << ", " << frames << " new frames in about 3 s, mean level " << (size > 0 ? sum / ((double) size * 0.75) : 0.0) << std::endl;
    return frames > 0 ? 0 : 1;
}

int main (int argc, char** argv)
{
    if (argc > 1 && juce::String (argv[1]) == "receive") return receive();

    int failures = 0;
    const auto expect = [&] (bool ok, const juce::String& what) { std::cout << (ok ? "ok    " : "FAIL  ") << what << std::endl; failures += ! ok; };

    const int w = 1920, h = 1080;
    std::vector<char> nv12 ((size_t) (w * h * 3 / 2), (char) 128);
    for (int i = 0; i < w * h; ++i) nv12[(size_t) i] = (char) ((i / w) < h / 2 ? 235 : 63);              // white above
    for (int i = w * h + w * h / 4; i < w * h * 3 / 2; i += 2) { nv12[(size_t) i] = (char) 102; nv12[(size_t) i + 1] = (char) 240; }   // red below
    SpoutOutput out;
    expect (! out.push (w, h, nv12), "sends nothing while off");
    out.setActive (true);
    spoutDX in;
    in.OpenDirectX11();
    std::vector<unsigned char> got ((size_t) (w * h * 4));
    bool received = false;
    const auto t0 = juce::Time::getMillisecondCounterHiRes();
    for (int i = 0; i < 60; ++i) out.push (w, h, nv12);
    std::cout << "      " << (juce::Time::getMillisecondCounterHiRes() - t0) / 60 << " ms per 1080p frame" << std::endl;
    in.SetReceiverName ("Vizual11");
    for (int i = 0; i < 60; ++i)
    {
        out.push (w, h, nv12);
        if (in.ReceiveImage (got.data(), w, h)) received = true;
        in.IsUpdated();
        juce::Thread::sleep (5);
    }
    expect (received && in.GetSenderWidth() == w, "a Spout receiver finds the sender at 1920 wide");
    const auto* top = got.data() + (size_t) (w * 200 + 900) * 4;
    const auto* low = got.data() + (size_t) (w * 900 + 900) * 4;
    std::cout << "      top " << (int) top[0] << ' ' << (int) top[1] << ' ' << (int) top[2] << "  low " << (int) low[0] << ' ' << (int) low[1] << ' ' << (int) low[2] << std::endl;
    expect (top[0] > 250 && top[1] > 250 && top[2] > 250 && low[2] > 240 && low[1] < 12 && low[0] < 12, "colours and orientation survive");
    out.setActive (false);

    juce::AudioDeviceManager devices;
    devices.initialiseWithDefaultDevices (0, 2);
    Tone tone;
    ComputerAudio computer;
    computer.start (44100);
    devices.addAudioCallback (&tone);
    juce::String pattern;
    float peak = 0; int gaps = 0, blocks = 0;
    std::vector<float> l (441), r (441);
    const auto begin = juce::Time::getMillisecondCounterHiRes();
    for (int i = 0; i < 400; ++i)
    {
        while (juce::Time::getMillisecondCounterHiRes() < begin + i * 10.0) juce::Thread::sleep (1);     // at the pace of a real device
        computer.sound.read (l.data(), r.data(), 441);
        float p = 0;
        for (auto v : l) p = std::max (p, std::abs (v));
        pattern << (p < 1.0e-5f ? '.' : '#');
        if (i > 200) { peak = std::max (peak, p); ++blocks; gaps += p < 1.0e-5f; }
    }
    devices.removeAudioCallback (&tone);
    std::cout << "      peak " << peak << ", empty blocks " << gaps << " of " << blocks << ' ' << computer.getProblem() << "\n      " << pattern << std::endl;
    expect (peak > 0.0005f && gaps < blocks / 10, "hears what the computer plays");
    return failures;
}
