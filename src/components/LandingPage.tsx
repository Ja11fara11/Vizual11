import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, ArrowRight, Check } from 'lucide-react';
import { BUILTIN_LOGOS } from '../assets/defaultLogos';
import { downloadPlatformBundle, type PlatformId } from '../plugin/juceGenerator';
import { BUILTIN_PRESETS } from '../presets/presets';
import { VisualizerEngine } from '../visual/visualizerEngine';

interface LandingPageProps {
  onOpenStudio: () => void;
}

interface PlatformOption {
  id: PlatformId;
  label: string;
  arch: string;
  formats: string;
  packageName: string;
  scriptName: string;
  note: string;
}

const PLATFORMS: PlatformOption[] = [
  {
    id: 'macos',
    label: 'macOS',
    arch: 'Apple Silicon & Intel (Universal)',
    formats: 'VST3 · AU · Standalone',
    packageName: 'Vizual11-macOS-Universal-Installer.zip',
    scriptName: 'install-macos.sh',
    note: 'macOS 11 or later',
  },
  {
    id: 'windows',
    label: 'Windows',
    arch: '64-bit (x64)',
    formats: 'VST3 · Standalone (.exe)',
    packageName: 'Vizual11-Windows-x64-Installer.zip',
    scriptName: 'Vizual11.iss + install-windows.ps1',
    note: 'Windows 10 / 11 · Inno Setup EXE',
  },
  {
    id: 'linux',
    label: 'Linux',
    arch: '64-bit (x86_64)',
    formats: 'VST3 · Standalone',
    packageName: 'Vizual11-Linux-x64-Installer.zip',
    scriptName: 'install-linux.sh',
    note: 'Ubuntu 22.04+ or equivalent',
  },
];

function detectPlatform(): PlatformId {
  if (typeof navigator === 'undefined') return 'macos';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('linux')) return 'linux';
  return 'macos';
}

const RELEASE_ASSETS: Record<PlatformId, string> = {
  windows: 'Vizual11-Setup-1.0.0.exe',
  macos: 'Vizual11-macOS-VST3-AU-Standalone.zip',
  linux: 'Vizual11-Linux-VST3-Standalone.zip',
};

