"use client";

import { useId, useRef } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "./workspace";
import { Empty } from "./blocks";
import { number, saveFile } from "@/lib/utils";
import { Download } from "lucide-react";

export type ChartProps = {
  data: Record<string, string | number | null>[]; x: string;
  series: { key: string; label: string; color?: string; kind?: "area" | "bar" | "line" }[];
  label: string; unit?: string; yDomain?: [number, number]; decimals?: number;
  xLabel?: (value: number | string) => string; height?: number; numericX?: boolean;
};

export function ChartPlot({ data, x, series, label, unit, yDomain, decimals = 0, xLabel, height = 254, numericX = false }: ChartProps) {
  const id = useId().replace(/:/g, "");
  const plot = useRef<HTMLDivElement>(null);
  const { reducedMotion } = useWorkspace();
  if (!data.length) return <Empty title="No observations for this chart" />;
  const exportChart = () => {
    const svg = plot.current?.querySelector("svg.recharts-surface");
    if (!svg) return;
    const styles = getComputedStyle(svg);
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("font-family", "Arial, sans-serif");
    const exported = new XMLSerializer().serializeToString(copy).replace(/var\((--[a-z0-9-]+)\)/g, (_, token: string) => styles.getPropertyValue(token).trim());
    saveFile(exported, `${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.svg`, "image/svg+xml");
  };
  return <div className="plot" aria-label={label} ref={plot}>
    <ResponsiveContainer minWidth={0} width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 12, right: 12, bottom: 4, left: 0 }} accessibilityLayer>
        <defs>{series.map((item, index) => <linearGradient key={item.key} id={`${id}-${index}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={item.color ?? "var(--chart-1)"} stopOpacity=".21" /><stop offset="100%" stopColor={item.color ?? "var(--chart-1)"} stopOpacity=".02" /></linearGradient>)}</defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 5" />
        <XAxis dataKey={x} type={numericX ? "number" : "category"} domain={numericX ? [0, 1] : undefined} tickLine={false} axisLine={false} tickMargin={11} tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={xLabel} />
        <YAxis width={50} domain={yDomain} tickLine={false} axisLine={false} tickMargin={7} tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={v => number(v, decimals)} />
        <Tooltip contentStyle={{ background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 8 }} formatter={(value, name) => [`${number(Number(value), decimals)}${unit ? " " + unit : ""}`, name]} labelFormatter={value => xLabel && (typeof value === "number" || typeof value === "string") ? xLabel(value) : value} />
        {series.map(({ key, label: name, kind, color }, index) => {
          const stroke = color ?? `var(--chart-${index % 4 + 1})`;
          const common = { dataKey: key, name, isAnimationActive: !reducedMotion, animationDuration: 240 };
          if (kind === "area") return <Area {...common} key={key} type="monotone" stroke={stroke} strokeWidth={2.4} fill={`url(#${id}-${index})`} dot={{ r: 3, fill: stroke }} />;
          if (kind === "bar") return <Bar {...common} key={key} fill={stroke} radius={[5, 5, 0, 0]} maxBarSize={24} />;
          return <Line {...common} key={key} type="linear" stroke={stroke} strokeWidth={2.1} dot={data.length <= 12 ? { r: 2.6, fill: stroke } : false} />;
        })}
      </ComposedChart>
    </ResponsiveContainer>
    <div className="chart-legend">{series.map(({ key, label: name, color }, index) => <span key={key}><i style={{ background: color ?? `var(--chart-${index % 4 + 1})` }} />{name}</span>)}{unit && <span className="plot-unit">{unit}</span>}</div>
    <details className="chart-data"><summary>Chart data</summary><div className="button-row"><button className="button button-small" onClick={exportChart}><Download size={13} />Export chart SVG</button></div><div className="table-wrap spaced"><table><thead><tr><th>{x}</th>{series.map(item => <th key={item.key}>{item.label}</th>)}</tr></thead><tbody>
      {data.map((row, index) => <tr key={index}><td>{String(row[x])}</td>{series.map(item => <td key={item.key}>{typeof row[item.key] === "number" ? number(row[item.key] as number, decimals) : "—"}</td>)}</tr>)}
    </tbody></table></div></details>
  </div>;
}
