import React, { useMemo, useRef, useState } from 'react';
import { Plus, Download, Upload, Trash2 } from 'lucide-react';
import type { VisualizerPreset } from '../types';

interface PresetsViewProps {
  presets: VisualizerPreset[];
  activePresetId: string;
  logoDataUrl: string;
  onApplyPreset: (preset: VisualizerPreset) => void;
  onSaveCurrentPreset: (name: string, description: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  onImportPresetJson: (file: File) => void;
  onExportCurrentPresetJson: () => void;
}

const CATEGORIES: ('All' | VisualizerPreset['category'])[] = [
  'All',
  'Photism',
  'Analog',
  'Club',
  'Minimal',
  'Custom',
];

function renderPresetBackdrop(preset: VisualizerPreset): React.CSSProperties {
  const { bgColor, secondaryColor, accentColor } = preset.visual;
  if (preset.visual.bgStyle === 'radial') {
    return {
      background: `radial-gradient(circle at 50% 50%, ${secondaryColor}33 0%, ${bgColor} 72%)`,
    };
  }
  if (preset.visual.bgStyle === 'mesh') {
    return {
      background: `radial-gradient(circle at 30% 35%, ${secondaryColor}38 0%, transparent 55%), radial-gradient(circle at 72% 65%, ${accentColor}2e 0%, transparent 55%), ${bgColor}`,
    };
  }
  if (preset.visual.bgStyle === 'grid') {
    return {
      backgroundColor: bgColor,
      backgroundImage: `linear-gradient(${secondaryColor}1e 1px, transparent 1px), linear-gradient(90deg, ${secondaryColor}1e 1px, transparent 1px)`,
      backgroundSize: '20px 20px',
    };
  }
  return { backgroundColor: bgColor };
}

export const PresetsView: React.FC<PresetsViewProps> = ({
  presets,
  activePresetId,
  logoDataUrl,
  onApplyPreset,
  onSaveCurrentPreset,
  onDeleteCustomPreset,
  onImportPresetJson,
  onExportCurrentPresetJson,
}) => {
  const [filter, setFilter] = useState<'All' | VisualizerPreset['category']>('All');
  const [showSave, setShowSave] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    if (filter === 'All') return presets;
    return presets.filter((p) => p.category === filter);
  }, [presets, filter]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onSaveCurrentPreset(trimmed, newDesc.trim() || 'Custom studio preset');
    setNewName('');
    setNewDesc('');
    setShowSave(false);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#26262d] pb-5">
          <div>
            <h1 className="font-[var(--font-display)] text-2xl font-semibold text-zinc-100 tracking-tight">
              Visual Presets
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Factory Photism-inspired rigs and your locally saved custom patches.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="px-3 py-2 text-xs font-medium text-zinc-300 border border-[#26262d] hover:border-[#363640] rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportPresetJson(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={onExportCurrentPresetJson}
              className="px-3 py-2 text-xs font-medium text-zinc-300 border border-[#26262d] hover:border-[#363640] rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Current
            </button>
            <button
              type="button"
              onClick={() => setShowSave((s) => !s)}
              className="px-3.5 py-2 text-xs font-medium bg-[#e59b2e] hover:bg-[#f0b04e] text-[#09090b] rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Current
            </button>
          </div>
        </div>

        {showSave && (
          <form
            onSubmit={handleSave}
            className="bg-[#111114] border border-[#26262d] rounded-lg p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
          >
            <div className="flex-1 space-y-1">
              <label className="text-xs text-zinc-400">Preset Name</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Late Night Tape"
                autoFocus
                className="w-full px-3 py-2 text-xs bg-[#09090b] border border-[#26262d] rounded-md text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
              />
            </div>
            <div className="flex-[1.4] space-y-1">
              <label className="text-xs text-zinc-400">Notes</label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional description of reactivity or palette"
                className="w-full px-3 py-2 text-xs bg-[#09090b] border border-[#26262d] rounded-md text-zinc-100 focus:outline-none focus:border-[#e59b2e]"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowSave(false)}
                className="px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#f4f4f5] text-[#09090b] rounded-md hover:bg-white cursor-pointer"
              >
                Save Patch
              </button>
            </div>
          </form>
        )}

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1 p-1 bg-[#111114] border border-[#26262d] rounded-md w-fit max-w-full overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === cat
                  ? 'bg-[#1e1e23] text-[#f4f4f5]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          <div className="border border-dashed border-[#26262d] rounded-lg py-16 text-center space-y-2">
            <p className="text-sm text-zinc-300">No custom presets saved yet.</p>
            <p className="text-xs text-zinc-500">
              Dial in a look in the Visualizer and click Save Current to store it locally.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {visible.map((preset) => {
              const isActive = preset.id === activePresetId;
              return (
                <div
                  key={preset.id}
                  onClick={() => onApplyPreset(preset)}
                  className={`group rounded-lg overflow-hidden border transition-colors cursor-pointer bg-[#111114] ${
                    isActive
                      ? 'border-[#e59b2e]'
                      : 'border-[#26262d] hover:border-[#363640]'
                  }`}
                >
                  <div
                    className="aspect-[16/10] relative flex items-center justify-center p-6 overflow-hidden"
                    style={renderPresetBackdrop(preset)}
                  >
                    <img
                      src={logoDataUrl}
                      alt={preset.name}
                      className="w-16 h-16 object-contain transition-transform duration-200 group-hover:scale-105"
                      style={{
                        filter: `drop-shadow(0 0 ${Math.round(preset.visual.glow * 14)}px ${preset.visual.secondaryColor})`,
                      }}
                    />
                  </div>
                  <div className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-medium text-zinc-100 leading-tight truncate">
                        {preset.name}
                      </h3>
                      {preset.category === 'Custom' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteCustomPreset(preset.id);
                          }}
                          title="Delete custom preset"
                          className="text-zinc-500 hover:text-red-400 transition-colors shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                      <span>{preset.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{preset.visual.mode}</span>
                      {isActive && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#e59b2e]">Active</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                      {preset.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