function getGitHubReleaseUrl(platform: PlatformId): string | null {
  if (typeof window === 'undefined') return null;
  const hostMatch = window.location.hostname.match(/^([^.]+)\.github\.io$/i);
  if (!hostMatch) return null;
  const owner = hostMatch[1];
  const segments = window.location.pathname.split('/').filter(Boolean);
  const repo = segments[0] || owner;
  return `https://github.com/${owner}/${repo}/releases/latest/download/${RELEASE_ASSETS[platform]}`;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenStudio,
}) => {
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformId>(() => detectPlatform());
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloading, setDownloading] = useState<PlatformId | null>(null);
  const [lastDownloaded, setLastDownloaded] = useState<PlatformId | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const activePlatform = PLATFORMS.find((p) => p.id === selectedPlatform) || PLATFORMS[0];

  // Close platform menu on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Subtle monochrome live preview inside the framed showcase
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const engine = new VisualizerEngine();
    let rafId = 0;
    let alive = true;
    const logo = {
      id: BUILTIN_LOGOS[0].id,
      name: BUILTIN_LOGOS[0].name,
      dataUrl: BUILTIN_LOGOS[0].dataUrl,
      isSvg: true,
      scale: 0.86,
      opacity: 1,
      offsetX: 0,
      offsetY: 0,
      invertColors: false,
      removeLightBg: false,
      bgThreshold: 0.84,
      blendMode: 'source-over' as const,
      tintEnabled: true,
    };
    const visual = {
      ...BUILTIN_PRESETS[0].visual,
      mode: 'halftone' as const,
      bgStyle: 'solid' as const,
      bgColor: '#111111',
      primaryColor: '#f2f1ed',
      secondaryColor: '#9c9a94',
      accentColor: '#f2f1ed',
      glow: 0.25,
      chromaticSplit: 0.08,
      grain: 0.08,
      vignette: 0.25,
      overlayTimecode: false,
      overlaySpectrum: true,
      titleText: '',
      subtitleText: '',
    };

    const start = async () => {
      await engine.loadLogoImage(logo.dataUrl);
      let last = performance.now();
      const spectrum = new Float32Array(64);
      const waveform = new Float32Array(128);

      const frame = (now: number) => {
        if (!alive) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
        last = now;
        const t = now / 1000;
        const beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 1.9)), 5);
        for (let i = 0; i < 64; i++) {
          spectrum[i] =
            0.08 +
            0.52 * Math.exp(-i / 18) * (0.28 + 0.72 * beat) +
            0.08 * Math.sin(t * 3.1 + i * 0.42);
        }

        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.max(2, Math.round(rect.width * dpr));
        const h = Math.max(2, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          engine.renderFrame(
            ctx,
            w,
            h,
            {
              sub: 0.22 + beat * 0.52,
              bass: 0.2 + beat * 0.46,
              mid: 0.18 + Math.sin(t * 1.4) * 0.1,
              high: 0.14 + Math.cos(t * 2.2) * 0.08,
              energy: 0.2 + beat * 0.4,
              transient: beat * 0.75,
              spectrum,
              waveform,
            },
            logo,
            visual,
            t,
            dt
          );
        }
        rafId = requestAnimationFrame(frame);
      };
      rafId = requestAnimationFrame(frame);
    };

    void start();
    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
    };
  }, []);

  const handleDownload = async (platform: PlatformId) => {
    setMenuOpen(false);
    const releaseUrl = getGitHubReleaseUrl(platform);
    if (releaseUrl) {
      const a = document.createElement('a');
      a.href = releaseUrl;
      a.download = RELEASE_ASSETS[platform];
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setLastDownloaded(platform);
      return;
    }
    setDownloading(platform);
    try {
      await downloadPlatformBundle(platform);
      setLastDownloaded(platform);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f4f0] text-[#141414] flex flex-col">
      {/* Top Bar Contract: Single wordmark — 4 text links — 1 primary action */}
      <header className="w-full border-b border-[#dad8d0] bg-[#f5f4f0] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-[var(--font-display)] text-base font-semibold tracking-tight text-[#141414] whitespace-nowrap shrink-0"
          >
            Vizual11
          </a>

          <nav className="hidden sm:flex items-center gap-6 text-sm text-[#57564f]">
            <a href="#top" className="hover:text-[#141414] transition-colors whitespace-nowrap shrink-0">
              Overview
            </a>
            <a href="#download" className="hover:text-[#141414] transition-colors whitespace-nowrap shrink-0">
              Download
            </a>
            <button
              type="button"
              onClick={onOpenStudio}
              className="hover:text-[#141414] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Web Studio
            </button>
          </nav>

          <a
            href="#download"
            className="px-3.5 py-1.5 text-xs font-medium bg-[#141414] text-[#f5f4f0] hover:bg-[#2c2c2a] rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            Download
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="max-w-5xl mx-auto px-6 pt-16 pb-12 md:pt-24 md:pb-16">
          <div className="max-w-2xl space-y-5">
            <h1
              className="font-[var(--font-display)] font-semibold tracking-tight text-[#141414] leading-[1.08]"
              style={{ fontSize: 'clamp(2.25rem, 4.4vw, 3.35rem)', textWrap: 'balance' }}
            >
              Audio-reactive logo visuals, built for DAWs and video export.
            </h1>

            <p className="text-[16px] leading-[1.6] text-[#52514b] max-w-[54ch]">
              Vizual11 turns any PNG or SVG logo into audio-reactive visuals in real time.
              Use it as a VST3 or AU plugin, run it standalone, and render directly to MP4
              with your track&apos;s audio.
            </p>

            {/* Primary Download Split Button + Quiet Web Studio Link */}
            <div className="pt-2 flex flex-wrap items-center gap-4">
              <div ref={menuRef} className="relative inline-flex">
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => void handleDownload(selectedPlatform)}
                  className="h-11 px-5 bg-[#141414] hover:bg-[#2a2a28] disabled:opacity-60 text-[#f5f4f0] text-sm font-medium rounded-l-sm flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {lastDownloaded === selectedPlatform ? (
                    <Check className="w-4 h-4 shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {downloading === selectedPlatform
                      ? `Preparing ${activePlatform.label}...`
                      : `Download for ${activePlatform.label}`}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Choose platform"
                  onClick={() => setMenuOpen((open) => !open)}
                  className="h-11 px-2.5 bg-[#141414] hover:bg-[#2a2a28] text-[#f5f4f0] border-l border-[#3a3a36] rounded-r-sm flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-72 bg-[#ffffff] border border-[#dad8d0] rounded-sm shadow-sm py-1 z-30">
                    {PLATFORMS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedPlatform(p.id);
                          void handleDownload(p.id);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#f5f4f0] transition-colors cursor-pointer flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-medium text-[#141414]">{p.label}</div>
                          <div className="text-xs text-[#696861] mt-0.5">{p.arch}</div>
                        </div>
                        <span className="font-mono text-[11px] text-[#696861] whitespace-nowrap mt-0.5">
                          {p.formats.split(' · ')[0]}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenStudio}
                className="h-11 px-2 text-sm font-medium text-[#141414] hover:text-[#52514b] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Open web studio</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#696861] font-mono tabular-nums">
              Version 1.0.0 · {activePlatform.formats} · {activePlatform.note}
            </p>
          </div>

          {/* Flat Single-Surface Live Preview Frame */}
          <div className="mt-12 border border-[#dad8d0] bg-[#111111] rounded-sm overflow-hidden">
            <div className="aspect-[16/9] w-full relative">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-full block"
              />
            </div>
          </div>
          <p className="text-xs text-[#696861] mt-2.5">
            Live halftone preview. Drop your own PNG or SVG logo inside the web studio or desktop plugin.
          </p>
        </section>

        {/* Downloads Table */}
        <section id="download" className="max-w-5xl mx-auto px-6 py-14 border-t border-[#dad8d0]">
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 mb-8">
            <h2 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#141414]">
              Installers
            </h2>
            <p className="text-xs text-[#696861]">
              Each archive includes the native project and installer script for your OS.
            </p>
          </div>

          <div className="border-t border-[#dad8d0] divide-y divide-[#dad8d0]">
            {PLATFORMS.map((p) => (
              <div
                key={p.id}
                className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-base font-medium text-[#141414]">{p.label}</span>
                    <span className="text-xs text-[#696861]">{p.arch}</span>
                  </div>
                  <div className="text-xs text-[#696861] font-mono tabular-nums">
                    {p.formats} · includes {p.scriptName}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => void handleDownload(p.id)}
                  className="px-4 py-2 text-xs font-medium border border-[#141414] text-[#141414] hover:bg-[#141414] hover:text-[#f5f4f0] disabled:opacity-50 rounded-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  {lastDownloaded === p.id ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {downloading === p.id
                      ? 'Preparing...'
                      : lastDownloaded === p.id
                      ? 'Downloaded'
                      : `Download ${p.label}`}
                  </span>
                </button>
              </div>
            ))}

            {/* Browser row */}
            <div className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-base font-medium text-[#141414]">Web Studio</span>
                  <span className="text-xs text-[#696861]">Chrome, Edge, Safari, Firefox</span>
                </div>
                <div className="text-xs text-[#696861] font-mono tabular-nums">
                  No installation · Local audio analysis &amp; MP4 export
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenStudio}
                className="px-4 py-2 text-xs font-medium bg-[#141414] text-[#f5f4f0] hover:bg-[#2a2a28] rounded-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <span>Launch Studio</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <p className="text-xs text-[#696861] mt-6 leading-relaxed max-w-[68ch]">
            When served from GitHub Pages, each button downloads the compiled release directly (<span className="font-mono">Vizual11-Setup-1.0.0.exe</span> for Windows, plus macOS and Linux bundles from GitHub Releases). Inside this preview it downloads the build kit ZIP.
          </p>
        </section>

        {/* Simple Specifications */}
        <section className="max-w-5xl mx-auto px-6 py-12 border-t border-[#dad8d0]">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-[#141414]">Logo Input</h3>
              <p className="text-sm text-[#57564f] leading-relaxed">
                Import transparent PNG, SVG, JPG, or WebP marks. Built-in luminance keying strips white backgrounds automatically.
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-[#141414]">Six Visual Modes</h3>
              <p className="text-sm text-[#57564f] leading-relaxed">
                Halftone matrix, liquid slice displacement, CRT scanline tear, echo tunnel, spectral halo, and particle dissolve.
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-[#141414]">MP4 Video Export</h3>
              <p className="text-sm text-[#57564f] leading-relaxed">
                Render H.264 + AAC video directly with the track&apos;s audio in 16:9, 1:1, or 9:16 at up to 1440p and 60 fps.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#dad8d0] mt-6">
        <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#696861]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#141414]">Vizual11</span>
            <span aria-hidden="true">·</span>
            <span>VST3, AU &amp; Standalone</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={onOpenStudio}
              className="hover:text-[#141414] transition-colors cursor-pointer"
            >
              Web Studio
            </button>
            <a
              href="#download"
              className="hover:text-[#141414] transition-colors"
            >
              Downloads
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
