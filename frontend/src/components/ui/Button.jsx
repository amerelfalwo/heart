import React from "react";

const VARIANTS = {
  primary:
    "bg-[#2563EB] text-white border border-[#2563EB] hover:bg-[#1D4ED8] hover:border-[#1D4ED8] shadow-xs disabled:bg-[#94A3B8] disabled:border-[#94A3B8] disabled:text-white",
  secondary:
    "bg-white text-[#0F172A] border border-[#E2E8F0] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] shadow-xs disabled:bg-[#F8FAFC] disabled:text-[#94A3B8]",
  ghost:
    "bg-transparent text-[#64748B] border border-transparent hover:bg-[#F1F5F9] hover:text-[#0F172A] disabled:text-[#CBD5E1]",
  danger:
    "bg-white text-[#DC2626] border border-[#FECACA] hover:bg-[#FEF2F2] disabled:opacity-50",
};

const SIZES = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-lg",
  lg: "h-11 px-5 text-sm gap-2 rounded-lg",
  icon: "h-8 w-8 p-0 rounded-lg justify-center",
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  disabled = false,
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30 cursor-pointer disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

