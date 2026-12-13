"use client";

import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { HeatmapChart } from "echarts/charts";
import { GridComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { Explanation } from "@/lib/api";
import { useWorkspace } from "@/components/workspace";

use([HeatmapChart, GridComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);

export function AttributionHeatmap({ features }: { features: Explanation["features"] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { theme } = useWorkspace();
  useEffect(() => {
    if (!ref.current || !features.length) return;
    const element = ref.current;
    const color = getComputedStyle(element).getPropertyValue("--text").trim();
    const chart = init(element);
    const max = Math.max(...features.flatMap(row => row.weekly.map(Math.abs)), .01);
    const small = element.clientWidth < 410;
    chart.setOption({
      animation: false, textStyle: { color, fontFamily: "Manrope Variable" },
      xAxis: { type: "category", data: features[0].weekly.map((_, i) => `W${i + 1}`), axisLabel: { color } },
      yAxis: { type: "category", data: features.map(row => row.label), axisLabel: { color, width: small ? 90 : 145, overflow: "truncate" } },
      grid: { left: small ? 102 : 157, right: 16, bottom: 55, top: 12 },
      visualMap: { min: -max, max, orient: "horizontal", left: "center", bottom: 2, text: ["Raises", "Lowers"], textStyle: { color }, inRange: { color: ["#cf8137", "#f6f5ef", "#088874"] }, precision: 2 },
      tooltip: { renderMode: "richText", formatter: (record: unknown) => {
        const point = (record as { value: [number, number, number] }).value;
        return `${features[point[1]].label} · Week ${point[0] + 1}\nAttribution ${point[2].toFixed(4)}`;
      } },
      series: [{ type: "heatmap", data: features.flatMap((row, y) => row.weekly.map((value, x) => [x, y, value])) }],
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(element);
    return () => { observer.disconnect(); chart.dispose(); };
  }, [features, theme]);
  return <div><h3>Temporal contribution heatmap</h3><div className="heatmap" ref={ref} aria-hidden="true" /></div>;
}
