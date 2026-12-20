import React, { useRef, useState } from 'react';
import { Upload, RotateCcw, Image as ImageIcon } from 'lucide-react';
import { BUILTIN_LOGOS } from '../assets/defaultLogos';
import { COLOR_PALETTES } from '../presets/presets';
import type {
  AudioParams,
  BlendModeOption,
  LogoTransform,
  VisualMode,
  VisualParams,
} from '../types';
import { StudioSlider } from './StudioSlider';

type InspectorTab = 'visual' | 'logo' | 'audio' | 'color';

interface InspectorPanelProps {
  logo: LogoTransform;
  visual: VisualParams;
  audio: AudioParams;
  onUpdateLogo: (patch: Partial<LogoTransform>) => void;
  onUpdateVisual: (patch: Partial<VisualParams>) => void;
  onUpdateAudio: (patch: Partial<AudioParams>) => void;
  onUploadLogo: (file: File) => void;
  onResetCurrent: () => void;
  meterLevels: { sub: number; bass: number; mid: number; high: number; transient: number };
}

const VISUAL_MODES: { id: VisualMode; label: string; hint: string }[] = [
  { id: 'halftone', label: 'Halftone', hint: 'Dot matrix' },
  { id: 'liquid', label: 'Liquid', hint: 'Wave slice' },
  { id: 'crt', label: 'CRT', hint: 'Scanline tear' },
  { id: 'echo', label: 'Echo', hint: 'Zoom trails' },
  { id: 'halo', label: 'Halo', hint: 'Spectral rings' },
  { id: 'particles', label: 'Particles', hint: 'Pixel shatter' },
];

const BLEND_MODES: { id: BlendModeOption; label: string }[] = [
  { id: 'source-over', label: 'Normal' },
  { id: 'screen', label: 'Screen' },
  { id: 'lighter', label: 'Add' },
  { id: 'exclusion', label: 'Exclusion' },
  { id: 'difference', label: 'Difference' },
];

