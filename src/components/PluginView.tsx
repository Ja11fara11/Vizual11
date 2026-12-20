import React, { useMemo, useState } from 'react';
import { Download, Copy, Check, FileCode2 } from 'lucide-react';
import { downloadJuceProjectZip, generateJuceProjectFiles } from '../plugin/juceGenerator';
import type { PluginBuildConfig } from '../types';

interface PluginViewProps {
  activeMode: PluginBuildConfig['defaultMode'];
}

export const PluginView: React.FC<PluginViewProps> = ({ activeMode }) => {
  const [config, setConfig] = useState<PluginBuildConfig>({
    pluginName: 'Vizual11',
    manufacturer: 'Vizual11 Audio',
    manufacturerCode: 'Vz11',
    pluginCode: 'Vzvl',
    bundleId: 'com.vizual11.visualizer',
    version: '1.0.0',
    formats: ['VST3', 'AU', 'Standalone'],
    defaultMode: activeMode,
    fftOrder: 11,
    targetFps: 60,
    includeFfmpegExporter: true,
    includeSvgRasterizer: true,
  });

  const files = useMemo(() => generateJuceProjectFiles(config), [config]);
  const [selectedPath, setSelectedPath] = useState<string>(files[0].path);
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState(false);

  const activeFile = files.find((f) => f.path === selectedPath) || files[0];

  const toggleFormat = (fmt: 'VST3' | 'AU' | 'Standalone') => {
    setConfig((prev) => {
      const exists = prev.formats.includes(fmt);
      const next = exists ? prev.formats.filter((f) => f !== fmt) : [...prev.formats, fmt];
      return { ...prev, formats: next.length ? next : ['VST3'] };
    });
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownloadZip = async () => {
    setZipping(true);
    try {
      await downloadJuceProjectZip(config);
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#26262d] pb-5">
          <div>
            <h1 className="font-[var(--font-display)] text-2xl font-semibold text-zinc-100 tracking-tight">
              VST3 / AU / Standalone Plugin Project
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Complete cross-platform JUCE 8 + CMake + OpenGL C++20 source bundle matching this visualizer&apos;s DSP and shaders.
            </p>
          </div>
          <button
            type="button"
            disabled={zipping}
            onClick={handleDownloadZip}
            className="px-4 py-2 text-xs font-semibold bg-[#e59b2e] hover:bg-[#f0b04e] disabled:opacity-50 text-[#09090b] rounded-md flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            {zipping ? 'Packaging ZIP...' : 'Download JUCE Project (.zip)'}
          </button>
        </div>

        {/* Signal Flow Architecture Row */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {[
            { step: '01. Audio Tap', detail: 'VST3 / AU / CoreAudio stereo pass-through' },
            { step: '02. Lock-Free FIFO', detail: `SPSC ring buffer -> ${1 << config.fftOrder}-pt FFT` },
            { step: '03. Logo Texture', detail: 'SVG/PNG rasterizer + alpha key' },
            { step: '04. GLSL Pipeline', detail: `OpenGL 3.3 shaders @ ${config.targetFps} fps` },
            { step: '05. MP4 Export', detail: 'PBO frame pipe -> FFmpeg H.264/AAC' },
          ].map((stage) => (
            <div key={stage.step} className="bg-[#111114] border border-[#26262d] rounded-md p-3">
              <div className="text-xs font-semibold text-[#e59b2e]">{stage.step}</div>
              <div className="text-[11px] text-zinc-400 mt-1 leading-snug">{stage.detail}</div>
            </div>
          ))}
        </div>

        {/* Build Config Form */}
        <div className="bg-[#111114] border border-[#26262d] rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Plugin Name</span>
            <input
              type="text"
              value={config.pluginName}
              onChange={(e) => setConfig((c) => ({ ...c, pluginName: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs bg-[#09090b] border border-[#26262d] rounded text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Manufacturer</span>
            <input
              type="text"
              value={config.manufacturer}
              onChange={(e) => setConfig((c) => ({ ...c, manufacturer: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs bg-[#09090b] border border-[#26262d] rounded text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Bundle Identifier</span>
            <input
              type="text"
              value={config.bundleId}
              onChange={(e) => setConfig((c) => ({ ...c, bundleId: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#09090b] border border-[#26262d] rounded text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
            />
          </label>
          <div className="space-y-1">
            <span className="text-xs text-zinc-400 block">Target Formats</span>
            <div className="flex items-center gap-1">
              {(['VST3', 'AU', 'Standalone'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => toggleFormat(fmt)}
                  className={`flex-1 py-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                    config.formats.includes(fmt)
                      ? 'bg-[#1e1e23] border-[#e59b2e] text-[#e59b2e]'
                      : 'bg-[#09090b] border-[#26262d] text-zinc-500'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-zinc-400 block">FFT Size</span>
            <div className="grid grid-cols-3 gap-1">
              {([10, 11, 12] as const).map((ord) => (
                <button
                  key={ord}
                  type="button"
                  onClick={() => setConfig((c) => ({ ...c, fftOrder: ord }))}
                  className={`py-1.5 font-mono text-[11px] rounded border transition-colors cursor-pointer ${
                    config.fftOrder === ord
                      ? 'bg-[#1e1e23] border-[#e59b2e] text-[#f4f4f5]'
                      : 'bg-[#09090b] border-[#26262d] text-zinc-400'
                  }`}
                >
                  {1 << ord}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-zinc-400 block">OpenGL Refresh</span>
            <div className="grid grid-cols-2 gap-1">
              {([60, 120] as const).map((fps) => (
                <button
                  key={fps}
                  type="button"
                  onClick={() => setConfig((c) => ({ ...c, targetFps: fps }))}
                  className={`py-1.5 font-mono text-[11px] rounded border transition-colors cursor-pointer ${
                    config.targetFps === fps
                      ? 'bg-[#1e1e23] border-[#e59b2e] text-[#f4f4f5]'
                      : 'bg-[#09090b] border-[#26262d] text-zinc-400'
                  }`}
                >
                  {fps} Hz
                </button>
              ))}
            </div>
          </div>

          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Plugin / Mfg Code</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={4}
                value={config.pluginCode}
                onChange={(e) => setConfig((c) => ({ ...c, pluginCode: e.target.value.slice(0, 4) }))}
                className="w-1/2 px-2.5 py-1.5 text-xs font-mono bg-[#09090b] border border-[#26262d] rounded text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
              />
              <input
                type="text"
                maxLength={4}
                value={config.manufacturerCode}
                onChange={(e) => setConfig((c) => ({ ...c, manufacturerCode: e.target.value.slice(0, 4) }))}
                className="w-1/2 px-2.5 py-1.5 text-xs font-mono bg-[#09090b] border border-[#26262d] rounded text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
              />
            </div>
          </label>

          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Version</span>
            <input
              type="text"
              value={config.version}
              onChange={(e) => setConfig((c) => ({ ...c, version: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#09090b] border border-[#26262d] rounded text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
            />
          </label>
        </div>

        {/* Code Explorer */}
        <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#26262d] rounded-lg overflow-hidden bg-[#0c0c0f]">
          <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#26262d] bg-[#111114] divide-y divide-[#26262d]/60">
            {files.map((f) => {
              const active = f.path === activeFile.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedPath(f.path)}
                  className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                    active ? 'bg-[#1e1e23] text-[#e59b2e]' : 'text-zinc-300 hover:bg-[#16161a]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-mono truncate">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{f.path}</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 line-clamp-1">{f.description}</div>
                </button>
              );
            })}
          </div>
          <div className="lg:col-span-9 flex flex-col min-w-0">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#26262d] bg-[#111114]">
              <span className="font-mono text-xs text-zinc-300 truncate">{activeFile.path}</span>
              <button
                type="button"
                onClick={handleCopy}
                className="px-2.5 py-1 text-[11px] text-zinc-300 border border-[#26262d] hover:border-[#363640] rounded flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="p-4 text-[12px] leading-relaxed font-mono text-zinc-300 overflow-x-auto max-h-[460px] overflow-y-auto">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
