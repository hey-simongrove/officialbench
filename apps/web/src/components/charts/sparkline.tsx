"use client";

import React from "react";

interface SparklineProps {
  data: number[];
  width?: number;
  height?: number;
  strokeClassName?: string;
  baselineValue?: number;
}

export function Sparkline({
  data,
  width = 88,
  height = 24,
  strokeClassName = "stroke-indigo-500",
  baselineValue,
}: SparklineProps) {
  if (!data || data.length === 0) return null;

  const min = Math.min(...data, baselineValue ?? Infinity);
  const max = Math.max(...data, baselineValue ?? -Infinity);
  const range = Math.max(1, max - min);
  const padY = 2.5;
  const usableH = height - padY * 2;

  const points = data
    .map((val, i) => {
      const x = (i / Math.max(1, data.length - 1)) * width;
      const y = height - padY - ((val - min) / range) * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const baselineY =
    baselineValue !== undefined
      ? Math.round((height - padY - ((baselineValue - min) / range) * usableH) * 100) / 100
      : null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0"
      aria-label="24h TTFT trend sparkline"
    >
      {baselineY !== null && (
        <line
          x1={0}
          y1={baselineY}
          x2={width}
          y2={baselineY}
          className="stroke-indigo-400/40"
          strokeDasharray="2 2"
          strokeWidth={1}
        />
      )}
      <polyline
        fill="none"
        className={strokeClassName}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}
