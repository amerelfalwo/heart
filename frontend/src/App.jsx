import React, { useCallback, useEffect, useState } from "react";
import { Activity } from "lucide-react";
import HeroLanding from "./components/HeroLanding.jsx";
import SegmentationStudio from "./components/SegmentationStudio.jsx";

export default function App() {
  const [activeView, setActiveView] = useState("landing"); // 'landing' | 'studio'
  const [health, setHealth] = useState(null);
  const [reloading, setReloading] = useState(false);

  const fetchHealth = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/health");
      if (res.ok) {
        setHealth(await res.json());
      } else {
        setHealth(null);
      }
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
  }, [fetchHealth]);

  const handleReloadModel = async () => {
    setReloading(true);
    try {
      const res = await fetch("/api/v1/model/reload", { method: "POST" });
      if (res.ok) {
        setHealth(await res.json());
      }
    } finally {
      setReloading(false);
    }
  };

  const navigateTo = (view) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Compact Global Navigation Bar */}
      <header className="sticky top-0 z-40 h-14 bg-white border-b border-[#E2E8F0]">
        <div className="mx-auto max-w-[1440px] h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => navigateTo("landing")}
            className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none"
          >
            <div className="h-8 w-8 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shadow-xs">
              <Activity className="h-4 w-4" />
            </div>
            <span className="text-sm sm:text-base font-semibold tracking-tight text-[#0F172A]">
              CardioSeg <span className="text-[#2563EB]">AI</span>
            </span>
          </button>

          {/* Navigation Links */}
          <nav className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => navigateTo("landing")}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                activeView === "landing"
                  ? "bg-[#EFF6FF] text-[#2563EB]"
                  : "text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              Overview
            </button>

            <button
              type="button"
              onClick={() => navigateTo("studio")}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                activeView === "studio"
                  ? "bg-[#EFF6FF] text-[#2563EB]"
                  : "text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
              }`}
            >
              Studio
            </button>
          </nav>
        </div>
      </header>

      {/* Active Page Content */}
      <main className="flex-1">
        {activeView === "landing" ? (
          <HeroLanding onLaunchStudio={() => navigateTo("studio")} />
        ) : (
          <SegmentationStudio
            health={health}
            onReloadModel={handleReloadModel}
            reloading={reloading}
          />
        )}
      </main>

      {/* Minimal Clinical Footer */}
      <footer className="bg-white border-t border-[#E2E8F0] py-4">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#64748B]">
          <span>CardioSeg AI — Cardiac Image Segmentation Platform</span>
          <span>U-Net · FastAPI · ONNX Runtime</span>
        </div>
      </footer>
    </div>
  );
}
