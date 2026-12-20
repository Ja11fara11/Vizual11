import React from 'react';

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  formatValue?: (v: number) => string;
  onChange: (value: number) => void;
}

export const StudioSlider: React.FC<StudioSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue,
  unit = '',
  formatValue,
  onChange,
}) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const display = formatValue ? formatValue(value) : `${value.toFixed(step >= 1 ? 0 : step >= 0.1 ? 1 : 2)}${unit}`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-zinc-300 font-medium truncate">{label}</span>
        <button
          type="button"
          title={defaultValue !== undefined ? 'Click to reset' : undefined}
          onClick={() => defaultValue !== undefined && onChange(defaultValue)}
          className="font-mono tabular-nums text-[11px] text-zinc-400 hover:text-[#e59b2e] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {display}
        </button>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
        className="studio-slider"
        style={{
          background: `linear-gradient(to right, #e59b2e 0%, #e59b2e ${pct}%, #26262d ${pct}%, #26262d 100%)`,
        }}
      />
    </div>
  );
};
