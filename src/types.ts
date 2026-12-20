export type VisualMode =
  | 'liquid'
  | 'halftone'
  | 'crt'
  | 'echo'
  | 'halo'
  | 'particles';

export type AspectRatio = '16:9' | '1:1' | '9:16';

export type BlendModeOption =
  | 'source-over'
  | 'screen'
  | 'lighter'
  | 'difference'
  | 'exclusion';

export type AudioSourceKind = 'demo' | 'file' | 'mic';

export type AppView = 'home' | 'visualizer' | 'presets' | 'export' | 'plugin';

export interface LogoTransform {
  id: string;
  name: string;
  dataUrl: string;
  isSvg: boolean;
  scale: number; // 0.25 to 1.35
  opacity: number; // 0 to 1
  offsetX: number; // -0.4 to 0.4
  offsetY: number; // -0.4 to 0.4
  invertColors: boolean;
  removeLightBg: boolean; // luminance key white -> alpha
  bgThreshold: number; // 0.55 to 0.98
  blendMode: BlendModeOption;
  tintEnabled: boolean;
}

export interface VisualParams {
  mode: VisualMode;
  intensity: number; // 0 to 2
  distortion: number; // 0 to 1.5
  density: number; // 0.2 to 2 (grid density / ring count / particle count)
  glow: number; // 0 to 1.5
  chromaticSplit: number; // 0 to 1.5
  feedback: number; // 0 to 0.95 (echo persistence / trails)
  grain: number; // 0 to 0.6
  vignette: number; // 0 to 1
  logoPulse: number; // 0 to 1 (scale punch on bass)
  speed: number; // 0.1 to 2.5
  bgStyle: 'solid' | 'radial' | 'mesh' | 'grid';
  bgColor: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  overlayTimecode: boolean;
  overlaySpectrum: boolean;
  titleText: string;
  subtitleText: string;
}

export interface AudioParams {
  reactivity: number; // 0.2 to 3.0
  attack: number; // 0.1 to 0.95
  release: number; // 0.05 to 0.95
  bassWeight: number; // 0 to 2
  midWeight: number; // 0 to 2
  highWeight: number; // 0 to 2
  transientBoost: number; // 0 to 2
}

export interface VisualizerPreset {
  id: string;
  name: string;
  category: 'Photism' | 'Analog' | 'Minimal' | 'Club' | 'Custom';
  description: string;
  visual: VisualParams;
  audio: AudioParams;
  createdAt?: number;
}

export interface AudioAnalysisFrame {
  sub: number; // 0..1
  bass: number; // 0..1
  mid: number; // 0..1
  high: number; // 0..1
  energy: number; // 0..1
  transient: number; // 0..1 (peaks on kick/snare hit)
  spectrum: Float32Array; // 64 normalized frequency bars
  waveform: Float32Array; // 128 time-domain samples (-1..1)
}

export interface DemoTrackInfo {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  durationSec: number;
  genre: string;
}

export interface ExportSettings {
  aspectRatio: AspectRatio;
  resolution: '720p' | '1080p' | '1440p';
  fps: 30 | 60;
  bitrateMbps: number;
  startSec: number;
  endSec: number;
  includeAudio: boolean;
  format: 'mp4' | 'webm';
}

export interface ExportProgress {
  phase: 'idle' | 'audio' | 'encoding' | 'muxing' | 'done' | 'error' | 'cancelled';
  currentFrame: number;
  totalFrames: number;
  percent: number;
  elapsedSec: number;
  etaSec: number;
  encoderLabel: string;
  outputUrl: string | null;
  outputBlob: Blob | null;
  outputFilename: string;
  outputSizeBytes: number;
  errorMessage: string | null;
}

export interface PluginBuildConfig {
  pluginName: string;
  manufacturer: string;
  manufacturerCode: string; // 4 chars
  pluginCode: string; // 4 chars
  bundleId: string;
  version: string;
  formats: ('VST3' | 'AU' | 'Standalone')[];
  defaultMode: VisualMode;
  fftOrder: 10 | 11 | 12;
  targetFps: 60 | 120;
  includeFfmpegExporter: boolean;
  includeSvgRasterizer: boolean;
}
