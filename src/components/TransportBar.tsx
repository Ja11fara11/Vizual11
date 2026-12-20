import React, { useRef } from 'react';
import {
  Play,
  Pause,
  Repeat,
  Upload,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DEMO_TRACKS } from '../presets/presets';
import type { AspectRatio, AudioSourceKind } from '../types';

interface TransportBarProps {
  isPlaying: boolean;
  isLooping: boolean;
  isMuted: boolean;
  volume: number;
  currentTime: number;
  duration: number;
  trackName: string;
  sourceKind: AudioSourceKind;
  selectedDemoId: string;
  waveformPeaks: Float32Array;
  aspectRatio: AspectRatio;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onToggleMute: () => void;
  onSeek: (timeSec: number) => void;
  onSelectDemo: (id: string) => void;
  onUploadAudio: (file: File) => void;
  onToggleMic: () => void;
  onVolumeChange: (vol: number) => void;
  onAspectRatioChange: (ratio: AspectRatio) => void;
}

function fmt(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const TransportBar: React.FC<TransportBarProps> = ({
  isPlaying,
  isLooping,
  isMuted,
  volume,
  currentTime,
  duration,
  trackName,
  sourceKind,
  selectedDemoId,
  waveformPeaks,
  aspectRatio,
  onTogglePlay,
  onToggleLoop,
  onToggleMute,
  onSeek,
  onSelectDemo,
  onUploadAudio,
  onToggleMic,
  onVolumeChange,
  onAspectRatioChange,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    if (sourceKind === 'mic' || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  };

  return (
    <div className="bg-[#111114] border-t border-[#26262d] px-4 py-2.5 flex flex-wrap md:flex-nowrap items-center gap-3 md:gap-4 shrink-0">
      {/* Play / Loop / Mic / Upload */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onTogglePlay}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          className="w-9 h-9 rounded-md bg-[#e59b2e] hover:bg-[#f0b04e] text-[#09090b] flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
        </button>

        <button
          type="button"
          onClick={onToggleLoop}
          title="Toggle Loop"
          className={`w-8 h-8 rounded-md border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            isLooping
              ? 'bg-[#1e1e23] border-[#e59b2e]/60 text-[#e59b2e]'
              : 'bg-transparent border-[#26262d] text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Repeat className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleMic}
          title={sourceKind === 'mic' && isPlaying ? 'Stop Live Audio Input' : 'Use Microphone / Line-In'}
          className={`w-8 h-8 rounded-md border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            sourceKind === 'mic' && isPlaying
              ? 'bg-[#e59b2e]/15 border-[#e59b2e] text-[#e59b2e]'
              : 'bg-transparent border-[#26262d] text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {sourceKind === 'mic' && isPlaying ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          title="Load Audio Track (MP3, WAV, FLAC, M4A)"
          className="h-8 px-2.5 rounded-md border border-[#26262d] hover:border-[#363640] text-xs text-zinc-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5 text-[#e59b2e]" />
          <span className="hidden sm:inline">Load Audio</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadAudio(f);
            e.target.value = '';
          }}
        />
      </div>

      {/* Track Selector */}
      <div className="hidden xl:flex flex-col min-w-[155px] max-w-[180px] shrink-0">
        <select
          value={sourceKind === 'demo' ? selectedDemoId : '__custom__'}
          onChange={(e) => {
            if (e.target.value !== '__custom__') onSelectDemo(e.target.value);
          }}
          className="bg-[#09090b] border border-[#26262d] rounded px-2 py-1 text-xs text-zinc-200 focus:outline-none focus:border-[#e59b2e] truncate cursor-pointer"
        >
          {sourceKind !== 'demo' && (
            <option value="__custom__">{trackName}</option>
          )}
          {DEMO_TRACKS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title} ({t.bpm} BPM)
            </option>
          ))}
        </select>
      </div>

      {/* Interactive Scrubbing Waveform */}
      <div className="flex-1 min-w-[180px] flex items-center gap-2.5">
        <span className="font-mono tabular-nums text-[11px] text-zinc-400 w-10 text-right shrink-0">
          {sourceKind === 'mic' ? 'LIVE' : fmt(currentTime)}
        </span>

        <div
          onClick={handleScrub}
          className={`relative flex-1 h-9 bg-[#09090b] border border-[#26262d] rounded-md px-1.5 flex items-center gap-[2px] overflow-hidden ${
            sourceKind === 'mic' ? 'cursor-default' : 'cursor-pointer'
          }`}
        >
          {sourceKind === 'mic' ? (
            <div className="w-full text-center text-[11px] font-mono text-zinc-500">
              Live microphone / line-in monitoring
            </div>
          ) : (
            <>
              {Array.from({ length: 90 }).map((_, idx) => {
                const peakIdx = Math.floor((idx / 90) * waveformPeaks.length);
                const val = waveformPeaks[peakIdx] || 0.08;
                const played = idx / 90 <= progress;
                return (
                  <div
                    key={idx}
                    className="flex-1 rounded-[1px]"
                    style={{
                      height: `${Math.max(12, Math.round(val * 86))}%`,
                      backgroundColor: played ? '#e59b2e' : '#30303a',
                    }}
                  />
                );
              })}
              <div
                className="absolute top-0 bottom-0 w-[1.5px] bg-[#f4f4f5] pointer-events-none"
                style={{ left: `${progress * 100}%` }}
              />
            </>
          )}
        </div>

        <span className="font-mono tabular-nums text-[11px] text-zinc-500 w-10 shrink-0">
          {sourceKind === 'mic' ? 'IN' : fmt(duration)}
        </span>
      </div>

      {/* Aspect Ratio Switcher */}
      <div className="flex items-center gap-0.5 p-0.5 bg-[#09090b] border border-[#26262d] rounded-md shrink-0">
        {(['16:9', '1:1', '9:16'] as AspectRatio[]).map((ratio) => (
          <button
            key={ratio}
            type="button"
            onClick={() => onAspectRatioChange(ratio)}
            className={`px-2 py-1 font-mono text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              aspectRatio === ratio
                ? 'bg-[#1e1e23] text-[#e59b2e]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {ratio}
          </button>
        ))}
      </div>

      {/* Volume */}
      <div className="hidden sm:flex items-center gap-2 shrink-0 w-[96px]">
        <button
          type="button"
          onClick={onToggleMute}
          title={isMuted ? 'Unmute' : 'Mute'}
          className="text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer shrink-0"
        >
          {isMuted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={isMuted ? 0 : volume}
          onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
          className="studio-slider"
          style={{
            background: `linear-gradient(to right, #a1a1aa 0%, #a1a1aa ${(isMuted ? 0 : volume) * 100}%, #26262d ${(isMuted ? 0 : volume) * 100}%, #26262d 100%)`,
          }}
        />
      </div>
    </div>
  );
};
