import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { OfflineAudioAnalyzer } from '../audio/fft';
import type {
  AspectRatio,
  AudioParams,
  ExportProgress,
  ExportSettings,
  LogoTransform,
  VisualParams,
} from '../types';
import { VisualizerEngine } from '../visual/visualizerEngine';

export function getExportDimensions(
  aspectRatio: AspectRatio,
  resolution: ExportSettings['resolution']
): { width: number; height: number } {
  const shortSide = resolution === '720p' ? 720 : resolution === '1080p' ? 1080 : 1440;
  let w = shortSide;
  let h = shortSide;
  if (aspectRatio === '16:9') {
    h = shortSide;
    w = Math.round((shortSide * 16) / 9);
  } else if (aspectRatio === '9:16') {
    w = shortSide;
    h = Math.round((shortSide * 16) / 9);
  } else {
    w = shortSide;
    h = shortSide;
  }
  // H.264 requires even dimensions
  return {
    width: w % 2 === 0 ? w : w + 1,
    height: h % 2 === 0 ? h : h + 1,
  };
}

export function isWebCodecsMp4Supported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'VideoEncoder' in window &&
    'VideoFrame' in window &&
    'AudioEncoder' in window &&
    'AudioData' in window
  );
}

async function pickSupportedVideoCodec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<string | null> {
  if (!('VideoEncoder' in window)) return null;
  const candidates = [
    'avc1.640033', // High L5.1
    'avc1.64002a', // High L4.2
    'avc1.640028', // High L4.0
    'avc1.4d002a', // Main L4.2
    'avc1.4d0028', // Main L4.0
    'avc1.42001f', // Baseline L3.1
  ];
  for (const codec of candidates) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        framerate: fps,
        bitrate,
      });
      if (res.supported) return codec;
    } catch {
      // continue trying next profile
    }
  }
  return null;
}

async function isAacSupported(sampleRate: number, channels: number): Promise<boolean> {
  if (!('AudioEncoder' in window)) return false;
  try {
    const res = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate: 192_000,
    });
    return Boolean(res.supported);
  } catch {
    return false;
  }
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'vizual11-visual'
  );
}

