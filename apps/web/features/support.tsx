"use client";

import { useDeferredValue, useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ClipboardPlus, History, Info } from "lucide-react";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Empty, Failure, Loading, PageHeading, Panel } from "@/components/blocks";
import { Chart } from "@/components/chart";
import { CASE_STATES, type Metric, type ReviewCase, send, useData } from "@/lib/api";
import { number, percent } from "@/lib/utils";
import { EnrollmentPicker } from "./enrollments";

type Simulation = { partition: string; threshold: number; official_threshold: number; capacity: number | null; metrics: Metric; curve: { threshold: number; precision: number; recall: number; alerts: number; coverage: number }[] };

export function Confusion({ metric }: { metric: Metric }) {
  return <div className="confusion">{([
    ["True positive", metric.tp, false], ["False positive", metric.fp, true], ["False negative", metric.fn, true], ["True negative", metric.tn, false],
  ] as const).map(([label, value, error]) => <div key={label} className={error ? "mistake" : ""}><strong>{number(value)}</strong><span>{label}</span></div>)}</div>;
}

export function AlertSimulator() {
  const { settings } = useWorkspace();
  const [threshold, setThreshold] = useState<number | null>(null);
  const [cap, setCap] = useState("");
  const [percentCap, setPercentCap] = useState("");
  const [partition, setPartition] = useState("validation");
  const [mode, setMode] = useState("count");
  const cut = useDeferredValue(threshold);
  const base = useQuery({
    queryKey: ["simulation-base", settings.model, settings.week, settings.module, partition],
    queryFn: () => send<Simulation>("/simulation/threshold", { model: settings.model, week: settings.week, module: settings.module || null, partition }),
  });
  const capacity = mode === "count" ? cap ? Number(cap) : null : percentCap && base.data ? Math.floor(base.data.metrics.n * Number(percentCap)/100) : null;
  const activeCap = useDeferredValue(capacity);
  const active = useQuery({
    queryKey: ["simulation", settings.model, settings.week, settings.module, partition, cut, activeCap],
    queryFn: () => send<Simulation>("/simulation/capacity", { model: settings.model, week: settings.week, module: settings.module || null, partition, threshold: cut, capacity: activeCap }),
    enabled: cut !== null || activeCap !== null,
  });
  const output = cut !== null || activeCap !== null ? active : base;
  const data = output.data ?? base.data;

  return <>
    <PageHeading title="Alert Simulator" description="Test review thresholds and advisor capacity against retrospective outcomes."><ContextControls /></PageHeading>
    <div className="stack">
      <Panel title="Operating point" description="The experiment’s official threshold was selected on validation. Changes below are exploratory."
        action={<Button onClick={() => { setThreshold(null); setCap(""); setPercentCap(""); }}>Reset controls</Button>}>
        <div className="stack">
          <div className="controls">
            <label className="field"><span>Evaluation data</span><select value={partition} onChange={e => setPartition(e.target.value)}><option value="validation">Validation</option><option value="test">Held-out test (exploratory)</option></select></label>
            <label className="field"><span>Capacity unit</span><select value={mode} onChange={e => setMode(e.target.value)}><option value="count">Maximum alerts</option><option value="percent">Percentage of cohort</option></select></label>
            {mode === "count" ? <label className="field"><span>Maximum alerts</span><input className="input" type="number" min={0} max={20000} placeholder="Unlimited" value={cap} onChange={e => setCap(e.target.value === "" ? "" : String(Math.min(20000, Math.max(0, e.target.valueAsNumber))))} /></label>
              : <label className="field"><span>Percentage prioritized</span><input className="input" type="number" min={0} max={100} placeholder="Unlimited" value={percentCap} onChange={e => setPercentCap(e.target.value === "" ? "" : String(Math.min(100, Math.max(0, e.target.valueAsNumber))))} /></label>}
          </div>
          <label className="field"><span>Risk threshold · {percent(threshold ?? data?.official_threshold)}</span><input aria-label="Risk threshold" type="range" min={0} max={1} step={.01} value={threshold ?? data?.official_threshold ?? .5} onChange={e => setThreshold(e.target.valueAsNumber)} /></label>
        </div>
      </Panel>
      {output.isPending && !data && <Loading label="Evaluating alerts…" />}
      {output.error && <Failure error={output.error} />}
      {data && <>
        <Panel title="Expected review workload" description={`${data.partition} cohort · ${number(data.metrics.n)} eligible enrollments · threshold ${percent(data.threshold)}`}>
          <dl className="definition-list">{Object.entries({
            "Alerts": number(data.metrics.alerts), "Alert coverage": percent(data.metrics.coverage),
            "Precision": percent(data.metrics.precision), "Recall": percent(data.metrics.recall),
            "False positives": number(data.metrics.fp), "False negatives": number(data.metrics.fn),
          }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        </Panel>
        <div className="grid-two">
          <Panel title="Precision and recall by threshold" description="Curve uses thresholds before applying the optional capacity cap.">
            <Chart data={data.curve.map(row => ({ ...row, precision: row.precision * 100, recall: row.recall * 100 }))} x="threshold" numericX xLabel={v => percent(Number(v), 0)} yDomain={[0, 100]} unit="%" label="Threshold versus precision and recall" series={[{ key: "precision", label: "Precision" }, { key: "recall", label: "Recall" }]} />
          </Panel>
          <Panel title="Confusion matrix" description="Selected retrospective operating point with the capacity cap applied."><Confusion metric={data.metrics} /></Panel>
        </div>
        <Panel title="Threshold versus workload" description="Number of alerts before the optional capacity cap.">
          <Chart data={data.curve.map(row => ({ ...row }))} x="threshold" numericX xLabel={v => percent(Number(v), 0)} unit="enrollments" label="Review workload by threshold" series={[{ key: "alerts", label: "Alerts", kind: "area" }]} />
        </Panel>
      </>}
    </div>
  </>;
}

const caseInput = z.object({
  note: z.string().max(2000),
  support: z.string().max(500),
  advisor: z.enum(["Demo advisor", "Research liaison"]),
  follow_up: z.string(),
  status: z.enum(CASE_STATES),
});
type CaseInput = z.infer<typeof caseInput>;
const INITIAL: CaseInput = { status: "New", note: "", support: "", advisor: "Demo advisor", follow_up: "" };

export function InterventionCenter({ initialEnrollment = "" }: { initialEnrollment?: string }) {
  const { settings } = useWorkspace();
  const client = useQueryClient();
  const roles = useData<{ role: string }>("/session");
  const cases = useData<ReviewCase[]>("/interventions");
  const [selected, setSelected] = useState<ReviewCase>();
  const [create, setCreate] = useState(false);
  const [id, setID] = useState(initialEnrollment);
  const [notice, setNotice] = useState("");
  const { register, handleSubmit, reset } = useForm<CaseInput>({ defaultValues: INITIAL });
  const role = useMutation({ mutationFn: (next: string) => send("/session", { role: next }), onSuccess: () => client.invalidateQueries({ queryKey: ["/session"] }) });
  const save = useMutation({
    mutationFn: (values: CaseInput) => {
      const value = caseInput.parse(values);
      const body = { note: value.note, support: value.support, advisor: value.advisor, follow_up: value.follow_up || null };
      return selected ? send(`/interventions/${selected.id}`, { ...body, status: value.status }, "PATCH")
        : send("/interventions", { ...body, enrollment_id: id, week: settings.week });
    }, onSuccess: () => {
      setNotice(selected ? "Case updated." : "Review case created.");
      setSelected(undefined); setCreate(false);
      for (const queryKey of ["/interventions", "/students", "/dashboard/overview"]) client.invalidateQueries({ queryKey: [queryKey] });
    },
  });
  useEffect(() => {
    if (!initialEnrollment || !cases.data) return;
    const existing = cases.data.find(item => item.enrollment_id === initialEnrollment);
    if (existing) { setSelected(existing); setCreate(false); } else { setCreate(true); }
    // Open the navigation target once per incoming enrollment.
  }, [initialEnrollment, Boolean(cases.data)]);
  useEffect(() => {
    reset(selected ? { status: selected.status, note: "", support: selected.support,
      advisor: selected.advisor === "Research liaison" ? "Research liaison" : "Demo advisor",
      follow_up: selected.follow_up ?? "" } : INITIAL);
    save.reset();
  }, [selected, create, reset]);

  return <>
    <PageHeading title="Intervention Center" description="Record advisor reviews and supportive follow-up for historical prototype cases."><ContextControls /></PageHeading>
    <div className="stack">
      <div className="notice"><Info size={16} /><span>Prototype workflow · case notes stay in this local workspace. Use the demo advisor role to record changes.</span></div>
      <div className="button-row">
        <Button variant="primary" onClick={() => { setSelected(undefined); setCreate(true); }}><ClipboardPlus size={15} />Create review case</Button>
        <Button onClick={() => role.mutate(roles.data?.role === "advisor" ? "researcher" : "advisor")}>{roles.data?.role === "advisor" ? "Switch to researcher" : "Enable demo advisor"}</Button>
        <span className="status ready"><i />{roles.data?.role === "advisor" ? "Demo advisor" : "Researcher"}</span>
      </div>
      <div className="toast" role="status">{notice}</div>
      {role.error && <Failure error={role.error} />}
      <Panel title="Review cases" description="Open a case to see notes, previous statuses, and follow-up dates.">
        {cases.isPending ? <Loading /> : cases.error ? <Failure error={cases.error} /> : cases.data.length ? <div className="table-wrap"><table><thead><tr>
          <th>Enrollment</th><th>Status</th><th>Advisor</th><th>Follow-up</th><th>History</th>
        </tr></thead><tbody>{cases.data.map(item => <tr key={item.id}>
          <td><Link href={`/students/${item.enrollment_id}`}><code>{item.enrollment_id}</code></Link></td><td>{item.status}</td><td>{item.advisor}</td><td>{item.follow_up ?? "—"}</td>
          <td><Button size="small" onClick={() => { setCreate(false); setSelected(item); }}><History size={14} />Open case</Button></td>
        </tr>)}</tbody></table></div> : <Empty title="No review cases yet" description="Create a case from an eligible historical enrollment." />}
      </Panel>
    </div>
    <Modal open={Boolean(selected || create)} onOpenChange={value => { if (!value) { setSelected(undefined); setCreate(false); } }} drawer
      title={selected ? "Review case" : "Create review case"} description={selected?.enrollment_id ?? "Choose an eligible historical enrollment."}>
      <form onSubmit={handleSubmit(value => save.mutate(value))} className="stack">
        {!selected && <EnrollmentPicker value={id} onChange={setID} />}
        {roles.data?.role !== "advisor" && <div><Button type="button" onClick={() => role.mutate("advisor")}>Enable demo advisor</Button></div>}
        <div className="fields">
          {selected && <label className="field"><span>Status</span><select {...register("status")}>{CASE_STATES.map(value => <option key={value}>{value}</option>)}</select></label>}
          <label className="field"><span>Local advisor</span><select {...register("advisor")}><option>Demo advisor</option><option>Research liaison</option></select></label>
          <label className="field"><span>Follow-up date</span><input className="input" type="date" {...register("follow_up")} /></label>
        </div>
        <label className="field"><span>Support plan</span><input className="input" maxLength={500} {...register("support")} /></label>
        <label className="field"><span>Review note</span><textarea rows={3} maxLength={2000} {...register("note")} /></label>
        {save.error && <Failure error={save.error} />}
        {role.error && <Failure error={role.error} />}
        <div><Button variant="primary" disabled={save.isPending || roles.data?.role !== "advisor" || (!selected && !id)}>{save.isPending ? "Saving…" : selected ? "Save case update" : "Create case"}</Button></div>
        {selected && <div className="stack"><h3>Case history</h3><ul className="history-list">{selected.history.map(event => <li key={event.id}>
          <strong>{event.status} · {event.advisor}</strong><small>{new Date(event.created).toLocaleString()}</small><p>{event.note || "No note recorded"}</p>
        </li>)}</ul></div>}
      </form>
    </Modal>
  </>;
}
