import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioEngine } from './audio/audioEngine';
import { BUILTIN_LOGOS } from './assets/defaultLogos';
import { ExportView } from './components/ExportView';
import { InspectorPanel } from './components/InspectorPanel';
import { LandingPage } from './components/LandingPage';
import { PluginView } from './components/PluginView';
import { PresetsView } from './components/PresetsView';
import { TransportBar } from './components/TransportBar';
import { exportSnapshotPng, exportVideoWithAudio } from './export/videoExporter';
import { BUILTIN_PRESETS, DEMO_TRACKS } from './presets/presets';
import type {
  AppView,
  AspectRatio,
  AudioParams,
  AudioSourceKind,
  ExportProgress,
  ExportSettings,
  LogoTransform,
  VisualizerPreset,
} from './types';
import { VisualizerEngine } from './visual/visualizerEngine';

const STORAGE_KEY = 'vizual11_custom_presets_v1';

const INITIAL_EXPORT_PROGRESS: ExportProgress = {
  phase: 'idle',
  currentFrame: 0,
  totalFrames: 0,
  percent: 0,
  elapsedSec: 0,
  etaSec: 0,
  encoderLabel: '',
  outputUrl: null,
  outputBlob: null,
  outputFilename: '',
  outputSizeBytes: 0,
  errorMessage: null,
};

