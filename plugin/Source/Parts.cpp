#include "Parts.h"

using namespace juce;

void PartEar::prepare (double sampleRate, int part)
{
    // Where each instrument lives, so that a microphone that also hears the others does not mislead.
    static constexpr float ranges[numParts][2] { { 30, 200 }, { 400, 5000 }, { 6000, 18000 }, { 300, 12000 }, { 30, 250 }, { 200, 5000 }, { 200, 8000 }, { 100, 8000 } };
    *this = {};
    rate = sampleRate;
    const auto& range = ranges[jlimit (0, numParts - 1, part)];
    lowKeep = 1.0f - std::exp (-MathConstants<float>::twoPi * range[0] / (float) rate);
    highKeep = 1.0f - std::exp (-MathConstants<float>::twoPi * jmin (range[1], (float) rate * 0.45f) / (float) rate);
}

void PartEar::process (const float* left, const float* right, int n) noexcept
{
    const auto dt = 1.0f / (float) rate;
    const auto keep = [dt] (float ms) { return 1.0f - std::exp (-dt * 1000.0f / ms); };
    const float up = keep (2), down = keep (60), slowUp = keep (160), slowDown = keep (120), fade = keep (12000), softUp = keep (4), softDown = keep (90);
    for (int i = 0; i < n; ++i)
    {
        float x = 0.5f * (left[i] + right[i]);
        if (! std::isfinite (x)) x = 0;
        held[0] += (x - held[0]) * lowKeep;        x -= held[0];
        held[1] += (x - held[1]) * lowKeep;        x -= held[1];
        held[2] += (x - held[2]) * highKeep;       x = held[2];
        held[3] += (x - held[3]) * highKeep;       x = std::abs (held[3]);
        fast += (x - fast) * (x > fast ? up : down);
        slow += (fast - slow) * (fast > slow ? slowUp : slowDown);
        loudest = jmax (fast, loudest - loudest * fade, 0.004f);
        const float now = std::pow (fast / loudest, 0.8f);
        smooth += (now - smooth) * (now > smooth ? softUp : softDown);
        since += dt;
        if (! armed && fast < slow * 1.25f) armed = true;
        if (armed && fast > slow * 1.8f && fast > loudest * 0.22f && fast > 0.004f && since > 0.07f) { armed = false; since = 0; ++hits; }
    }
}

//==============================================================================
Parts::Parts (const File& folder)
{
    const auto file = folder.getChildFile ("parts.bin");
    constexpr auto size = (int64) sizeof (Slot) * PartEar::numParts;
    if (! folder.createDirectory()) return;
    if (file.getSize() < size) file.replaceWithData (std::vector<char> ((size_t) size).data(), (size_t) size);
    shared = std::make_unique<MemoryMappedFile> (file, Range<int64> (0, size), MemoryMappedFile::readWrite, false);
    if (shared->getData() != nullptr && shared->getSize() >= (size_t) size) slots = static_cast<Slot*> (shared->getData());
}

void Parts::prepare (double newRate) { sampleRate = newRate; changed = true; }

void Parts::setSending (int part)
{
    const int before = sending.exchange (jlimit (-1, PartEar::numParts - 1, part));
    if (slots != nullptr && before >= 0 && before != sending) slots[before].stamp = 0;
    changed = true;
}

void Parts::push (const float* left, const float* right, int n) noexcept
{
    const int part = sending.load (std::memory_order_relaxed);
    if (part < 0 || slots == nullptr) return;
    if (changed.exchange (false)) ear.prepare (sampleRate, part);
    const int before = ear.getHits();
    ear.process (left, right, n);
    auto& slot = slots[part];
    slot.level.store (ear.getLevel(), std::memory_order_relaxed);
    if (ear.getHits() != before) slot.hits.fetch_add ((uint32) (ear.getHits() - before), std::memory_order_relaxed);
    slot.stamp.store (jmax ((uint32) 1, Time::getMillisecondCounter()), std::memory_order_release);
}

Parts::Reading Parts::read() const noexcept
{
    Reading r;
    if (slots == nullptr) return r;
    const auto now = Time::getMillisecondCounter();
    for (int i = 0; i < PartEar::numParts; ++i)
    {
        const auto stamp = slots[i].stamp.load (std::memory_order_acquire);
        if (stamp == 0 || now - stamp > 1500) continue;      // whoever sent it is gone, or its DAW is
        const auto k = (size_t) i;
        r.heard |= 1 << i;
        r.level[k] = now - stamp < 250 ? jlimit (0.0f, 1.0f, slots[i].level.load (std::memory_order_relaxed)) : 0.0f;
        r.hits[k] = (int) (slots[i].hits.load (std::memory_order_relaxed) & 0xffffff);
    }
    return r;
}

MemoryBlock Parts::listen (AudioFormatReader& reader, int part, const std::function<bool()>& cancelled)
{
    constexpr int hop = 512;
    const auto steps = (int) (reader.lengthInSamples / hop);
    if (steps < 1) return {};
    MemoryBlock out (8 + (size_t) steps * 2, true);
    const float head[] { (float) (reader.sampleRate / hop), (float) steps };
    out.copyFrom (head, 0, sizeof (head));
    auto* levels = static_cast<uint8*> (out.getData()) + sizeof (head);
    PartEar ear;
    ear.prepare (reader.sampleRate, part);
    AudioBuffer<float> block (2, hop);
    for (int i = 0; i < steps; ++i)
    {
        if ((i & 1023) == 0 && cancelled && cancelled()) return {};
        const int before = ear.getHits();
        reader.read (&block, 0, hop, (int64) i * hop, true, true);
        ear.process (block.getReadPointer (0), block.getReadPointer (reader.numChannels > 1 ? 1 : 0), hop);
        levels[i] = (uint8) roundToInt (ear.getLevel() * 255.0f);
        levels[steps + i] = (uint8) jmin (255, ear.getHits() - before);
    }
    return out;
}