export async function exportSnapshotPng(
  logo: LogoTransform,
  visual: VisualParams,
  audioParams: AudioParams,
  audioBuffer: AudioBuffer | null,
  timeSec: number,
  aspectRatio: AspectRatio,
  resolution: ExportSettings['resolution']
): Promise<void> {
  const { width, height } = getExportDimensions(aspectRatio, resolution);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const engine = new VisualizerEngine();
  await engine.loadLogoImage(logo.dataUrl);

  const analyzer = new OfflineAudioAnalyzer();
  const frame = audioBuffer
    ? analyzer.analyzeAt(audioBuffer, timeSec, audioParams)
    : {
        sub: 0.45,
        bass: 0.42,
        mid: 0.34,
        high: 0.28,
        energy: 0.38,
        transient: 0.35,
        spectrum: new Float32Array(64).map((_, i) => 0.25 + 0.55 * Math.exp(-i / 18) * (0.6 + 0.4 * Math.sin(i * 0.4))),
        waveform: new Float32Array(128),
      };

  engine.renderFrame(ctx, width, height, frame, logo, visual, timeSec, 1 / 60);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to encode PNG snapshot.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFilename(visual.titleText || logo.name)}-${width}x${height}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function exportVideoWithAudio(options: {
  audioBuffer: AudioBuffer;
  logo: LogoTransform;
  visual: VisualParams;
  audioParams: AudioParams;
  settings: ExportSettings;
  trackTitle: string;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportProgress> {
  const { audioBuffer, logo, visual, audioParams, settings, trackTitle, signal, onProgress } = options;
  const startWall = performance.now();
  const { width, height } = getExportDimensions(settings.aspectRatio, settings.resolution);
  const startSec = Math.max(0, Math.min(audioBuffer.duration - 0.5, settings.startSec));
  const endSec = Math.max(startSec + 0.5, Math.min(audioBuffer.duration, settings.endSec));
  const durationSec = endSec - startSec;
  const fps = settings.fps;
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const videoBitrate = settings.bitrateMbps * 1_000_000;

  const baseName = `${sanitizeFilename(trackTitle || visual.titleText || logo.name)}-${width}x${height}-${fps}fps`;

  const codec =
    settings.format === 'mp4'
      ? await pickSupportedVideoCodec(width, height, fps, videoBitrate)
      : null;

  const channels = Math.min(2, audioBuffer.numberOfChannels);
  const sampleRate = audioBuffer.sampleRate;
  const aacOk = settings.includeAudio ? await isAacSupported(sampleRate, channels) : false;

  // Prefer true deterministic offline MP4 (H.264 + AAC) via WebCodecs + mp4-muxer
  if (settings.format === 'mp4' && codec && (aacOk || !settings.includeAudio)) {
    return await exportWithWebCodecsMp4({
      audioBuffer,
      logo,
      visual,
      audioParams,
      width,
      height,
      fps,
      startSec,
      durationSec,
      totalFrames,
      videoBitrate,
      videoCodec: codec,
      includeAudio: settings.includeAudio && aacOk,
      sampleRate,
      channels,
      filename: `${baseName}.mp4`,
      startWall,
      signal,
      onProgress,
    });
  }

  // Seamless fallback: real-time MediaRecorder (WebM VP9/Opus or MP4)
  return await exportWithMediaRecorder({
    audioBuffer,
    logo,
    visual,
    audioParams,
    width,
    height,
    fps,
    startSec,
    durationSec,
    totalFrames,
    videoBitrate,
    includeAudio: settings.includeAudio,
    filename: settings.format === 'mp4' ? `${baseName}.webm` : `${baseName}.webm`,
    startWall,
    signal,
    onProgress,
  });
}

async function exportWithWebCodecsMp4(cfg: {
  audioBuffer: AudioBuffer;
  logo: LogoTransform;
  visual: VisualParams;
  audioParams: AudioParams;
  width: number;
  height: number;
  fps: number;
  startSec: number;
  durationSec: number;
  totalFrames: number;
  videoBitrate: number;
  videoCodec: string;
  includeAudio: boolean;
  sampleRate: number;
  channels: number;
  filename: string;
  startWall: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportProgress> {
  const {
    audioBuffer,
    logo,
    visual,
    audioParams,
    width,
    height,
    fps,
    startSec,
    durationSec,
    totalFrames,
    videoBitrate,
    videoCodec,
    includeAudio,
    sampleRate,
    channels,
    filename,
    startWall,
    signal,
    onProgress,
  } = cfg;

  const encoderLabel = includeAudio
    ? `WebCodecs H.264 + AAC · MP4`
    : `WebCodecs H.264 (video only) · MP4`;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    audio: includeAudio
      ? {
          codec: 'aac',
          sampleRate,
          numberOfChannels: channels,
        }
      : undefined,
    fastStart: 'in-memory',
  });

  let encodeError: string | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err.message || 'Video encoder failed.';
    },
  });

  videoEncoder.configure({
    codec: videoCodec,
    width,
    height,
    bitrate: videoBitrate,
    framerate: fps,
    latencyMode: 'quality',
  });

  let audioEncoder: AudioEncoder | null = null;
  if (includeAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err.message || 'Audio encoder failed.';
      },
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate: 192_000,
    });
  }

  // Step 1: Encode audio slice as AAC
  if (audioEncoder && includeAudio) {
    onProgress({
      phase: 'audio',
      currentFrame: 0,
      totalFrames,
      percent: 4,
      elapsedSec: (performance.now() - startWall) / 1000,
      etaSec: 0,
      encoderLabel,
      outputUrl: null,
      outputBlob: null,
      outputFilename: filename,
      outputSizeBytes: 0,
      errorMessage: null,
    });

    const startSample = Math.floor(startSec * sampleRate);
    const totalSamples = Math.min(
      audioBuffer.length - startSample,
      Math.floor(durationSec * sampleRate)
    );
    const chunkSize = 4096;
    const chData: Float32Array[] = [];
    for (let c = 0; c < channels; c++) {
      chData.push(audioBuffer.getChannelData(c));
    }

    for (let offset = 0; offset < totalSamples; offset += chunkSize) {
      if (signal.aborted || encodeError) break;
      const frames = Math.min(chunkSize, totalSamples - offset);
      const planar = new Float32Array(frames * channels);
      for (let c = 0; c < channels; c++) {
        planar.set(chData[c].subarray(startSample + offset, startSample + offset + frames), c * frames);
      }
      const timestampUs = Math.round((offset / sampleRate) * 1_000_000);
      const data = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: timestampUs,
        data: planar,
      });
      audioEncoder.encode(data);
      data.close();

      if (offset % (chunkSize * 16) === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (!signal.aborted && !encodeError) {
      await audioEncoder.flush();
    }
    audioEncoder.close();
  }

  // Step 2: Render & encode each visual frame deterministically
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const engine = new VisualizerEngine();
  await engine.loadLogoImage(logo.dataUrl);
  engine.resetSimulation();

  const analyzer = new OfflineAudioAnalyzer();
  const dt = 1 / fps;
  const frameDurationUs = Math.round(1_000_000 / fps);

  for (let i = 0; i < totalFrames; i++) {
    if (signal.aborted) {
      videoEncoder.close();
      return {
        phase: 'cancelled',
        currentFrame: i,
        totalFrames,
        percent: 0,
        elapsedSec: (performance.now() - startWall) / 1000,
        etaSec: 0,
        encoderLabel,
        outputUrl: null,
        outputBlob: null,
        outputFilename: filename,
        outputSizeBytes: 0,
        errorMessage: null,
      };
    }
    if (encodeError) {
      videoEncoder.close();
      throw new Error(encodeError);
    }

    const t = startSec + i * dt;
    const analysis = analyzer.analyzeAt(audioBuffer, t, audioParams);
    engine.renderFrame(ctx, width, height, analysis, logo, visual, t, dt);

    const frame = new VideoFrame(canvas, {
      timestamp: i * frameDurationUs,
      duration: frameDurationUs,
    });
    videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();

    // Prevent encoder queue overflow
    while (videoEncoder.encodeQueueSize > 10 && !signal.aborted) {
      await new Promise((r) => setTimeout(r, 8));
    }

    if (i % 3 === 0 || i === totalFrames - 1) {
      const elapsed = (performance.now() - startWall) / 1000;
      const doneRatio = (i + 1) / totalFrames;
      const eta = doneRatio > 0.02 ? (elapsed / doneRatio) * (1 - doneRatio) : 0;
      onProgress({
        phase: 'encoding',
        currentFrame: i + 1,
        totalFrames,
        percent: Math.min(96, Math.round(8 + doneRatio * 88)),
        elapsedSec: elapsed,
        etaSec: eta,
        encoderLabel,
        outputUrl: null,
        outputBlob: null,
        outputFilename: filename,
        outputSizeBytes: 0,
        errorMessage: null,
      });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  onProgress({
    phase: 'muxing',
    currentFrame: totalFrames,
    totalFrames,
    percent: 98,
    elapsedSec: (performance.now() - startWall) / 1000,
    etaSec: 0,
    encoderLabel,
    outputUrl: null,
    outputBlob: null,
    outputFilename: filename,
    outputSizeBytes: 0,
    errorMessage: null,
  });

  await videoEncoder.flush();
  videoEncoder.close();
  muxer.finalize();

  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  const url = URL.createObjectURL(blob);

  return {
    phase: 'done',
    currentFrame: totalFrames,
    totalFrames,
    percent: 100,
    elapsedSec: (performance.now() - startWall) / 1000,
    etaSec: 0,
    encoderLabel,
    outputUrl: url,
    outputBlob: blob,
    outputFilename: filename,
    outputSizeBytes: blob.size,
    errorMessage: null,
  };
}

async function exportWithMediaRecorder(cfg: {
  audioBuffer: AudioBuffer;
  logo: LogoTransform;
  visual: VisualParams;
  audioParams: AudioParams;
  width: number;
  height: number;
  fps: number;
  startSec: number;
  durationSec: number;
  totalFrames: number;
  videoBitrate: number;
  includeAudio: boolean;
  filename: string;
  startWall: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportProgress> {
  const {
    audioBuffer,
    logo,
    visual,
    audioParams,
    width,
    height,
    fps,
    startSec,
    durationSec,
    totalFrames,
    videoBitrate,
    includeAudio,
    filename,
    startWall,
    signal,
    onProgress,
  } = cfg;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const engine = new VisualizerEngine();
  await engine.loadLogoImage(logo.dataUrl);
  engine.resetSimulation();
  const analyzer = new OfflineAudioAnalyzer();

  const canvasStream = canvas.captureStream(fps);
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  await audioCtx.resume();
  const dest = audioCtx.createMediaStreamDestination();
  const source = audioCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(dest);

  const tracks = [...canvasStream.getVideoTracks()];
  if (includeAudio) {
    tracks.push(...dest.stream.getAudioTracks());
  }
  const combined = new MediaStream(tracks);

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const encoderLabel = `MediaRecorder Real-Time · ${mimeType.includes('vp9') ? 'VP9' : 'VP8'} WebM`;

  const recorder = new MediaRecorder(combined, {
    mimeType: mimeType || undefined,
    videoBitsPerSecond: videoBitrate,
    audioBitsPerSecond: 192_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
  });

  recorder.start(250);
  source.start(0, startSec, durationSec);

  const renderStart = performance.now();
  await new Promise<void>((resolve) => {
    let lastT = startSec;
    const tick = () => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const elapsedSec = (performance.now() - renderStart) / 1000;
      const t = startSec + elapsedSec;
      if (elapsedSec >= durationSec) {
        resolve();
        return;
      }
      const dt = Math.max(0.001, Math.min(0.05, t - lastT));
      lastT = t;
      const frame = analyzer.analyzeAt(audioBuffer, t, audioParams);
      engine.renderFrame(ctx, width, height, frame, logo, visual, t, dt);

      const curFrame = Math.min(totalFrames, Math.floor(elapsedSec * fps));
      onProgress({
        phase: 'encoding',
        currentFrame: curFrame,
        totalFrames,
        percent: Math.min(97, Math.round((elapsedSec / durationSec) * 97)),
        elapsedSec: (performance.now() - startWall) / 1000,
        etaSec: Math.max(0, durationSec - elapsedSec),
        encoderLabel,
        outputUrl: null,
        outputBlob: null,
        outputFilename: filename,
        outputSizeBytes: 0,
        errorMessage: null,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  try {
    source.stop();
  } catch {
    // already finished
  }
  recorder.stop();
  const blob = await stopped;
  await audioCtx.close();

  if (signal.aborted) {
    return {
      phase: 'cancelled',
      currentFrame: 0,
      totalFrames,
      percent: 0,
      elapsedSec: (performance.now() - startWall) / 1000,
      etaSec: 0,
      encoderLabel,
      outputUrl: null,
      outputBlob: null,
      outputFilename: filename,
      outputSizeBytes: 0,
      errorMessage: null,
    };
  }

  const url = URL.createObjectURL(blob);
  return {
    phase: 'done',
    currentFrame: totalFrames,
    totalFrames,
    percent: 100,
    elapsedSec: (performance.now() - startWall) / 1000,
    etaSec: 0,
    encoderLabel,
    outputUrl: url,
    outputBlob: blob,
    outputFilename: filename,
    outputSizeBytes: blob.size,
    errorMessage: null,
  };
}
