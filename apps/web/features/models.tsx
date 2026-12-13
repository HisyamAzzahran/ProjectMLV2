"use client";

import { useMemo, useState } from "react";
import { ChevronRight, GitCompare, Info, Play } from "lucide-react";
import { motion } from "motion/react";
import { useMutation } from "@tanstack/react-query";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Empty, Failure, Loading, PageHeading, Panel } from "@/components/blocks";
import { Button } from "@/components/ui/button";
import { Chart } from "@/components/chart";
import { MODELS, WEEKS, type DetailExperiment, type Experiment, type Prediction, send, useData } from "@/lib/api";
import { fixed, number, percent } from "@/lib/utils";
import { EnrollmentPicker } from "./enrollments";
import { Confusion } from "./support";

const METRICS = { average_precision: "Average precision", roc_auc: "ROC-AUC", f1: "F1 score", balanced_accuracy: "Balanced accuracy", brier: "Brier score" } as const;
type MetricKey = keyof typeof METRICS;

function useModel() {
  const { settings } = useWorkspace();
  return useData<DetailExperiment>(`/models/${settings.model}`, { week: settings.week });
}

function TrainingHistory({ detail }: { detail: DetailExperiment }) {
  return detail.history.length ? <div className="stack">
    <Chart data={detail.history.map(row => ({ ...row }))} x="epoch" label="Observed training and validation history" decimals={2} series={[
      { key: "train_loss", label: "Train loss" }, { key: "validation_loss", label: "Validation loss" },
      { key: "validation_ap", label: "Validation AP", color: "var(--chart-3)" },
    ]} />
    <dl className="definition-list"><div><dt>Selected epoch</dt><dd>{number(detail.best_epoch)}</dd></div><div><dt>Epochs run</dt><dd>{detail.history.length}</dd></div>
      <div><dt>Learning rate</dt><dd>{detail.history.at(-1)?.learning_rate}</dd></div><div><dt>Training time</dt><dd>{number(detail.duration_seconds, 2)} s</dd></div></dl>
  </div> : <Empty title="Epoch history is available for recurrent models" />;
}

function MetricTable({ experiments, metric }: { experiments: Experiment[]; metric: MetricKey }) {
  return <div className="table-wrap"><table><thead><tr><th scope="col">Experiment model</th>{WEEKS.map(week => <th scope="col" key={week}>Week {week}</th>)}</tr></thead>
    <tbody>{Object.entries(MODELS).map(([key, name]) => <tr key={key}><th scope="row">{name}</th>
      {WEEKS.map(week => {
        const result = experiments.find(row => row.model === key && row.horizon === week);
        const score = result?.test?.[metric];
        return <td key={week} style={score == null ? undefined : { background: `color-mix(in srgb, var(--chart-1) ${Math.min(20, 5 + (metric === "brier" ? 1 - score : score) * 12)}%, var(--surface))` }}>{fixed(score)}</td>;
      })}</tr>)}</tbody>
  </table></div>;
}

