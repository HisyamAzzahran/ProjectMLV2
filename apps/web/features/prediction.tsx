"use client";

import { Download, FlaskConical, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Empty, Failure, PageHeading, Panel, PredictionCard, TextLink } from "@/components/blocks";
import { Button } from "@/components/ui/button";
import { Chart } from "@/components/chart";
import { type FeatureSchema, type Prediction, type Weekly, send, useData, url } from "@/lib/api";
import { percent, saveFile } from "@/lib/utils";
import { EnrollmentPicker } from "./enrollments";
import { type Explanation } from "@/lib/api";

type Tab = "Enrollment" | "Manual entry" | "CSV batch" | "What-if";
type Observation = { clicks: number; active_days: number; resources: number; inactive_tail: number; due: number; submitted: number; late: number; overdue: number; mean_delay: number; resource_type: string };
type Scenario = { original: Prediction; simulated: Prediction; delta: number; observed: number[]; hypothetical: number[]; before: Explanation; after: Explanation };
type Batch = { items: (Prediction & { case_id: string })[] };

const FIELDS = {
  clicks: ["Clicks", 0, 100000], active_days: ["Active days", 0, 7], resources: ["Resources", 0, 100000],
  inactive_tail: ["Inactive at week end", 0, 7], due: ["Due to date", 0, 100000], submitted: ["Submitted to date", 0, 100000],
  late: ["Late to date", 0, 100000], overdue: ["Overdue to date", 0, 100000], mean_delay: ["Mean delay in days", -365, 365],
} as const;
const EMPTY: Observation = { clicks: 0, active_days: 0, resources: 0, inactive_tail: 7, due: 0, submitted: 0, late: 0, overdue: 0, mean_delay: 0, resource_type: "homepage" };

