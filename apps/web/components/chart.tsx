"use client";

import dynamic from "next/dynamic";
import { Loading } from "./blocks";
import type { ChartProps } from "./chart-plot";

const ChartPlot = dynamic(() => import("./chart-plot").then(value => value.ChartPlot), { ssr: false, loading: () => <div className="plot-placeholder"><Loading label="Loading chart…" /></div> });
export function Chart(props: ChartProps) { return <ChartPlot {...props} />; }
