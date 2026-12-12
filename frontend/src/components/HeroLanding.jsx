import React from "react";
import {
  ArrowRight,
  BarChart3,
  Cpu,
  FileImage,
  Layers,
} from "lucide-react";
import { Button } from "./ui/Button.jsx";
import { Card, CardContent } from "./ui/Card.jsx";
import ProductPreviewCard from "./ProductPreviewCard.jsx";

export default function HeroLanding({ onLaunchStudio }) {
  const stats = [
    { value: "512 × 512", label: "Input Resolution" },
    { value: "U-Net", label: "Segmentation Architecture" },
    { value: "Dice + IoU", label: "Evaluation Metrics" },
  ];

  const features = [
    {
      icon: Layers,
      title: "Deep Learning Segmentation",
      description:
        "Four-stage U-Net encoder-decoder architecture with skip connections trained specifically for pixel-level cardiac region delineation.",
    },
    {
      icon: FileImage,
      title: "Medical Image Support",
      description:
        "Native ingestion and normalization for clinical DICOM (.dcm) studies alongside PNG, JPG, BMP, and TIFF imaging slices.",
    },
    {
      icon: Cpu,
      title: "FastAPI Processing Engine",
      description:
        "Structured REST inference pipeline supporting ONNX Runtime and Keras models with hot reload and deterministic preprocessing.",
    },
    {
      icon: BarChart3,
      title: "Quantitative Analysis",
      description:
        "Automatic calculation of Dice score, IoU, mean segmentation confidence, cardiac area percentage, and inference latency.",
    },
  ];

  return (
    <div className="bg-[#F8FAFC]">
      {/* Hero Section */}
      <section className="pt-12 pb-12 sm:pt-16 sm:pb-16 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Column */}
            <div className="lg:col-span-6 space-y-6">
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-[#0F172A] leading-[1.15]">
                Advanced Cardiac Image Segmentation
              </h1>

              <p className="text-base text-[#64748B] leading-relaxed max-w-xl">
                A clinical imaging workspace for automated heart boundary segmentation.
                Upload DICOM or standard medical slices, adjust segmentation thresholds,
                inspect contour overlays, and review quantitative overlap metrics in one
                unified interface.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button variant="primary" size="lg" onClick={onLaunchStudio}>
                  Open Segmentation Studio
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Right Column — Real Clinical Product Preview */}
            <div className="lg:col-span-6">
              <ProductPreviewCard onOpenStudio={onLaunchStudio} />
            </div>
          </div>

          {/* Product Statistics Strip */}
          <div className="mt-12 pt-8 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-3 gap-4">
            {stats.map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-5 py-4 flex items-center justify-between sm:block"
              >
                <div className="font-mono-num text-xl font-bold text-[#0F172A]">
                  {stat.value}
                </div>
                <div className="text-xs font-medium text-[#64748B] sm:mt-1">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section className="py-14 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-8">
            <h2 className="text-xl sm:text-2xl font-semibold text-[#0F172A] tracking-tight">
              Clinical Workflow Capabilities
            </h2>
            <p className="mt-1.5 text-sm text-[#64748B]">
              Designed for reliable medical image inference, visual inspection, and
              reproducible quantitative evaluation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card key={feature.title} className="h-full flex flex-col">
                  <CardContent className="flex-1 flex flex-col">
                    <div className="h-9 w-9 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center mb-4">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-xs text-[#64748B] leading-relaxed">
                      {feature.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