const BG_STYLES: { id: VisualParams['bgStyle']; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'radial', label: 'Radial' },
  { id: 'mesh', label: 'Mesh' },
  { id: 'grid', label: 'Grid' },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  logo,
  visual,
  audio,
  onUpdateLogo,
  onUpdateVisual,
  onUpdateAudio,
  onUploadLogo,
  onResetCurrent,
  meterLevels,
}) => {
  const [tab, setTab] = useState<InspectorTab>('visual');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('image/') || file.name.toLowerCase().endsWith('.svg'))) {
      onUploadLogo(file);
    }
  };

  return (
    <aside className="w-full lg:w-[336px] shrink-0 bg-[#111114] border-t lg:border-t-0 lg:border-l border-[#26262d] flex flex-col min-h-0">
      {/* Tab Bar */}
      <div className="flex items-center justify-between px-4 pt-3 pb-2.5 border-b border-[#26262d] shrink-0">
        <div className="flex items-center gap-1 p-0.5 bg-[#09090b] rounded-md border border-[#26262d]">
          {(['visual', 'logo', 'audio', 'color'] as InspectorTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors capitalize whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t
                  ? 'bg-[#1e1e23] text-[#f4f4f5]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onResetCurrent}
          title="Reset parameters to preset default"
          className="p-1.5 text-zinc-400 hover:text-[#e59b2e] transition-colors rounded cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Controls */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 min-h-0">
        {tab === 'visual' && (
          <>
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold text-zinc-200">Render Engine</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {VISUAL_MODES.map((m) => {
                  const active = visual.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateVisual({ mode: m.id })}
                      className={`text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1e1e23] border-[#e59b2e] text-[#f4f4f5]'
                          : 'bg-[#16161a] border-[#26262d] text-zinc-300 hover:border-[#363640]'
                      }`}
                    >
                      <div className="text-xs font-medium leading-tight">{m.label}</div>
                      <div className="text-[11px] text-zinc-500 leading-tight mt-0.5">{m.hint}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Shader Parameters</h3>
              <StudioSlider
                label="Intensity"
                value={visual.intensity}
                min={0.2}
                max={2}
                defaultValue={1.15}
                onChange={(v) => onUpdateVisual({ intensity: v })}
              />
              <StudioSlider
                label="Distortion"
                value={visual.distortion}
                min={0}
                max={1.5}
                defaultValue={0.55}
                onChange={(v) => onUpdateVisual({ distortion: v })}
              />
              <StudioSlider
                label="Density"
                value={visual.density}
                min={0.25}
                max={2}
                defaultValue={1.0}
                onChange={(v) => onUpdateVisual({ density: v })}
              />
              <StudioSlider
                label="Bloom Glow"
                value={visual.glow}
                min={0}
                max={1.5}
                defaultValue={0.65}
                onChange={(v) => onUpdateVisual({ glow: v })}
              />
              <StudioSlider
                label="Chromatic Split"
                value={visual.chromaticSplit}
                min={0}
                max={1.5}
                defaultValue={0.35}
                onChange={(v) => onUpdateVisual({ chromaticSplit: v })}
              />
              <StudioSlider
                label="Logo Bass Pulse"
                value={visual.logoPulse}
                min={0}
                max={1}
                defaultValue={0.32}
                onChange={(v) => onUpdateVisual({ logoPulse: v })}
              />
              {visual.mode === 'echo' && (
                <StudioSlider
                  label="Echo Persistence"
                  value={visual.feedback}
                  min={0.1}
                  max={0.95}
                  defaultValue={0.72}
                  onChange={(v) => onUpdateVisual({ feedback: v })}
                />
              )}
              <StudioSlider
                label="Motion Speed"
                value={visual.speed}
                min={0.1}
                max={2.4}
                defaultValue={1.0}
                onChange={(v) => onUpdateVisual({ speed: v })}
              />
            </section>

            <section className="space-y-3.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Film & Surface</h3>
              <StudioSlider
                label="Analog Grain"
                value={visual.grain}
                min={0}
                max={0.6}
                defaultValue={0.14}
                onChange={(v) => onUpdateVisual({ grain: v })}
              />
              <StudioSlider
                label="Vignette"
                value={visual.vignette}
                min={0}
                max={1}
                defaultValue={0.55}
                onChange={(v) => onUpdateVisual({ vignette: v })}
              />
            </section>

            <section className="space-y-2.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Frame Overlays</h3>
              <div className="space-y-2">
                <input
                  type="text"
                  value={visual.titleText}
                  onChange={(e) => onUpdateVisual({ titleText: e.target.value })}
                  placeholder="Track title (optional)"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#09090b] border border-[#26262d] rounded text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#e59b2e]"
                />
                <input
                  type="text"
                  value={visual.subtitleText}
                  onChange={(e) => onUpdateVisual({ subtitleText: e.target.value })}
                  placeholder="Artist or label caption"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#09090b] border border-[#26262d] rounded text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#e59b2e]"
                />
              </div>
              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visual.overlayTimecode}
                    onChange={(e) => onUpdateVisual({ overlayTimecode: e.target.checked })}
                    className="accent-[#e59b2e]"
                  />
                  Timecode
                </label>
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visual.overlaySpectrum}
                    onChange={(e) => onUpdateVisual({ overlaySpectrum: e.target.checked })}
                    className="accent-[#e59b2e]"
                  />
                  Spectrum Bars
                </label>
              </div>
            </section>
          </>
        )}

        {tab === 'logo' && (
          <>
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold text-zinc-200">Custom PNG / SVG Logo</h3>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border border-dashed rounded-md p-4 text-center cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-[#e59b2e] bg-[#e59b2e]/10'
                    : 'border-[#363640] bg-[#16161a] hover:border-zinc-400'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/svg+xml,image/jpeg,image/webp,.svg"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onUploadLogo(file);
                    e.target.value = '';
                  }}
                />
                <div className="flex flex-col items-center gap-2">
                  <div className="w-12 h-12 rounded checker-preview border border-[#26262d] flex items-center justify-center p-2">
                    <img
                      src={logo.dataUrl}
                      alt={logo.name}
                      className={`max-w-full max-h-full object-contain ${logo.invertColors ? 'invert' : ''}`}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                    <Upload className="w-3.5 h-3.5 text-[#e59b2e]" />
                    <span>Upload PNG or SVG</span>
                  </div>
                  <p className="text-[11px] text-zinc-500 truncate max-w-full">
                    {logo.name} · Drop file to replace
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {BUILTIN_LOGOS.map((b) => {
                  const active = logo.id === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() =>
                        onUpdateLogo({
                          id: b.id,
                          name: b.name,
                          dataUrl: b.dataUrl,
                          isSvg: true,
                        })
                      }
                      className={`flex flex-col items-center gap-1 p-2 rounded border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1e1e23] border-[#e59b2e]'
                          : 'bg-[#16161a] border-[#26262d] hover:border-[#363640]'
                      }`}
                    >
                      <img src={b.dataUrl} alt={b.name} className="w-7 h-7 object-contain opacity-90" />
                      <span className="text-[10px] text-zinc-400 truncate w-full text-center">{b.name}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Alpha Key & Masking</h3>
              <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                <span>Remove light background</span>
                <input
                  type="checkbox"
                  checked={logo.removeLightBg}
                  onChange={(e) => onUpdateLogo({ removeLightBg: e.target.checked })}
                  className="accent-[#e59b2e]"
                />
              </label>
              {logo.removeLightBg && (
                <StudioSlider
                  label="Luma Threshold"
                  value={logo.bgThreshold}
                  min={0.5}
                  max={0.98}
                  defaultValue={0.82}
                  onChange={(v) => onUpdateLogo({ bgThreshold: v })}
                />
              )}
              <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                <span>Invert logo colors</span>
                <input
                  type="checkbox"
                  checked={logo.invertColors}
                  onChange={(e) => onUpdateLogo({ invertColors: e.target.checked })}
                  className="accent-[#e59b2e]"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                <span>Tint logo with palette</span>
                <input
                  type="checkbox"
                  checked={logo.tintEnabled}
                  onChange={(e) => onUpdateLogo({ tintEnabled: e.target.checked })}
                  className="accent-[#e59b2e]"
                />
              </label>
            </section>

            <section className="space-y-3.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Transform</h3>
              <StudioSlider
                label="Scale"
                value={logo.scale}
                min={0.25}
                max={1.35}
                defaultValue={0.88}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateLogo({ scale: v })}
              />
              <StudioSlider
                label="Opacity"
                value={logo.opacity}
                min={0.1}
                max={1}
                defaultValue={1}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateLogo({ opacity: v })}
              />
              <StudioSlider
                label="Position X"
                value={logo.offsetX}
                min={-0.35}
                max={0.35}
                defaultValue={0}
                formatValue={(v) => `${(v * 100).toFixed(0)}%`}
                onChange={(v) => onUpdateLogo({ offsetX: v })}
              />
              <StudioSlider
                label="Position Y"
                value={logo.offsetY}
                min={-0.35}
                max={0.35}
                defaultValue={0}
                formatValue={(v) => `${(v * 100).toFixed(0)}%`}
                onChange={(v) => onUpdateLogo({ offsetY: v })}
              />
              <div className="space-y-1.5">
                <span className="text-xs text-zinc-300 font-medium block">Blend Mode</span>
                <div className="grid grid-cols-3 gap-1">
                  {BLEND_MODES.map((bm) => (
                    <button
                      key={bm.id}
                      type="button"
                      onClick={() => onUpdateLogo({ blendMode: bm.id })}
                      className={`px-2 py-1.5 text-[11px] rounded border transition-colors cursor-pointer ${
                        logo.blendMode === bm.id
                          ? 'bg-[#1e1e23] border-[#e59b2e] text-zinc-100'
                          : 'bg-[#16161a] border-[#26262d] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {bm.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}

        {tab === 'audio' && (
          <>
            <section className="space-y-3">
              <h3 className="text-xs font-semibold text-zinc-200">Live Frequency Response</h3>
              <div className="grid grid-cols-5 gap-2 bg-[#09090b] border border-[#26262d] rounded-md p-3">
                {[
                  { label: 'SUB', val: meterLevels.sub },
                  { label: 'BAS', val: meterLevels.bass },
                  { label: 'MID', val: meterLevels.mid },
                  { label: 'HI', val: meterLevels.high },
                  { label: 'HIT', val: meterLevels.transient },
                ].map((band) => (
                  <div key={band.label} className="flex flex-col items-center gap-1.5">
                    <div className="w-full h-16 bg-[#16161a] rounded-sm overflow-hidden flex items-end">
                      <div
                        className="w-full transition-transform duration-75 origin-bottom"
                        style={{
                          height: '100%',
                          transform: `scaleY(${Math.max(0.03, Math.min(1, band.val))})`,
                          backgroundColor: band.label === 'HIT' ? '#e59b2e' : band.val > 0.85 ? '#f0b04e' : '#a1a1aa',
                        }}
                      />
                    </div>
                    <span className="font-mono text-[10px] text-zinc-500">{band.label}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-3.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Reactivity & Ballistics</h3>
              <StudioSlider
                label="Drive / Sensitivity"
                value={audio.reactivity}
                min={0.3}
                max={3.0}
                defaultValue={1.25}
                formatValue={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => onUpdateAudio({ reactivity: v })}
              />
              <StudioSlider
                label="Attack Speed"
                value={audio.attack}
                min={0.1}
                max={0.95}
                defaultValue={0.72}
                onChange={(v) => onUpdateAudio({ attack: v })}
              />
              <StudioSlider
                label="Release Smoothing"
                value={audio.release}
                min={0.05}
                max={0.9}
                defaultValue={0.24}
                onChange={(v) => onUpdateAudio({ release: v })}
              />
              <StudioSlider
                label="Transient Kick Boost"
                value={audio.transientBoost}
                min={0}
                max={2}
                defaultValue={1.1}
                onChange={(v) => onUpdateAudio({ transientBoost: v })}
              />
            </section>

            <section className="space-y-3.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Band Weights</h3>
              <StudioSlider
                label="Sub & Bass (20–260 Hz)"
                value={audio.bassWeight}
                min={0}
                max={2}
                defaultValue={1.35}
                onChange={(v) => onUpdateAudio({ bassWeight: v })}
              />
              <StudioSlider
                label="Midrange (260–2.4 kHz)"
                value={audio.midWeight}
                min={0}
                max={2}
                defaultValue={1.0}
                onChange={(v) => onUpdateAudio({ midWeight: v })}
              />
              <StudioSlider
                label="Highs (2.4–14 kHz)"
                value={audio.highWeight}
                min={0}
                max={2}
                defaultValue={0.9}
                onChange={(v) => onUpdateAudio({ highWeight: v })}
              />
            </section>
          </>
        )}

        {tab === 'color' && (
          <>
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold text-zinc-200">Background Field</h3>
              <div className="grid grid-cols-4 gap-1">
                {BG_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onUpdateVisual({ bgStyle: st.id })}
                    className={`px-2 py-1.5 text-xs rounded border transition-colors cursor-pointer ${
                      visual.bgStyle === st.id
                        ? 'bg-[#1e1e23] border-[#e59b2e] text-zinc-100'
                        : 'bg-[#16161a] border-[#26262d] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-2.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Studio Palettes</h3>
              <div className="space-y-1.5">
                {COLOR_PALETTES.map((pal) => (
                  <button
                    key={pal.name}
                    type="button"
                    onClick={() =>
                      onUpdateVisual({
                        bgColor: pal.bg,
                        primaryColor: pal.primary,
                        secondaryColor: pal.secondary,
                        accentColor: pal.accent,
                      })
                    }
                    className="w-full flex items-center justify-between px-3 py-2 rounded border border-[#26262d] bg-[#16161a] hover:border-[#363640] transition-colors cursor-pointer"
                  >
                    <span className="text-xs text-zinc-200">{pal.name}</span>
                    <span className="flex items-center gap-1">
                      {[pal.bg, pal.primary, pal.secondary, pal.accent].map((hex, i) => (
                        <span
                          key={i}
                          className="w-3.5 h-3.5 rounded-sm border border-white/15"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-2.5 pt-3 border-t border-[#26262d]">
              <h3 className="text-xs font-semibold text-zinc-200">Custom Swatches</h3>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: 'Background', key: 'bgColor' as const },
                  { label: 'Primary', key: 'primaryColor' as const },
                  { label: 'Secondary', key: 'secondaryColor' as const },
                  { label: 'Accent', key: 'accentColor' as const },
                ].map((sw) => (
                  <label
                    key={sw.key}
                    className="flex items-center justify-between px-2.5 py-2 rounded border border-[#26262d] bg-[#09090b] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-zinc-300 leading-tight">{sw.label}</div>
                      <div className="font-mono text-[10px] text-zinc-500 uppercase mt-0.5">
                        {visual[sw.key]}
                      </div>
                    </div>
                    <input
                      type="color"
                      value={visual[sw.key]}
                      onChange={(e) => onUpdateVisual({ [sw.key]: e.target.value })}
                      className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer shrink-0"
                    />
                  </label>
                ))}
              </div>
            </section>
          </>
        )}
      </div>

      {/* Quick Footer Tip */}
      <div className="px-4 py-2.5 border-t border-[#26262d] text-[11px] text-zinc-500 flex items-center gap-2 shrink-0">
        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Drop PNG/SVG logo onto canvas anytime</span>
      </div>
    </aside>
  );
};
