import React from "react";

export function Tabs({ items, activeId, onChange, className = "" }) {
  return (
    <div
      role="tablist"
      className={`inline-flex items-center p-1 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0] ${className}`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
              active
                ? "bg-white text-[#0F172A] shadow-xs border border-[#E2E8F0]"
                : "text-[#64748B] hover:text-[#0F172A] border border-transparent"
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

