import React from "react";

const TONES = {
  primary: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  teal: "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]",
  success: "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]",
  warning: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
  danger: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
  neutral: "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]",
};

export function Badge({ tone = "neutral", dot = false, className = "", children }) {
  const dotColor = {
    primary: "bg-[#2563EB]",
    teal: "bg-[#0D9488]",
    success: "bg-[#16A34A]",
    warning: "bg-[#D97706]",
    danger: "bg-[#DC2626]",
    neutral: "bg-[#64748B]",
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium whitespace-nowrap ${TONES[tone]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />}
      {children}
    </span>
  );
}