export function PredictionStudio({ initialEnrollment = "" }: { initialEnrollment?: string }) {
  const { settings } = useWorkspace();
  const [tab, setTab] = useState<Tab>(initialEnrollment ? "What-if" : "Enrollment");
  const [id, setID] = useState(initialEnrollment);
  const [rows, setRows] = useState<Observation[]>(() => Array.from({ length: 8 }, () => ({ ...EMPTY })));
  const [staticData, setStatic] = useState({ previous_attempts: 0, studied_credits: 60, course_days: 240 });
  const [file, setFile] = useState<File>();
  const [edits, setEdits] = useState<Record<number, number>>({});
  const schema = useData<FeatureSchema>("/data/schema");
  const observed = useData<Weekly[]>(`/enrollments/${id}/activity`, { week: settings.week }, tab === "What-if" && Boolean(id));
  const predict = useMutation({ mutationFn: (input: object) => send<Prediction>("/predictions", { model: settings.model, week: settings.week, ...input }) });
  const scenario = useMutation({ mutationFn: (clicks: number[]) => send<Scenario>("/predictions/what-if", { model: settings.model, week: settings.week, enrollment_id: id, clicks }) });
  const batch = useMutation({
    mutationFn: async (input: File) => {
      if (input.size > 260_000) throw new Error("Choose a CSV smaller than 260 kB.");
      return send<Batch>("/predictions/batch", { model: settings.model, week: settings.week, csv_text: await input.text() });
    },
  });
  useEffect(() => { setEdits({}); predict.reset(); scenario.reset(); batch.reset(); }, [tab, id, settings.model, settings.week]);

  function exportPredictions() {
    if (!batch.data) return;
    const header = "case_id,model,week,version,probability,category";
    const lines = batch.data.items.map(row => [row.case_id, row.model, row.week, row.version, row.probability, row.category].join(","));
    saveFile([header, ...lines].join("\n") + "\n", "saews-batch-predictions.csv", "text/csv");
  }

  return <>
    <PageHeading title="Prediction Studio" description="Run checkpoint-backed inference on observations or explore a clearly labeled scenario."><ContextControls /></PageHeading>
    <div className="stack">
      <div className="switcher" role="group" aria-label="Prediction input mode">{(["Enrollment", "Manual entry", "CSV batch", "What-if"] as Tab[]).map(item => <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</div>
      {tab === "Enrollment" && <Panel title="Observed OULAD enrollment" description="Select a historical enrollment that was active at this cutoff.">
        <div className="stack"><EnrollmentPicker value={id} onChange={setID} /><div><Button variant="primary" disabled={!id || predict.isPending} onClick={() => predict.mutate({ enrollment_id: id })}><Play size={14} />{predict.isPending ? "Running inference…" : "Run prediction"}</Button></div></div>
      </Panel>}
      {tab === "Manual entry" && <Panel title="Weekly feature input" description="Enter observed weekly records. Assessment counts are cumulative. Submission days are approximated by the end of each week with a new submission.">
        <form className="stack" onSubmit={e => { e.preventDefault(); predict.mutate({ manual: { ...staticData, rows: rows.slice(0, settings.week) } }); }}>
          <div className="controls">{Object.entries(staticData).map(([key, value]) => <label key={key} className="field"><span>{key.replaceAll("_", " ")}</span>
            <input className="input" type="number" min={key === "course_days" ? 56 : 0} max={key === "previous_attempts" ? 20 : 1000} required value={value} onChange={e => setStatic({ ...staticData, [key]: e.target.valueAsNumber })} /></label>)}</div>
          <div className="table-wrap"><table><thead><tr><th scope="col">Week</th>{Object.values(FIELDS).map(([title]) => <th scope="col" key={title}>{title}</th>)}<th scope="col">Resource category</th></tr></thead>
            <tbody>{rows.slice(0, settings.week).map((row, index) => <tr key={index}><th scope="row">Week {index + 1}</th>{Object.entries(FIELDS).map(([key, [title, minimum, maximum]]) =>
              <td key={key}><input style={{ minWidth: 64 }} className="input" required type="number" min={minimum} max={maximum} step={key === "mean_delay" ? "any" : 1} aria-label={`Week ${index + 1} ${title}`} value={row[key as keyof typeof FIELDS]} onChange={e => setRows(prev => prev.map((item, i) => i === index ? { ...item, [key]: e.target.valueAsNumber } : item))} /></td>
            )}<td><select aria-label={`Week ${index + 1} resource category`} value={row.resource_type} onChange={e => setRows(prev => prev.map((item, i) => i === index ? { ...item, resource_type: e.target.value } : item))}>
              {(schema.data?.resources ?? ["resource_homepage"]).map(item => item.replace(/^resource_/, "")).map(item => <option key={item}>{item}</option>)}</select></td></tr>)}</tbody>
          </table></div>
          <div><Button variant="primary" type="submit" disabled={predict.isPending}><Play size={14} />{predict.isPending ? "Running inference…" : "Run manual prediction"}</Button></div>
        </form>
      </Panel>}
      {tab === "CSV batch" && <>
        <Panel title="Batch inference" description="Upload up to 400 weekly rows using the provided headers. Include one row per week and case.">
          <form className="stack" onSubmit={e => { e.preventDefault(); if (file) batch.mutate(file); }}>
            <div className="button-row"><Button asChild><a href={url("/predictions/template", { week: settings.week })} download><Download size={14} />CSV template</a></Button></div>
            <label className="field"><span>Observation CSV</span><input className="input" type="file" accept=".csv,text/csv" onChange={e => setFile(e.target.files?.[0])} required /></label>
            <div><Button variant="primary" disabled={!file || batch.isPending}>{batch.isPending ? "Scoring cases…" : "Run batch prediction"}</Button></div>
          </form>
        </Panel>
        {batch.error && <Failure error={batch.error} />}
        {batch.data && <Panel title="Batch results" action={<Button onClick={exportPredictions}><Download size={14} />Export results</Button>}>
          <div className="table-wrap"><table><thead><tr><th>Case</th><th>Probability</th><th>Category</th><th>Version</th></tr></thead><tbody>{batch.data.items.map(row => <tr key={row.case_id}><th scope="row">{row.case_id}</th><td>{percent(row.probability)}</td><td>{row.category}</td><td><code>{row.version}</code></td></tr>)}</tbody></table></div>
        </Panel>}
      </>}
      {tab === "What-if" && <Panel title="What-if simulation" description="Adjust recorded clicks for already-active weeks. The resource mix is rescaled and dependent features are recalculated.">
        <div className="stack"><EnrollmentPicker value={id} onChange={setID} />
          {observed.error && <Failure error={observed.error} />}
          {observed.data?.length && <form className="stack" onSubmit={e => { e.preventDefault(); scenario.mutate(observed.data.map(row => edits[row.week] ?? row.clicks)); }}>
            <div className="controls">{observed.data.map(row => <label className="field" key={row.week}><span>Week {row.week} clicks</span>
              <input className="input" type="number" min={Math.max(row.resources ?? 0, row.active_days)} max={100000} value={edits[row.week] ?? row.clicks} readOnly={row.clicks === 0} onChange={e => setEdits({ ...edits, [row.week]: e.target.valueAsNumber })} required /></label>)}</div>
            <div><Button variant="primary" disabled={scenario.isPending}><FlaskConical size={15} />{scenario.isPending ? "Running simulation…" : "Run what-if"}</Button></div>
          </form>}
          <p className="form-note">A change in risk reflects the model’s response to hypothetical inputs. Intervention effects require a separate causal evaluation.</p>
        </div>
      </Panel>}
      {predict.error && <Failure error={predict.error} />}
      {predict.data && <div className="stack"><PredictionCard result={predict.data} />{tab === "Enrollment" && <TextLink href={`/students/${id}`}>Inspect local explanation</TextLink>}</div>}
      {scenario.error && <Failure error={scenario.error} />}
      {scenario.data && <div className="stack">
        <div className="grid-two"><PredictionCard result={scenario.data.original} /><PredictionCard result={scenario.data.simulated} /></div>
        <Panel title="Scenario comparison" description={`Change in estimated risk: ${(scenario.data.delta * 100).toFixed(2)} percentage points`}>
          <Chart data={scenario.data.observed.map((value, i) => ({ week: i+1, observed: value, simulated: scenario.data.hypothetical[i] }))} x="week" xLabel={v => `Week ${v}`} label="Observed and hypothetical clicks" unit="clicks" series={[{ key: "observed", label: "Observed" }, { key: "simulated", label: "Hypothetical" }]} />
          <details className="chart-data"><summary>Compare top feature contributions</summary><table><thead><tr><th>Feature</th><th>Observed</th><th>Hypothetical</th></tr></thead>
          <tbody>{scenario.data.after.features.map(row => <tr key={row.name}><th scope="row">{row.label}</th><td>{scenario.data.before.features.find(feature => feature.name === row.name)?.contribution.toFixed(3) ?? "—"}</td><td>{row.contribution.toFixed(3)}</td></tr>)}</tbody></table></details>
        </Panel>
      </div>}
    </div>
  </>;
}
