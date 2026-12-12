import React from "react";

export function Slider({
  id,
  label,
  value,
  displayValue,
  min,
  max,
  step = 0.05,
  disabled = false,
  onChange,
  helper,
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-[#0F172A]">
          {label}
        </label>
        <span className="font-mono-num text-xs font-semibold text-[#2563EB] bg-[#EFF6FF] border border-[#DBEAFE] px-2 py-0.5 rounded-md">
          {displayValue ?? value}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full clinical-slider"
      />
      {helper && <p className="text-[11px] text-[#64748B]">{helper}</p>}
    </div>
  );
}

