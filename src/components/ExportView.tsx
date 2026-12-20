import React, { useMemo } from 'react';
import { Download, Film, Camera, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { getExportDimensions, isWebCodecsMp4Supported } from '../export/videoExporter';
import type { AspectRatio, ExportProgress, ExportSettings } from '../types';
import { StudioSlider } from './StudioSlider';

interface ExportViewProps {
  settings: ExportSettings;
  progress: ExportProgress;
  trackName: string;
  trackDuration: number;
  logoName: string;
  visualMode: string;
  hasAudioBuffer: boolean;
  onUpdateSettings: (patch: Partial<ExportSettings>) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
  onSnapshotPng: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const ExportView: React.FC<ExportViewProps> = ({
  settings,
  progress,
  trackName,
  trackDuration,
  logoName,
  visualMode,
  hasAudioBuffer,
  onUpdateSettings,
  onStartExport,
  onCancelExport,
  onSnapshotPng,
}) => {
  const webCodecsOk = useMemo(() => isWebCodecsMp4Supported(), []);
  const dims = useMemo(
    () => getExportDimensions(settings.aspectRatio, settings.resolution),
    [settings.aspectRatio, settings.resolution]
  );

  const clampedDuration = Math.max(0.5, Math.min(trackDuration, settings.endSec) - Math.max(0, settings.startSec));
  const estFrames = Math.ceil(clampedDuration * settings.fps);
  const estSizeMb = ((settings.bitrateMbps + (settings.includeAudio ? 0.192 : 0)) * clampedDuration) / 8;
  const isBusy = progress.phase === 'audio' || progress.phase === 'encoding' || progress.phase === 'muxing';

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#26262d] pb-5">
          <div>
            <h1 className="font-[var(--font-display)] text-2xl font-semibold text-zinc-100 tracking-tight">
              Export Video
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Render your reactive logo directly to H.264 + AAC MP4 with the track&apos;s audio, frame by frame.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={onSnapshotPng}
              className="px-3.5 py-2 text-xs font-medium text-zinc-200 border border-[#26262d] hover:border-[#363640] disabled:opacity-40 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              Save PNG Still
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Render Settings */}
          <div className="lg:col-span-7 bg-[#111114] border border-[#26262d] rounded-lg p-5 space-y-5">
            <div className="space-y-2.5">
              <label className="text-xs font-semibold text-zinc-200 block">Format & Codec</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onUpdateSettings({ format: 'mp4' })}
                  className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                    settings.format === 'mp4'
                      ? 'bg-[#1e1e23] border-[#e59b2e]'
                      : 'bg-[#16161a] border-[#26262d] hover:border-[#363640]'
                  }`}
                >
                  <div className="text-xs font-semibold text-zinc-100">MP4 (H.264 + AAC)</div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">
                    {webCodecsOk ? 'Hardware WebCodecs · Offline exact' : 'Falls back to WebM if unavailable'}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onUpdateSettings({ format: 'webm' })}
                  className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                    settings.format === 'webm'
                      ? 'bg-[#1e1e23] border-[#e59b2e]'
                      : 'bg-[#16161a] border-[#26262d] hover:border-[#363640]'
                  }`}
                >
                  <div className="text-xs font-semibold text-zinc-100">WebM (VP9 + Opus)</div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">Real-time browser capture</div>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#26262d]">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-200 block">Aspect Ratio</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['16:9', '1:1', '9:16'] as AspectRatio[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onUpdateSettings({ aspectRatio: ratio })}
                      className={`py-2 font-mono text-[11px] rounded border transition-colors cursor-pointer ${
                        settings.aspectRatio === ratio
                          ? 'bg-[#1e1e23] border-[#e59b2e] text-[#e59b2e]'
                          : 'bg-[#16161a] border-[#26262d] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-200 block">Resolution</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['720p', '1080p', '1440p'] as ExportSettings['resolution'][]).map((res) => (
                    <button
                      key={res}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onUpdateSettings({ resolution: res })}
                      className={`py-2 font-mono text-[11px] rounded border transition-colors cursor-pointer ${
                        settings.resolution === res
                          ? 'bg-[#1e1e23] border-[#e59b2e] text-[#e59b2e]'
                          : 'bg-[#16161a] border-[#26262d] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-200 block">Frame Rate</label>
                <div className="grid grid-cols-2 gap-1">
                  {([30, 60] as (30 | 60)[]).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onUpdateSettings({ fps })}
                      className={`py-2 font-mono text-[11px] rounded border transition-colors cursor-pointer ${
                        settings.fps === fps
                          ? 'bg-[#1e1e23] border-[#e59b2e] text-[#e59b2e]'
                          : 'bg-[#16161a] border-[#26262d] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {fps} fps
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-4 pt-4 border-t border-[#26262d]">
              <StudioSlider
                label="Target Video Bitrate"
                value={settings.bitrateMbps}
                min={3}
                max={24}
                step={1}
                defaultValue={10}
                formatValue={(v) => `${v} Mbps`}
                onChange={(v) => onUpdateSettings({ bitrateMbps: v })}
              />

              <div className="grid grid-cols-2 gap-4">
                <StudioSlider
                  label="Trim Start"
                  value={settings.startSec}
                  min={0}
                  max={Math.max(0.5, trackDuration - 0.5)}
                  step={0.5}
                  defaultValue={0}
                  formatValue={(v) => `${v.toFixed(1)} s`}
                  onChange={(v) =>
                    onUpdateSettings({
                      startSec: Math.min(v, settings.endSec - 0.5),
                    })
                  }
                />
                <StudioSlider
                  label="Trim End"
                  value={Math.min(trackDuration, settings.endSec)}
                  min={Math.min(trackDuration, settings.startSec + 0.5)}
                  max={Math.max(1, trackDuration)}
                  step={0.5}
                  defaultValue={trackDuration}
                  formatValue={(v) => `${v.toFixed(1)} s`}
                  onChange={(v) => onUpdateSettings({ endSec: v })}
                />
              </div>

              <label className="flex items-center justify-between pt-1 text-xs text-zinc-300 cursor-pointer">
                <span>Mux track audio into video file (AAC 192 kbps)</span>
                <input
                  type="checkbox"
                  checked={settings.includeAudio}
                  disabled={isBusy}
                  onChange={(e) => onUpdateSettings({ includeAudio: e.target.checked })}
                  className="accent-[#e59b2e]"
                />
              </label>
            </div>

            {!hasAudioBuffer && (
              <div className="flex items-center gap-2 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Load an audio file or switch to a built-in synth track before exporting video.</span>
              </div>
            )}

            <div className="pt-2 flex items-center gap-3">
              {isBusy ? (
                <button
                  type="button"
                  onClick={onCancelExport}
                  className="w-full py-2.5 px-4 text-xs font-semibold rounded-md border border-[#363640] text-zinc-200 hover:bg-[#1e1e23] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  Cancel Render
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!hasAudioBuffer}
                  onClick={onStartExport}
                  className="w-full py-2.5 px-4 text-xs font-semibold rounded-md bg-[#e59b2e] hover:bg-[#f0b04e] disabled:opacity-40 text-[#09090b] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Film className="w-4 h-4" />
                  Render {settings.format.toUpperCase()} ({dims.width}×{dims.height} · {clampedDuration.toFixed(1)}s)
                </button>
              )}
            </div>
          </div>

          {/* Right: Summary & Output Preview */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[#111114] border border-[#26262d] rounded-lg p-5 space-y-3">
              <h2 className="text-xs font-semibold text-zinc-200">Render Summary</h2>
              <dl className="space-y-2 text-xs">
                {[
                  ['Source Audio', trackName],
                  ['Logo Asset', logoName],
                  ['Visual Mode', visualMode],
                  ['Dimensions', `${dims.width} × ${dims.height} (${settings.aspectRatio})`],
                  ['Duration', `${clampedDuration.toFixed(1)} s · ${estFrames} frames`],
                  ['Estimated Size', `~${estSizeMb.toFixed(1)} MB`],
                ].map(([label, val]) => (
                  <div key={label} className="flex items-center justify-between gap-4 border-b border-[#26262d]/60 pb-2 last:border-b-0 last:pb-0">
                    <dt className="text-zinc-500">{label}</dt>
                    <dd className="font-mono tabular-nums text-zinc-200 truncate text-right">{val}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Progress / Result Card */}
            {progress.phase !== 'idle' && (
              <div className="bg-[#111114] border border-[#26262d] rounded-lg p-5 space-y-3.5">
                {isBusy && (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-200">
                        {progress.phase === 'audio'
                          ? 'Encoding AAC audio stream...'
                          : progress.phase === 'muxing'
                          ? 'Finalizing MP4 container...'
                          : `Rendering frame ${progress.currentFrame} of ${progress.totalFrames}`}
                      </span>
                      <span className="font-mono tabular-nums text-[#e59b2e]">{progress.percent}%</span>
                    </div>
                    <div className="w-full h-2 bg-[#09090b] rounded-full overflow-hidden border border-[#26262d]">
                      <div
                        className="h-full bg-[#e59b2e] transition-all duration-150"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 tabular-nums">
                      <span>{progress.encoderLabel}</span>
                      <span>ETA {progress.etaSec.toFixed(1)}s</span>
                    </div>
                  </>
                )}

                {progress.phase === 'done' && progress.outputUrl && (
                  <>
                    <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Export complete · {formatBytes(progress.outputSizeBytes)} · {progress.elapsedSec.toFixed(1)}s</span>
                    </div>
                    <video
                      src={progress.outputUrl}
                      controls
                      className="w-full rounded-md border border-[#26262d] bg-black max-h-64"
                    />
                    <a
                      href={progress.outputUrl}
                      download={progress.outputFilename}
                      className="w-full py-2.5 px-4 text-xs font-semibold rounded-md bg-[#f4f4f5] hover:bg-white text-[#09090b] flex items-center justify-center gap-2 transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      Download {progress.outputFilename}
                    </a>
                  </>
                )}

                {progress.phase === 'error' && (
                  <div className="flex items-start gap-2 text-xs text-red-400">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{progress.errorMessage || 'Video export failed in this browser.'}</span>
                  </div>
                )}

                {progress.phase === 'cancelled' && (
                  <p className="text-xs text-zinc-400">Export cancelled. Ready to render again.</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
