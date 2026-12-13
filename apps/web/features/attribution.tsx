"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Empty, Failure, Loading, PageHeading, Panel, TextLink } from "@/components/blocks";
import { EnrollmentPicker } from "./enrollments";
import { type DetailExperiment, type Explanation, useData } from "@/lib/api";
import { fixed, percent } from "@/lib/utils";

const Heatmap = dynamic(() => import("./attribution-heatmap").then(value => value.AttributionHeatmap), { ssr: false });
export function Attribution({ data }: { data: Explanation }) {
  const maximum = Math.max(...data.features.map(row => Math.abs(row.contribution)), .001);
  return <div className="stack">
    <p className="form-note">{data.method} · {data.unit}. Positive values raise the model signal. Atribusi menjelaskan respons model terhadap fitur pada riwayat ini.</p>
    {data.baseline != null && <p className="muted small">Reference logit {fixed(data.baseline)} · Integration residual {fixed(data.residual, 5)}</p>}
    <div className="attr-bars">
      {data.features.map(row => <div className="attr-row" key={row.name}><span>{row.label}</span><span className="attr-track" aria-hidden="true"><i className={row.contribution < 0 ? "negative" : ""} style={{ width: `${Math.abs(row.contribution) * 100 / maximum}%` }} /></span><code>{row.contribution > 0 ? "+" : ""}{fixed(row.contribution)}</code></div>)}
    </div>
    <details className="chart-data"><summary>Feature-group ablation</summary>
      <p className="form-note">Replace one feature group with its training average at every observed time step. Dependencies between feature groups can affect these model sensitivity estimates.</p>
      <div className="table-wrap spaced"><table><thead><tr><th>Replaced group</th><th>Calibrated risk</th><th>Change (pp)</th></tr></thead><tbody>{data.ablations.map(row =>
        <tr key={row.group}><th scope="row">{row.group}</th><td>{percent(row.probability)}</td><td>{fixed(row.change * 100, 2)}</td></tr>
      )}</tbody></table></div>
    </details>
    <Heatmap features={data.features.slice(0, 6)} />
    <details className="chart-data"><summary>Weekly attribution values</summary><div className="table-wrap"><table><thead><tr><th scope="col">Feature</th>
      {data.features[0]?.weekly.map((_, index) => <th scope="col" key={index}>Week {index + 1}</th>)}</tr></thead>
      <tbody>{data.features.map(row => <tr key={row.name}><th scope="row">{row.label}</th>{row.weekly.map((value, index) => <td key={index}>{fixed(value)}</td>)}</tr>)}</tbody></table></div></details>
  </div>;
}

export function Explainability() {
  const { settings } = useWorkspace();
  const [id, setID] = useState("");
  const experiment = useData<DetailExperiment>(`/models/${settings.model}`, { week: settings.week });
  const explain = useData<Explanation>(`/enrollments/${id}/explanations`, settings, Boolean(id));
  const ranked = experiment.data?.importance.slice(0, 12) ?? [];
  const range = Math.max(...ranked.map(value => Math.abs(value.ap_drop)), .001);
  return <>
    <PageHeading title="Explainable AI" description="Inspect how the fitted model uses observed learning and assessment signals."><ContextControls /></PageHeading>
    <div className="stack">
      <Panel title="Local attribution" description="Choose an eligible enrollment to compute contributions from the saved checkpoint.">
        <div className="stack"><EnrollmentPicker value={id} onChange={setID} />
          {!id ? <Empty title="Choose an enrollment to explain" /> : explain.isPending ? <Loading label="Computing feature contributions…" /> : explain.error ? <Failure error={explain.error} /> : explain.data && <>
            <Attribution data={explain.data} /><TextLink href={`/students/${id}`}>Open enrollment profile</TextLink>
          </>}
        </div>
      </Panel>
      <Panel title="Global permutation importance" description="Change in held-out average precision after shuffling one temporal feature across 700 test enrollments. Correlated features can share predictive information.">
        {experiment.isPending ? <Loading /> : experiment.error ? <Failure error={experiment.error} /> : ranked.length ? <div className="attr-bars">{ranked.map(item =>
          <div className="attr-row" key={item.name}><span>{item.label}</span><span className="attr-track" aria-hidden="true"><i className={item.ap_drop < 0 ? "negative" : ""} style={{ width: `${Math.abs(item.ap_drop) * 100 / range}%` }} /></span><code>{fixed(item.ap_drop, 4)}</code></div>
        )}</div> : <Empty title="Global attribution is unavailable for this baseline" />}
      </Panel>
    </div>
  </>;
}