export function ModelObservatory() {
  const { settings } = useWorkspace();
  const [metric, setMetric] = useState<MetricKey>("average_precision");
  const registry = useData<Experiment[]>("/models");
  const selected = useModel();
  const cohort = registry.data?.filter(row => row.horizon === settings.week && row.test && row.validation) ?? [];
  const bestValidation = [...cohort].sort((a, b) => (b.validation?.average_precision ?? 0) - (a.validation?.average_precision ?? 0))[0];
  const bestTest = [...cohort].sort((a, b) => (b.test?.average_precision ?? 0) - (a.test?.average_precision ?? 0))[0];
  const peer = useData<DetailExperiment>(`/models/${settings.model === "gru" ? "lstm" : "gru"}`, { week: settings.week });
  const detail = selected.data;

  return <>
    <PageHeading title="Model Observatory" description="Compare measured discrimination and operating characteristics on shared student-grouped folds."><ContextControls module={false} /></PageHeading>
    <div className="stack">
      <Panel title="Multi-horizon benchmark" description="Held-out test scores by model. Each horizon has its own eligible cohort." action={<label className="select-wrap"><span>Evaluation metric</span><select value={metric} onChange={e => setMetric(e.target.value as MetricKey)}>{Object.entries(METRICS).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label>}>
        {registry.isPending ? <Loading /> : registry.error ? <Failure error={registry.error} /> : <div className="stack">
          <MetricTable experiments={registry.data} metric={metric} />
          <dl className="definition-list"><div><dt>Week {settings.week} validation AP leader</dt><dd>{bestValidation?.name ?? "—"} · {fixed(bestValidation?.validation?.average_precision)}</dd></div>
            <div><dt>Highest observed Week {settings.week} test AP</dt><dd>{bestTest?.name ?? "—"} · {fixed(bestTest?.test?.average_precision)}</dd></div></dl>
        </div>}
      </Panel>
      {selected.isPending && <Loading />}
      {selected.error && <Failure error={selected.error} />}
      {detail && detail.test && <>
        <div className="grid-two">
          <Panel title="Receiver operating characteristic" description={`Week ${settings.week} held-out test · false positive rate on the horizontal axis`}>
            <Chart data={detail.roc.map(([x, value]) => ({ x, value }))} x="x" numericX decimals={2} yDomain={[0, 1]} xLabel={v => percent(Number(v), 0)} label="ROC curve with true positive rate" series={[{ key: "value", label: `${detail.name} true positive rate` }]} />
            {peer.data?.test && <p className="muted small">{peer.data.name} ROC-AUC {fixed(peer.data.test.roc_auc)} · {detail.name} ROC-AUC {fixed(detail.test.roc_auc)}</p>}
          </Panel>
          <Panel title="Precision–recall curve" description={`Week ${settings.week} held-out test · recall on the horizontal axis`}>
            <Chart data={detail.pr.map(([x, value]) => ({ x, value })).reverse()} x="x" numericX decimals={2} yDomain={[0, 1]} xLabel={v => percent(Number(v), 0)} label="Precision versus recall" series={[{ key: "value", label: `${detail.name} precision` }]} />
          </Panel>
        </div>
        <div className="grid-two">
          <Panel title="Held-out confusion matrix" description={`Alert threshold ${percent(detail.threshold)} selected on validation`}><Confusion metric={detail.test} /></Panel>
          <Panel title="Checkpoint performance" description={`Experiment ${detail.id}`}>
            <dl className="definition-list">{Object.entries({ "Test enrollments": number(detail.test.n), "Precision": percent(detail.test.precision),
              "Recall": percent(detail.test.recall), "Macro F1": fixed(detail.test.macro_f1), "Parameters": number(detail.parameters),
              "Inference per row": `${number(detail.inference_ms, 2)} ms`, "Accuracy": percent(detail.test.accuracy), "Brier": fixed(detail.test.brier),
              "False negative rate": percent(detail.test.false_negative_rate), "False positive rate": percent(detail.test.false_positive_rate),
            }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
          </Panel>
        </div>
        <Panel title="Training history" description="Recorded training and validation measurements."><TrainingHistory detail={detail} /></Panel>
      </>}
    </div>
  </>;
}

type Walkthrough = { layers: { shape: number[]; hidden: number[][]; logit: number; raw_sigmoid: number } | null; features: { name: string; label: string }[]; sequence: number[][]; result: Prediction };
const GATES = {
  lstm: [["Input gate", "Controls how much of the candidate update enters the cell state."], ["Forget gate", "Controls which information is retained from the previous cell state."], ["Cell state", "Combines retained history with the gated candidate update."], ["Output gate", "Regulates how much of the cell state becomes the hidden state."]],
  gru: [["Reset gate", "Scales the previous hidden state for the candidate update."], ["Update gate", "Balances retained information and the candidate state."], ["Hidden state", "Carries the result to the next time step and the prediction head."]],
} as const;

export function DeepLearningLab() {
  const { settings, update, reducedMotion } = useWorkspace();
  const [id, setID] = useState("");
  const [step, setStep] = useState(1);
  const [gate, setGate] = useState(0);
  const [amplitude, setAmplitude] = useState(30);
  const model = settings.model === "gru" ? "gru" : "lstm";
  const detail = useData<DetailExperiment>(`/models/${model}`, { week: settings.week });
  const walkthrough = useData<Walkthrough>(`/enrollments/${id}/walkthrough`, { model, week: settings.week }, !!id);
  const sequence = [120 + amplitude, 100 + Math.round(amplitude / 3), 80 - Math.round(amplitude / 3), 60 - amplitude];
  const comparison = useMutation({
    mutationFn: async (counts: number[]) => {
      const input = (clicks: number[]) => ({ model, week: 4, manual: { rows: clicks.map(value => ({
        clicks: value, active_days: 3, resources: 1, inactive_tail: 0, due: 0, submitted: 0, overdue: 0, resource_type: "homepage",
      })) } });
      return Promise.all([send<Prediction>("/predictions", input(counts)), send<Prediction>("/predictions", input([...counts].reverse()))]);
    },
  });
  const gates = GATES[model];
  const data = walkthrough.data;
  const active = Math.min(step, data?.sequence.length ?? settings.week);
  const gateIndex = Math.min(gate, gates.length - 1);

  return <>
    <PageHeading title="Deep Learning Lab" description="Follow the observed sequence through the trained LSTM and GRU models."><ContextControls module={false} models={["lstm", "gru"]} /></PageHeading>
    <div className="stack">
      <Panel title="From weekly observations to risk" description="Explore the recurrent layer and the prediction head.">
        <div className="stack">
          <div className="switcher" role="group" aria-label="Recurrent model">{(["lstm", "gru"] as const).map(kind => <button key={kind} aria-pressed={model === kind} onClick={() => { update({ model: kind }); setGate(0); comparison.reset(); }}>{MODELS[kind]}</button>)}</div>
          <div className="network" aria-label="Conceptual recurrent architecture">
            {[["Weekly prefix", `${settings.week} time steps`], ["Recurrent encoder", MODELS[model]], ["Hidden state", `${detail.data?.config?.hidden ?? "—"} units`], ["Dense head", "Layer norm · GELU"], ["Sigmoid", "Platt calibration"]].map(([name, sub], index) => <div key={name} style={index === 1 ? { borderColor: "var(--teal)" } : undefined}><b>{name}</b><small>{String(sub)}</small></div>)}
          </div>
          <div className="switcher" role="group" aria-label="Conceptual gate">{gates.map(([name], index) => <button key={name} aria-pressed={gateIndex === index} onClick={() => setGate(index)}>{name}</button>)}</div>
          <motion.div key={gates[gateIndex][0]} className="model-step" initial={{ opacity: reducedMotion ? 1 : .65, y: reducedMotion ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .16 }}>
            <h3>{gates[gateIndex][0]}</h3><p>{gates[gateIndex][1]} This diagram describes the architecture.</p>
          </motion.div>
        </div>
      </Panel>
      <div className="grid-two">
        <Panel title="Live model walkthrough" description="Step through the actual input and saved model activations for an eligible enrollment.">
          <div className="stack"><EnrollmentPicker value={id} onChange={setID} />
          {!id ? <Empty title="Choose an enrollment" /> : walkthrough.isPending ? <Loading /> : walkthrough.error ? <Failure error={walkthrough.error} /> : data && <>
            <div className="button-row" role="group" aria-label="Observed step">{data.sequence.map((_, i) => <Button key={i} aria-pressed={active === i+1} variant={active === i+1 ? "primary" : "outline"} onClick={() => setStep(i+1)}>Week {i+1}</Button>)}</div>
            <dl className="definition-list"><div><dt>Input tensor shape</dt><dd>{data.layers?.shape.join(" × ") ?? "Baseline"}</dd></div><div><dt>Parameters</dt><dd>{number(detail.data?.parameters)}</dd></div>
              <div><dt>Full-prefix output logit</dt><dd>{fixed(data.layers?.logit)}</dd></div><div><dt>Calibrated risk</dt><dd>{percent(data.result.probability)}</dd></div></dl>
            {data.layers && <p className="small muted">Actual hidden-state values for Week {active}, first 8 units · {data.layers.hidden[active-1].slice(0, 8).map(v => fixed(v, 2)).join(" · ")}</p>}
            <details className="chart-data"><summary>Week {active} input vector</summary><div className="table-wrap"><table><thead><tr><th>Feature</th><th>Value</th></tr></thead><tbody>{data.features.map(({ label, name }, i) => <tr key={name}><th scope="row">{label}</th><td>{fixed(data.sequence[active-1][i])}</td></tr>)}</tbody></table></div></details>
          </>}</div>
        </Panel>
        <Panel title="Equal clicks, different sequence" description="Illustrative Week 4 inputs with identical totals. The fitted model scores both hypothetical prefixes.">
          <div className="stack">
            <label className="field"><span>Change the click pattern</span><input type="range" min={0} max={50} value={amplitude} onChange={e => { setAmplitude(e.target.valueAsNumber); comparison.reset(); }} /></label>
            <Chart data={sequence.map((value, i) => ({ week: i+1, falling: value, rising: sequence[sequence.length-1-i] }))} x="week" xLabel={v => `Week ${v}`} unit="clicks" label="Illustrative declining and rising click sequences" height={180} series={[{ key: "falling", label: "Declining" }, { key: "rising", label: "Rising" }]} />
            <div><Button variant="primary" disabled={comparison.isPending} onClick={() => comparison.mutate(sequence)}><Play size={14} />Score both sequences</Button></div>
            {comparison.error && <Failure error={comparison.error} />}
            {comparison.data && <dl className="definition-list"><div><dt>Declining sequence</dt><dd>{percent(comparison.data[0].probability)}</dd></div><div><dt>Rising sequence</dt><dd>{percent(comparison.data[1].probability)}</dd></div><div><dt>Clicks per sequence</dt><dd>{sequence.reduce((sum, value) => sum+value, 0)}</dd></div></dl>}
          </div>
        </Panel>
      </div>
      <Panel title="Training observatory" description="Epoch measurements from the offline experiment.">
        {detail.isPending ? <Loading /> : detail.error ? <Failure error={detail.error} /> : <TrainingHistory detail={detail.data} />}
      </Panel>
    </div>
  </>;
}

export function Reliability() {
  const detail = useModel();
  const { settings } = useWorkspace();
  const histogram = useData<{ bins: { lo: number; hi: number; count: number }[] }>(`/models/${settings.model}/calibration`, { week: settings.week });
  const [dimension, setDimension] = useState("code_module");
  const truth = detail.data;
  const calibration = truth?.calibration.map(row => ({ x: row.predicted, observed: row.observed })) ?? [];

  return <>
    <PageHeading title="Model Reliability" description="Review calibration, prediction coverage, and behavior across historical evaluation groups."><ContextControls module={false} /></PageHeading>
    <div className="stack">
      <div className="notice"><Info size={17} /><span>OULAD describes UK distance learning in 2013–2014. Deployment to Indonesian universities needs local external validation and advisor oversight. An out-of-time result is currently unavailable.</span></div>
      {detail.isPending && <Loading />}
      {detail.error && <Failure error={detail.error} />}
      {truth?.test && <>
        <div className="grid-two">
          <Panel title="Reliability diagram" description="Held-out observed outcome rate versus calibrated probability.">
            <Chart data={[{ x: 0, observed: null, reference: 0 }, ...calibration.map(row => ({ ...row, reference: row.x })), { x: 1, observed: null, reference: 1 }]} x="x" numericX decimals={2} yDomain={[0, 1]} xLabel={v => percent(Number(v), 0)} label="Held-out probability calibration" series={[{ key: "observed", label: "Observed outcome rate" }, { key: "reference", label: "Perfect calibration" }]} />
          </Panel>
          <Panel title="Calibration and coverage" description={`Week ${settings.week} · Platt scaling fitted on validation`}>
            <dl className="definition-list"><div><dt>Calibrated Brier score</dt><dd>{fixed(truth.test.brier)}</dd></div><div><dt>Raw Brier score</dt><dd>{fixed(truth.test.raw_brier)}</dd></div>
              <div><dt>Test enrollments scored</dt><dd>{number(truth.test.n)}</dd></div><div><dt>Test alert coverage</dt><dd>{percent(truth.test.coverage)}</dd></div></dl>
            <div className="table-wrap spaced"><table><thead><tr><th>Probability bin mean</th><th>Observed</th><th>Sample</th></tr></thead><tbody>
              {truth.calibration.map(row => <tr key={row.predicted}><td>{percent(row.predicted)}</td><td>{percent(row.observed)}</td><td>{number(row.n)}</td></tr>)}
            </tbody></table></div>
          </Panel>
        </div>
        <Panel title="Held-out probability distribution" description="Counts of calibrated risk estimates in equal 10-point bins.">
          {histogram.isPending ? <Loading /> : histogram.error ? <Failure error={histogram.error} /> :
            <Chart data={histogram.data.bins.map(row => ({ bin: `${Math.round(row.lo*100)}–${Math.round(row.hi*100)}`, count: row.count }))} x="bin" label="Held-out probability distribution" unit="enrollments" series={[{ key: "count", label: "Enrollments", kind: "bar" }]} />}
        </Panel>
        <Panel title="Aggregate group performance" description="Metrics are suppressed for groups with fewer than 100 enrollments or fewer than 20 outcomes in either class."
          action={<label className="select-wrap"><span>Grouping</span><select value={dimension} onChange={e => setDimension(e.target.value)}><option value="code_module">Academic module</option><option value="age_band">Age band</option><option value="disability">Disability (dataset grouping)</option></select></label>}>
          <div className="table-wrap"><table><thead><tr><th>Group</th><th>Sample</th><th>Average precision</th><th>False positive rate</th><th>False negative rate</th><th>Brier</th></tr></thead>
            <tbody>{truth.groups.filter(row => row.dimension === dimension).map(row => <tr key={row.group}><th scope="row">{row.group}</th><td>{number(row.n)}</td><td>{row.metrics ? fixed(row.metrics.average_precision) : "Suppressed"}</td>
              <td>{percent(row.metrics?.false_positive_rate)}</td><td>{percent(row.metrics?.false_negative_rate)}</td><td>{fixed(row.metrics?.brier)}</td></tr>)}</tbody>
          </table></div>
        </Panel>
      </>}
    </div>
  </>;
}

export function ExperimentRegistry({ initial = "" }: { initial?: string }) {
  const registry = useData<Experiment[]>("/experiments");
  const [model, setModel] = useState("");
  const [week, setWeek] = useState("");
  const [status, setStatus] = useState("");
  const [order, setOrder] = useState("horizon");
  const [selected, setSelected] = useState(initial);
  const [compare, setCompare] = useState("");
  const details = useData<DetailExperiment>(`/experiments/${selected}`, {}, Boolean(selected));
  const other = useData<DetailExperiment>(`/experiments/${compare}`, {}, Boolean(compare));
  const rows = useMemo(() => (registry.data ?? []).filter(value =>
    (!model || value.model === model) && (!week || String(value.horizon) === week) && (!status || value.status === status)
  ).sort((a, b) => order === "ap" ? (b.test?.average_precision ?? -1) - (a.test?.average_precision ?? -1) : order === "time" ? (b.duration_seconds ?? -1) - (a.duration_seconds ?? -1) : a.horizon-b.horizon), [registry.data, model, week, status, order]);

  return <>
    <PageHeading title="Experiment Registry" description="Inspect saved experiment metadata, training status, and artifact checksums." />
    <div className="stack">
      <Panel title="Experiment runs" description="Statuses and values come from the offline training manifests.">
        <div className="controls spaced">
          <label className="field"><span>Model</span><select value={model} onChange={e => setModel(e.target.value)}><option value="">All models</option>{Object.entries(MODELS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
          <label className="field"><span>Horizon</span><select value={week} onChange={e => setWeek(e.target.value)}><option value="">All horizons</option>{WEEKS.map(value => <option value={value} key={value}>Week {value}</option>)}</select></label>
          <label className="field"><span>Status</span><select value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{["Pending", "Running", "Completed", "Failed", "Interrupted", "Skipped"].map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="field"><span>Sort by</span><select value={order} onChange={e => setOrder(e.target.value)}><option value="horizon">Horizon</option><option value="ap">Test average precision</option><option value="time">Training duration</option></select></label>
        </div>
        {registry.isPending ? <Loading /> : registry.error ? <Failure error={registry.error} /> : rows.length ? <div className="table-wrap spaced"><table><thead><tr><th>Experiment</th><th>Model</th><th>Horizon</th><th>Seed</th><th>Status</th><th>Validation AP</th><th>Test AP</th><th>Training</th><th>Compare</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}>
            <td><button className="text-link" onClick={() => setSelected(row.id)}><code>{row.id}</code><ChevronRight size={13} /></button></td><td>{row.name}</td><td>Week {row.horizon}</td><td>{row.seed}</td><td>{row.status}</td>
            <td>{fixed(row.validation?.average_precision)}</td><td>{fixed(row.test?.average_precision)}</td><td>{number(row.duration_seconds, 2)} s</td>
            <td><Button size="small" aria-label={`Compare ${row.id}`} onClick={() => selected ? setCompare(row.id) : setSelected(row.id)}><GitCompare size={13} /></Button></td>
          </tr>)}</tbody></table></div> : <Empty title="No matching experiments" />}
      </Panel>
      {(selected || compare) && <div className="grid-two">{[details, other].filter((_, index) => index === 0 || compare).map((result, index) =>
        <Panel title={index ? "Comparison run" : "Selected run"} key={index}>
          {result.isPending ? <Loading /> : result.error ? <Failure error={result.error} /> : <RunDetails result={result.data} />}
        </Panel>
      )}</div>}
    </div>
  </>;
}

function RunDetails({ result }: { result: DetailExperiment }) {
  return <div className="stack"><h3>{result.name} · Week {result.horizon}</h3><dl className="definition-list">
    <div><dt>Experiment</dt><dd><code>{result.id}</code></dd></div><div><dt>Feature schema</dt><dd>{result.features}</dd></div><div><dt>Seed</dt><dd>{result.seed}</dd></div>
    <div><dt>Validation AP</dt><dd>{fixed(result.validation?.average_precision)}</dd></div><div><dt>Test AP</dt><dd>{fixed(result.test?.average_precision)}</dd></div><div><dt>Artifact status</dt><dd>{result.checkpoint ? "Checkpoint saved" : result.status}</dd></div>
  </dl><div className="prose small"><p>Dataset <code>{result.dataset_version}</code></p>{result.checkpoint && <p>Checkpoint SHA-256 <code>{result.checkpoint.sha256}</code></p>}{result.error && <p>{result.error}</p>}</div>
    <details className="chart-data"><summary>Hyperparameters</summary><div className="definition-list">{Object.entries(result.config).map(([key, value]) => <div key={key}><b>{key}</b><p>{String(value)}</p></div>)}</div></details></div>;
}