function readCustomPresets(): VisualizerPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [customPresets, setCustomPresets] = useState<VisualizerPreset[]>(() => readCustomPresets());
  const allPresets = useMemo(() => [...BUILTIN_PRESETS, ...customPresets], [customPresets]);
  const [activePresetId, setActivePresetId] = useState<string>(BUILTIN_PRESETS[0].id);

  const [logo, setLogo] = useState<LogoTransform>({
    id: BUILTIN_LOGOS[0].id,
    name: BUILTIN_LOGOS[0].name,
    dataUrl: BUILTIN_LOGOS[0].dataUrl,
    isSvg: true,
    scale: 0.9,
    opacity: 1,
    offsetX: 0,
    offsetY: 0,
    invertColors: false,
    removeLightBg: false,
    bgThreshold: 0.84,
    blendMode: 'source-over',
    tintEnabled: true,
  });

  const [visual, setVisual] = useState(BUILTIN_PRESETS[0].visual);
  const [audioParams, setAudioParams] = useState<AudioParams>(BUILTIN_PRESETS[0].audio);

  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [sourceKind, setSourceKind] = useState<AudioSourceKind>('demo');
  const [selectedDemoId, setSelectedDemoId] = useState(DEMO_TRACKS[0].id);
  const [trackName, setTrackName] = useState(DEMO_TRACKS[0].title);
  const [duration, setDuration] = useState(DEMO_TRACKS[0].durationSec);
  const [currentTime, setCurrentTime] = useState(0);
  const [waveformPeaks, setWaveformPeaks] = useState<Float32Array>(() => new Float32Array(180));
  const [hasAudioBuffer, setHasAudioBuffer] = useState(false);
  const [meterLevels, setMeterLevels] = useState({ sub: 0.2, bass: 0.2, mid: 0.15, high: 0.12, transient: 0.08 });
  const [canvasDragActive, setCanvasDragActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    aspectRatio: '16:9',
    resolution: '1080p',
    fps: 30,
    bitrateMbps: 10,
    startSec: 0,
    endSec: 24,
    includeAudio: true,
    format: 'mp4',
  });
  const [exportProgress, setExportProgress] = useState<ExportProgress>(INITIAL_EXPORT_PROGRESS);

  const audioEngineRef = useRef<AudioEngine | null>(null);
  const visualizerRef = useRef<VisualizerEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Keep latest state in refs for smooth 60fps requestAnimationFrame loop without re-binding
  const logoRef = useRef(logo);
  const visualRef = useRef(visual);
  const audioParamsRef = useRef(audioParams);
  const viewRef = useRef(view);
  const aspectRef = useRef(aspectRatio);

  useEffect(() => {
    logoRef.current = logo;
  }, [logo]);
  useEffect(() => {
    visualRef.current = visual;
  }, [visual]);
  useEffect(() => {
    audioParamsRef.current = audioParams;
  }, [audioParams]);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  useEffect(() => {
    aspectRef.current = aspectRatio;
  }, [aspectRatio]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Initialize Audio & Visualizer Engines + default demo track
  useEffect(() => {
    const ae = new AudioEngine();
    const ve = new VisualizerEngine();
    audioEngineRef.current = ae;
    visualizerRef.current = ve;

    let cancelled = false;
    void ve.loadLogoImage(BUILTIN_LOGOS[0].dataUrl);
    void ae
      .loadDemoTrack(DEMO_TRACKS[0].id, DEMO_TRACKS[0].title)
      .then((buf) => {
        if (cancelled) return;
        setWaveformPeaks(new Float32Array(ae.waveformPeaks));
        setDuration(buf.duration);
        setHasAudioBuffer(true);
        setExportSettings((prev) => ({ ...prev, startSec: 0, endSec: Math.min(buf.duration, 24) }));
      })
      .catch(() => {
        if (!cancelled) showToast('Audio engine could not initialize demo track.');
      });

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      ae.dispose();
    };
  }, [showToast]);

  // Reload logo texture when logo.dataUrl changes
  useEffect(() => {
    const ve = visualizerRef.current;
    if (!ve) return;
    void ve.loadLogoImage(logo.dataUrl).catch(() => {
      showToast('Failed to decode logo image. Try a PNG or SVG file.');
    });
  }, [logo.dataUrl, showToast]);

  // Main 60fps animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const ae = audioEngineRef.current;
      const ve = visualizerRef.current;
      const canvas = canvasRef.current;

      if (ae && ve) {
        const analysis = ae.getAnalysisFrame(audioParamsRef.current, dt);
        const curTime = ae.getCurrentTime();

        if (viewRef.current === 'visualizer' && canvas && stageRef.current) {
          const rect = stageRef.current.getBoundingClientRect();
          const pad = 24;
          const availW = Math.max(200, rect.width - pad * 2);
          const availH = Math.max(160, rect.height - pad * 2);
          const ar = aspectRef.current === '16:9' ? 16 / 9 : aspectRef.current === '9:16' ? 9 / 16 : 1;
          let cssW = availW;
          let cssH = cssW / ar;
          if (cssH > availH) {
            cssH = availH;
            cssW = cssH * ar;
          }
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const pxW = Math.max(2, Math.round(cssW * dpr));
          const pxH = Math.max(2, Math.round(cssH * dpr));

          if (canvas.width !== pxW || canvas.height !== pxH) {
            canvas.width = pxW;
            canvas.height = pxH;
            canvas.style.width = `${Math.round(cssW)}px`;
            canvas.style.height = `${Math.round(cssH)}px`;
          }

          const ctx = canvas.getContext('2d');
          if (ctx) {
            ve.renderFrame(
              ctx,
              pxW,
              pxH,
              analysis,
              logoRef.current,
              visualRef.current,
              ae.isPlaying ? curTime : now / 1000,
              dt
            );
          }
        }

        // Throttle React HUD updates to ~18Hz to keep canvas silky smooth
        if (now - lastUiSync > 55) {
          lastUiSync = now;
          setCurrentTime(curTime);
          setIsPlaying(ae.isPlaying);
          setMeterLevels({
            sub: analysis.sub,
            bass: analysis.bass,
            mid: analysis.mid,
            high: analysis.high,
            transient: analysis.transient,
          });
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Spacebar shortcut for Play/Pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && view === 'visualizer') {
        e.preventDefault();
        const ae = audioEngineRef.current;
        if (!ae) return;
        if (ae.isPlaying) {
          ae.pause();
          setIsPlaying(false);
        } else {
          void ae.play().then(() => setIsPlaying(true));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view]);

  // Keep export aspect ratio synced when changed from transport bar
  const handleAspectRatioChange = useCallback((ratio: AspectRatio) => {
    setAspectRatio(ratio);
    setExportSettings((prev) => ({ ...prev, aspectRatio: ratio }));
  }, []);

  const handleTogglePlay = useCallback(() => {
    const ae = audioEngineRef.current;
    if (!ae) return;
    if (ae.isPlaying) {
      ae.pause();
      setIsPlaying(false);
    } else {
      void ae.play().then(() => setIsPlaying(true));
    }
  }, []);

  const handleToggleLoop = useCallback(() => {
    const ae = audioEngineRef.current;
    if (!ae) return;
    const next = !isLooping;
    ae.setLooping(next);
    setIsLooping(next);
  }, [isLooping]);

  const handleToggleMute = useCallback(() => {
    const ae = audioEngineRef.current;
    if (!ae) return;
    const next = !isMuted;
    ae.setMuted(next);
    setIsMuted(next);
  }, [isMuted]);

  const handleVolumeChange = useCallback((v: number) => {
    const ae = audioEngineRef.current;
    setVolume(v);
    if (ae) {
      ae.setVolume(v);
      if (v > 0 && ae.isMuted) {
        ae.setMuted(false);
        setIsMuted(false);
      }
    }
  }, []);

  const handleSeek = useCallback((timeSec: number) => {
    audioEngineRef.current?.seek(timeSec);
    setCurrentTime(timeSec);
  }, []);

  const handleSelectDemo = useCallback(
    async (trackId: string) => {
      const ae = audioEngineRef.current;
      const meta = DEMO_TRACKS.find((t) => t.id === trackId);
      if (!ae || !meta) return;
      const wasPlaying = ae.isPlaying;
      const buf = await ae.loadDemoTrack(meta.id, meta.title);
      setSelectedDemoId(meta.id);
      setSourceKind('demo');
      setTrackName(meta.title);
      setDuration(buf.duration);
      setCurrentTime(0);
      setWaveformPeaks(new Float32Array(ae.waveformPeaks));
      setHasAudioBuffer(true);
      setExportSettings((prev) => ({ ...prev, startSec: 0, endSec: buf.duration }));
      setVisual((prev) => ({ ...prev, titleText: prev.titleText ? meta.title : '' }));
      if (wasPlaying) {
        void ae.play();
      }
      showToast(`Loaded ${meta.title} (${meta.bpm} BPM)`);
    },
    [showToast]
  );

  const handleUploadAudio = useCallback(
    async (file: File) => {
      const ae = audioEngineRef.current;
      if (!ae) return;
      try {
        const buf = await ae.loadAudioFile(file);
        const cleanName = file.name.replace(/\.[^/.]+$/, '');
        setSourceKind('file');
        setTrackName(cleanName);
        setDuration(buf.duration);
        setCurrentTime(0);
        setWaveformPeaks(new Float32Array(ae.waveformPeaks));
        setHasAudioBuffer(true);
        setExportSettings((prev) => ({
          ...prev,
          startSec: 0,
          endSec: Math.min(buf.duration, 180),
        }));
        setVisual((prev) => ({ ...prev, titleText: cleanName }));
        await ae.play();
        setIsPlaying(true);
        showToast(`Playing ${cleanName}`);
      } catch {
        showToast('Could not decode audio file. Try MP3, WAV, M4A, or OGG.');
      }
    },
    [showToast]
  );

  const handleToggleMic = useCallback(async () => {
    const ae = audioEngineRef.current;
    if (!ae) return;
    if (ae.sourceKind === 'mic' && ae.isPlaying) {
      ae.disableMicrophone();
      setIsPlaying(false);
      await handleSelectDemo(selectedDemoId);
      return;
    }
    try {
      await ae.enableMicrophone();
      setSourceKind('mic');
      setTrackName('Live Audio Input');
      setIsPlaying(true);
      showToast('Live microphone input active');
    } catch {
      showToast('Microphone permission denied or unavailable.');
    }
  }, [handleSelectDemo, selectedDemoId, showToast]);

  const handleUploadLogo = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
        setLogo((prev) => ({
          ...prev,
          id: `custom-${Date.now()}`,
          name: file.name.replace(/\.[^/.]+$/, ''),
          dataUrl,
          isSvg,
          removeLightBg: !isSvg,
        }));
        visualizerRef.current?.resetSimulation();
        showToast(`Loaded logo: ${file.name}`);
      };
      reader.readAsDataURL(file);
    },
    [showToast]
  );

  const handleCanvasDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setCanvasDragActive(false);
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      if (file.type.startsWith('audio/') || /\.(mp3|wav|flac|ogg|m4a|aac)$/i.test(file.name)) {
        void handleUploadAudio(file);
      } else if (file.type.startsWith('image/') || file.name.toLowerCase().endsWith('.svg')) {
        handleUploadLogo(file);
      } else {
        showToast('Drop a PNG/SVG logo or an MP3/WAV/M4A audio file.');
      }
    },
    [handleUploadAudio, handleUploadLogo, showToast]
  );

  const handleApplyPreset = useCallback(
    (preset: VisualizerPreset) => {
      setActivePresetId(preset.id);
      setVisual({ ...preset.visual });
      setAudioParams({ ...preset.audio });
      visualizerRef.current?.resetSimulation();
      setView('visualizer');
      showToast(`Applied preset: ${preset.name}`);
    },
    [showToast]
  );

  const handleResetCurrent = useCallback(() => {
    const preset = allPresets.find((p) => p.id === activePresetId) || BUILTIN_PRESETS[0];
    setVisual({ ...preset.visual });
    setAudioParams({ ...preset.audio });
    visualizerRef.current?.resetSimulation();
    showToast(`Reset to ${preset.name}`);
  }, [activePresetId, allPresets, showToast]);

  const handleSavePreset = useCallback(
    (name: string, description: string) => {
      const preset: VisualizerPreset = {
        id: `custom-${Date.now()}`,
        name,
        category: 'Custom',
        description,
        visual: { ...visual },
        audio: { ...audioParams },
        createdAt: Date.now(),
      };
      const next = [preset, ...customPresets];
      setCustomPresets(next);
      setActivePresetId(preset.id);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // storage quota fallback ignored
      }
      showToast(`Saved preset: ${name}`);
    },
    [audioParams, customPresets, showToast, visual]
  );

  const handleDeleteCustomPreset = useCallback(
    (id: string) => {
      const next = customPresets.filter((p) => p.id !== id);
      setCustomPresets(next);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (activePresetId === id) {
        setActivePresetId(BUILTIN_PRESETS[0].id);
      }
    },
    [activePresetId, customPresets]
  );

  const handleExportPresetJson = useCallback(() => {
    const payload = {
      format: 'vizual11-preset',
      version: 1,
      name: visual.titleText || 'Vizual11 Patch',
      visual,
      audio: audioParams,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(payload.name || 'patch').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.vizual11.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, [audioParams, visual]);

  const handleImportPresetJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data.visual || !data.audio) {
          throw new Error('Invalid preset file');
        }
        handleSavePreset(
          String(data.name || file.name.replace(/\.json$/i, '')),
          'Imported preset patch'
        );
        setVisual({ ...data.visual });
        setAudioParams({ ...data.audio });
      } catch {
        showToast('Could not read preset JSON file.');
      }
    },
    [handleSavePreset, showToast]
  );

  const handleStartExport = useCallback(async () => {
    const ae = audioEngineRef.current;
    const buffer = ae?.getBuffer();
    if (!buffer) {
      showToast('Load an audio track before exporting video.');
      return;
    }

    if (exportProgress.outputUrl) {
      URL.revokeObjectURL(exportProgress.outputUrl);
    }

    const controller = new AbortController();
    abortRef.current = controller;

    // Pause live preview while rendering offline to free CPU/GPU
    if (ae?.isPlaying) {
      ae.pause();
      setIsPlaying(false);
    }

    setExportProgress({
      ...INITIAL_EXPORT_PROGRESS,
      phase: 'audio',
      encoderLabel: 'Preparing encoder...',
    });

    try {
      const result = await exportVideoWithAudio({
        audioBuffer: buffer,
        logo,
        visual,
        audioParams,
        settings: exportSettings,
        trackTitle: trackName,
        signal: controller.signal,
        onProgress: setExportProgress,
      });
      setExportProgress(result);
    } catch (err) {
      setExportProgress({
        ...INITIAL_EXPORT_PROGRESS,
        phase: 'error',
        errorMessage: err instanceof Error ? err.message : 'Export failed.',
      });
    }
  }, [audioParams, exportProgress.outputUrl, exportSettings, logo, showToast, trackName, visual]);

  const handleCancelExport = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleSnapshotPng = useCallback(async () => {
    try {
      await exportSnapshotPng(
        logo,
        visual,
        audioParams,
        audioEngineRef.current?.getBuffer() || null,
        currentTime,
        exportSettings.aspectRatio,
        exportSettings.resolution
      );
      showToast('Saved high-resolution PNG still');
    } catch {
      showToast('Could not generate PNG snapshot.');
    }
  }, [audioParams, currentTime, exportSettings.aspectRatio, exportSettings.resolution, logo, showToast, visual]);

  const navItems: { id: AppView; label: string }[] = [
    { id: 'home', label: 'Website' },
    { id: 'visualizer', label: 'Visualizer' },
    { id: 'presets', label: 'Presets' },
    { id: 'export', label: 'Export' },
    { id: 'plugin', label: 'VST3 / AU' },
  ];

  if (view === 'home') {
    return (
      <LandingPage
        onOpenStudio={() => setView('visualizer')}
        onOpenPluginSource={() => setView('plugin')}
      />
    );
  }

  return (
    <div className="h-screen w-full flex flex-col bg-[#09090b] text-[#f4f4f5] overflow-hidden">
      {/* Top Bar Contract: Zone 1 Brand Wordmark — Zone 2 5 Nav Links — Zone 3 Primary Action */}
      <header className="h-14 shrink-0 px-6 flex items-center justify-between gap-8 bg-[#111114] border-b border-[#26262d]">
        <button
          type="button"
          onClick={() => setView('home')}
          className="font-[var(--font-display)] text-lg font-semibold tracking-tight text-[#f4f4f5] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Vizual11
        </button>

        <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
          {navItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b ${
                  active
                    ? 'text-[#f4f4f5] border-[#e59b2e]'
                    : 'text-zinc-400 border-transparent hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => setView('export')}
          className="px-4 py-1.5 text-xs font-semibold rounded-md bg-[#e59b2e] hover:bg-[#f0b04e] text-[#09090b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Export MP4
        </button>
      </header>

      {/* Main Content Area */}
      {view === 'visualizer' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 flex flex-col lg:flex-row min-h-0">
            {/* Live Visualizer Stage */}
            <main
              ref={stageRef}
              onDragOver={(e) => {
                e.preventDefault();
                setCanvasDragActive(true);
              }}
              onDragLeave={() => setCanvasDragActive(false)}
              onDrop={handleCanvasDrop}
              className="flex-1 relative bg-[#09090b] flex items-center justify-center min-h-[280px] overflow-hidden select-none"
            >
              <canvas
                ref={canvasRef}
                className="rounded-sm border border-[#26262d] shadow-[0_24px_80px_rgba(0,0,0,0.65)] block"
              />

              {canvasDragActive && (
                <div className="absolute inset-4 rounded-lg border-2 border-dashed border-[#e59b2e] bg-[#09090b]/85 flex flex-col items-center justify-center gap-1 pointer-events-none">
                  <span className="text-sm font-medium text-[#e59b2e]">
                    Drop PNG/SVG logo or audio track
                  </span>
                  <span className="text-xs text-zinc-400">
                    Replaces active asset immediately
                  </span>
                </div>
              )}

              {toast && (
                <div className="absolute top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-[#16161a]/95 border border-[#363640] rounded-md text-xs text-zinc-200 pointer-events-none shadow-lg">
                  {toast}
                </div>
              )}
            </main>

            {/* Right Precision Parameter Rack */}
            <InspectorPanel
              logo={logo}
              visual={visual}
              audio={audioParams}
              meterLevels={meterLevels}
              onUpdateLogo={(patch) => setLogo((prev) => ({ ...prev, ...patch }))}
              onUpdateVisual={(patch) => setVisual((prev) => ({ ...prev, ...patch }))}
              onUpdateAudio={(patch) => setAudioParams((prev) => ({ ...prev, ...patch }))}
              onUploadLogo={handleUploadLogo}
              onResetCurrent={handleResetCurrent}
            />
          </div>

          <TransportBar
            isPlaying={isPlaying}
            isLooping={isLooping}
            isMuted={isMuted}
            volume={volume}
            currentTime={currentTime}
            duration={duration}
            trackName={trackName}
            sourceKind={sourceKind}
            selectedDemoId={selectedDemoId}
            waveformPeaks={waveformPeaks}
            aspectRatio={aspectRatio}
            onTogglePlay={handleTogglePlay}
            onToggleLoop={handleToggleLoop}
            onToggleMute={handleToggleMute}
            onSeek={handleSeek}
            onSelectDemo={handleSelectDemo}
            onUploadAudio={handleUploadAudio}
            onToggleMic={handleToggleMic}
            onVolumeChange={handleVolumeChange}
            onAspectRatioChange={handleAspectRatioChange}
          />
        </div>
      )}

      {view === 'presets' && (
        <PresetsView
          presets={allPresets}
          activePresetId={activePresetId}
          logoDataUrl={logo.dataUrl}
          onApplyPreset={handleApplyPreset}
          onSaveCurrentPreset={handleSavePreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onImportPresetJson={handleImportPresetJson}
          onExportCurrentPresetJson={handleExportPresetJson}
        />
      )}

      {view === 'export' && (
        <ExportView
          settings={exportSettings}
          progress={exportProgress}
          trackName={trackName}
          trackDuration={duration}
          logoName={logo.name}
          visualMode={visual.mode}
          hasAudioBuffer={hasAudioBuffer}
          onUpdateSettings={(patch) => {
            setExportSettings((prev) => ({ ...prev, ...patch }));
            if (patch.aspectRatio) setAspectRatio(patch.aspectRatio);
          }}
          onStartExport={handleStartExport}
          onCancelExport={handleCancelExport}
          onSnapshotPng={handleSnapshotPng}
        />
      )}

      {view === 'plugin' && <PluginView activeMode={visual.mode} />}
    </div>
  );
}
