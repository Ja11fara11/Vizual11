#include "ComputerAudio.h"

#if JUCE_WINDOWS
 #ifndef NOMINMAX
  #define NOMINMAX
 #endif
 #define WIN32_LEAN_AND_MEAN
 #include <windows.h>
 #include <audioclient.h>
 #include <mmdeviceapi.h>
 #include <wrl/client.h>
 #pragma comment (lib, "ole32.lib")
#endif

using namespace juce;

void ComputerAudio::start (double sampleRate)
{
    if (! isSupported) return;
    stop();
    rate = sampleRate;
    fifo.resize ((int) sampleRate);
    filling = true;
    active = true;
    startThread (Priority::high);
}

void ComputerAudio::read (float* l, float* r, int n) noexcept
{
    // A small cushion absorbs the two devices' different block sizes and slightly different clocks.
    const int cushion = (int) (rate * 0.02), ready = fifo.available();
    if (filling && ready >= n + cushion) filling = false;
    int got = 0;
    if (! filling)
    {
        got = fifo.pop (l, r, n);
        if (got < n) filling = true;
        for (int extra = fifo.available() - (int) (rate * 0.12); extra > 0;)       // fell behind: drop the oldest
        {
            float a[64], b[64];
            const int k = fifo.pop (a, b, jmin (64, extra));
            if (k == 0) break;
            extra -= k;
        }
    }
    std::fill (l + got, l + n, 0.0f);
    std::fill (r + got, r + n, 0.0f);
}

void ComputerAudio::run()
{
    while (! threadShouldExit())
    {
        const auto error = capture();
        { const ScopedLock l (lock); problem = error; }
        wait (500);         // the output device changed or went away: open the current one
    }
}

#if JUCE_WINDOWS
String ComputerAudio::capture()
{
    using Microsoft::WRL::ComPtr;
    struct Com { Com() { ok = SUCCEEDED (CoInitializeEx (nullptr, COINIT_MULTITHREADED)); } ~Com() { if (ok) CoUninitialize(); } bool ok; } com;
    const String failed ("Computer audio could not be opened.");

    ComPtr<IMMDeviceEnumerator> devices;
    ComPtr<IMMDevice> device;
    ComPtr<IAudioClient> client;
    ComPtr<IAudioCaptureClient> reader;
    if (FAILED (CoCreateInstance (__uuidof (MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS (&devices)))
        || FAILED (devices->GetDefaultAudioEndpoint (eRender, eConsole, &device))
        || FAILED (device->Activate (__uuidof (IAudioClient), CLSCTX_ALL, nullptr, (void**) client.GetAddressOf()))) return failed;

    WAVEFORMATEX f {};
    f.wFormatTag = WAVE_FORMAT_IEEE_FLOAT; f.nChannels = 2; f.nSamplesPerSec = (DWORD) rate; f.wBitsPerSample = 32;
    f.nBlockAlign = 8; f.nAvgBytesPerSec = f.nSamplesPerSec * 8;
    // Windows converts the device's own format to ours.
    if (FAILED (client->Initialize (AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 2000000, 0, &f, nullptr))
        || FAILED (client->GetService (IID_PPV_ARGS (&reader))) || FAILED (client->Start())) return failed;
    { const ScopedLock l (lock); problem.clear(); }

    LPWSTR id = nullptr;
    device->GetId (&id);
    const String opened (id);
    CoTaskMemFree (id);

    std::vector<float> l, r;
    for (int round = 0; ! threadShouldExit(); ++round)
    {
        UINT32 packet = 0;
        for (;;)
        {
            if (FAILED (reader->GetNextPacketSize (&packet))) return {};
            if (packet == 0) break;
            BYTE* data = nullptr; UINT32 frames = 0; DWORD flags = 0;
            if (FAILED (reader->GetBuffer (&data, &frames, &flags, nullptr, nullptr))) return {};
            l.resize (frames); r.resize (frames);
            const auto* x = reinterpret_cast<const float*> (data);
            const bool silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
            for (UINT32 i = 0; i < frames; ++i) { l[i] = silent ? 0.0f : x[i * 2]; r[i] = silent ? 0.0f : x[i * 2 + 1]; }
            reader->ReleaseBuffer (frames);
            fifo.push (l.data(), r.data(), (int) frames);
        }
        if (round % 200 == 199)     // once a second: follow the user to another output
        {
            ComPtr<IMMDevice> now;
            if (SUCCEEDED (devices->GetDefaultAudioEndpoint (eRender, eConsole, &now)) && SUCCEEDED (now->GetId (&id)))
            {
                const bool same = opened == String (id);
                CoTaskMemFree (id);
                if (! same) return {};
            }
        }
        wait (5);
    }
    return {};
}
#else
String ComputerAudio::capture() { return "Not available on this system."; }
#endif
