"use client";

import { ArrowUpRight, Database, Download, GitBranch, Info, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Empty, Failure, Loading, PageHeading, Pager, Panel, TextLink } from "@/components/blocks";
import { Chart } from "@/components/chart";
import { Button } from "@/components/ui/button";
import { type Context, type DataMeta, type FeatureSchema, type Health, type OverviewData, type PageData, send, useData, url } from "@/lib/api";
import { number, percent, saveFile } from "@/lib/utils";

type Cohort = { module: string; presentation: string | null; summary: OverviewData; outcomes: Record<string, number>; resources: { name: string; per_enrollment: number }[] };

export function CohortIntelligence() {
  const { settings } = useWorkspace();
  const [left, setLeft] = useState("AAA");
  const [right, setRight] = useState("BBB");
  const [leftPresentation, setLeftPresentation] = useState("");
  const [rightPresentation, setRightPresentation] = useState("");
  const result = useData<Cohort[]>("/cohorts/compare", { model: settings.model, week: settings.week, left, right, left_presentation: leftPresentation, right_presentation: rightPresentation });
  const a = result.data?.[0], b = result.data?.[1];

  return <>
    <PageHeading title="Cohort Intelligence" description="Compare normalized learning signals across eligible modules and presentations."><ContextControls module={false} /></PageHeading>
    <div className="stack">
      <Panel title="Compare cohorts"><div className="fields">
        {([["First", left, setLeft, leftPresentation, setLeftPresentation], ["Second", right, setRight, rightPresentation, setRightPresentation]] as const).map(([name, module, select, presentation, selectPresentation]) =>
          <div key={name} className="controls"><label className="field"><span>{name} module</span><select value={module} onChange={e => select(e.target.value)}>{["AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG"].map(value => <option key={value}>{value}</option>)}</select></label>
            <label className="field"><span>{name} presentation</span><select value={presentation} onChange={e => selectPresentation(e.target.value)}><option value="">All presentations</option>{["2013B", "2013J", "2014B", "2014J"].map(value => <option key={value}>{value}</option>)}</select></label></div>)}
      </div></Panel>
      {result.isPending && <Loading />}
      {result.error && <Failure error={result.error} />}
      {a && b && <>
        <div className="grid-two">{[a, b].map((row, index) => <Panel key={index} title={`Module ${row.module}`} description={row.presentation ?? "All presentations"}>
          <dl className="definition-list"><div><dt>Eligible enrollments</dt><dd>{number(row.summary.eligible)}</dd></div><div><dt>Predicted high risk</dt><dd>{percent(row.summary.eligible ? row.summary.coverage : null)}</dd></div><div><dt>Observed adverse outcomes</dt><dd>{percent(row.summary.eligible ? ((row.outcomes.Fail ?? 0) + (row.outcomes.Withdrawn ?? 0))/row.summary.eligible : null)}</dd></div></dl>
        </Panel>)}</div>
        <div className="grid-two">
          <Panel title="Recorded engagement by week" description="Mean recorded clicks per eligible enrollment.">
            <Chart data={Array.from({ length: settings.week }, (_, index) => ({ week: index + 1, first: a.summary.activity[index]?.clicks ?? null, second: b.summary.activity[index]?.clicks ?? null }))} x="week" xLabel={v => `Week ${v}`} unit="clicks per enrollment" label="Cohort mean recorded engagement" series={[{ key: "first", label: `A · ${a.module}` }, { key: "second", label: `B · ${b.module}` }]} />
          </Panel>
          <Panel title="Assessment submissions" description="Cumulative mean per eligible enrollment.">
            <Chart data={Array.from({ length: settings.week }, (_, index) => ({ week: index + 1, first: a.summary.activity[index]?.submitted ?? null, second: b.summary.activity[index]?.submitted ?? null }))} x="week" xLabel={v => `Week ${v}`} unit="submissions per enrollment" decimals={2} label="Cohort assessment submissions" series={[{ key: "first", label: `A · ${a.module}` }, { key: "second", label: `B · ${b.module}` }]} />
          </Panel>
          <Panel title="Recorded resource use" description="Highest observed click categories across the comparison, normalized by eligible enrollment.">
            <div className="table-wrap"><table><thead><tr><th>Resource category</th><th>A · {a.module}</th><th>B · {b.module}</th></tr></thead><tbody>
              {[...a.resources].sort((left, right) => (right.per_enrollment + (b.resources.find(v => v.name === right.name)?.per_enrollment ?? 0))-(left.per_enrollment+(b.resources.find(v => v.name === left.name)?.per_enrollment ?? 0))).slice(0, 7).map(row => <tr key={row.name}><th scope="row">{row.name}</th><td>{number(row.per_enrollment, 1)}</td><td>{number(b.resources.find(v => v.name === row.name)?.per_enrollment, 1)}</td></tr>)}
            </tbody></table></div>
          </Panel>
          <Panel title="Historical course outcomes" description="Retrospective counts for the eligible population at the selected cutoff.">
            <div className="table-wrap"><table><thead><tr><th>Observed outcome</th><th>A · {a.module}</th><th>B · {b.module}</th></tr></thead><tbody>
              {["Distinction", "Pass", "Fail", "Withdrawn"].map(value => <tr key={value}><th scope="row">{value}</th><td>{number(a.outcomes[value] ?? 0)}</td><td>{number(b.outcomes[value] ?? 0)}</td></tr>)}
            </tbody></table></div>
          </Panel>
        </div>
      </>}
    </div>
  </>;
}

const LINKS: Record<string, string[]> = {
  courses: ["studentInfo", "studentRegistration", "assessments", "vle"],
  studentInfo: ["courses", "studentRegistration", "studentAssessment", "studentVle"],
  studentRegistration: ["courses", "studentInfo"],
  assessments: ["courses", "studentAssessment"],
  studentAssessment: ["assessments", "studentInfo"],
  vle: ["courses", "studentVle"],
  studentVle: ["vle", "studentInfo"],
};

export function DatasetExplorer() {
  const info = useData<DataMeta>("/data/summary");
  const schema = useData<FeatureSchema>("/data/schema");
  const [table, setTable] = useState("courses");
  const [page, setPage] = useState(1);
  const [module, setModule] = useState("");
  const [search, setSearch] = useState("");
  const rows = useData<PageData<Record<string, string | number | null>> & { columns: string[] }>(`/data/tables/${table}`, { page, size: 12, module, search });
  const data = info.data;

  return <>
    <PageHeading title="Dataset Explorer" description="Inspect OULAD provenance, relational structure, and safe subsets of the source tables."
      ><Button onClick={() => data && saveFile(JSON.stringify(data, null, 2), "oulad-metadata.json", "application/json")} disabled={!data}><Download size={15} />Export metadata</Button></PageHeading>
    <div className="stack">
      {info.isPending && <Loading />}
      {info.error && <Failure error={info.error} />}
      {data && <>
        <Panel title="Open University Learning Analytics Dataset" description={`Historical UK distance-learning records · ${data.license}`}>
          <div className="stack"><dl className="definition-list">{Object.entries({ "Students": data.students, "Course enrollments": data.enrollments, "Modules": data.modules, "Presentations": data.presentations, "VLE activity records": data.vle_interactions, "Assessment records": data.assessment_records }).map(([key, val]) => <div key={key}><dt>{key}</dt><dd>{number(val)}</dd></div>)}</dl>
            <p className="muted small">Archive SHA-256 <code>{data.sha256}</code> · Downloaded {new Date(data.downloaded_at).toLocaleDateString("en-GB", { timeZone: "Asia/Jakarta" })}</p>
            <p className="muted small">Dataset authors {data.attribution}.</p>
            <div className="button-row"><a className="text-link" href={data.source}>UCI source <ArrowUpRight size={13} /></a><a className="text-link" href={data.publication}>Data descriptor <ArrowUpRight size={13} /></a><a className="text-link" href={data.license_url}>{data.license} <ArrowUpRight size={13} /></a></div>
          </div>
        </Panel>
        <Panel title="Relational map" description="Select a table to highlight its direct relationships and inspect its schema.">
          <div className="relationships" aria-label="OULAD relational diagram">{Object.keys(LINKS).map(value => <Button key={value} aria-pressed={table === value} onClick={() => { setTable(value); setPage(1); setSearch(""); }}>
            {LINKS[table].includes(value) ? <GitBranch size={14} /> : <Database size={14} />}{value}
          </Button>)}</div>
          <p className="muted small spaced">{table} connects to {LINKS[table].join(", ")}. Enrollment joins use student ID, module, and presentation together.</p>
        </Panel>
        <div className="grid-two">
          <Panel title={`${table} · schema`} description={`${number(data.tables[table]?.rows)} source rows`}>
            <div className="table-wrap"><table><thead><tr><th>Column</th><th>DuckDB type</th><th>Missing</th></tr></thead><tbody>{data.tables[table]?.columns.map(row => <tr key={row.name}><th scope="row">{row.name}</th><td>{row.type}</td><td>{number(row.missing)}</td></tr>)}</tbody></table></div>
          </Panel>
          <Panel title={`${table} · safe records`} description="Pseudonymized or non-personal fields. Source dates are relative course days.">
            <div className="risk-filters">
              <label className="field"><span>Academic module</span><select value={module} onChange={e => { setModule(e.target.value); setPage(1); }}><option value="">All modules</option>{data.module_codes.map(value => <option key={value}>{value}</option>)}</select></label>
              <label className="field"><span>Search current table</span><input className="input" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} maxLength={48} placeholder="Presentation, identifier, or type…" /></label>
            </div>
            {rows.isPending ? <Loading /> : rows.error ? <Failure error={rows.error} /> : !rows.data.items.length ? <Empty /> : <>
              <div className="table-wrap"><table><thead><tr>{rows.data.columns.map(value => <th scope="col" key={value}>{value}</th>)}</tr></thead><tbody>
              {rows.data.items.map((row, index) => <tr key={index}>{rows.data.columns.map(key => <td key={key}>{row[key] ?? "—"}</td>)}</tr>)}</tbody></table></div>
              <Pager page={page} size={rows.data.size} total={rows.data.total} onPage={setPage} />
            </>}
          </Panel>
        </div>
      </>}
      <Panel title="Model feature dictionary" description={schema.data ? `Saved feature schema ${schema.data.version} · ${schema.data.names.length} features per time step` : ""}>
        {schema.isPending ? <Loading /> : schema.error ? <Failure error={schema.error} /> : <details className="chart-data"><summary>Inspect model features</summary>
          <div className="table-wrap"><table><thead><tr><th>Feature key</th><th>Description</th></tr></thead><tbody>{schema.data.features.map(row => <tr key={row.name}><th scope="row"><code>{row.name}</code></th><td>{row.label}</td></tr>)}</tbody></table></div>
        </details>}
      </Panel>
    </div>
  </>;
}

export function Methodology() {
  const schema = useData<FeatureSchema>("/data/schema");
  return <>
    <PageHeading title="Methodology" description="Inspect how course eligibility, features, splits, and evaluation were defined." />
    <div className="stack">
      <Panel title="Prediction target and eligibility"><div className="prose">
        <p>SAEWS estimates whether an OULAD course enrollment will eventually fail or withdraw. Pass and distinction form the comparison class. A record is eligible when its registration day is before the cutoff and its withdrawal date, if observed, is on or after the cutoff.</p>
        <p>Week 2 uses days 0–13, Week 4 uses days 0–27, Week 6 uses days 0–41, and Week 8 uses days 0–55. OULAD records daily aggregates, so each cutoff excludes that day’s records.</p>
        <p>Use these estimates as a starting point for human academic support. Differences in model estimates do not show that changing a learning behavior will produce an outcome.</p>
      </div></Panel>
      <div className="grid-two">
        <Panel title="Leakage controls"><div className="prose">
          <p>Every VLE record and assessment submission is checked against the observed prefix. Deadline-based features use non-exam assessments with known dates. Banked submissions, unavailable grades, demographics, final outcomes, and withdrawal dates stay outside the predictor.</p>
          <p>Source <code>?</code> values are normalized to missing values. Unknown registration timing excludes the enrollment from the eligible cohort. A week without positive recorded clicks has zero observed activity.</p>
          <p>The join key combines student, module, and presentation. The same student remains in one partition at every horizon and all input scaling comes from training students.</p>
        </div></Panel>
        <Panel title="Student-grouped evaluation" description="Split seed 1729 · repeatable across all four horizons">
          {schema.data && <dl className="definition-list">{Object.entries(schema.data.partition_students).map(([name, count]) => <div key={name}><dt>{name}</dt><dd>{number(count)} students</dd></div>)}</dl>}
          <div className="prose spaced"><p>Validation AP drives early stopping. Platt scaling and the maximum-F1 operating threshold are fitted on validation. Reported test scores use the frozen threshold and model.</p>
          <p>Average precision summarizes the precision–recall ranking. ROC-AUC measures the probability that a randomly sampled positive ranks above a randomly sampled negative. A lower Brier score indicates lower mean squared probability error.</p></div>
        </Panel>
      </div>
      <Panel title="Responsible use"><div className="prose">
        <p>Recorded clicks count VLE interactions. They do not capture study duration, who wrote a forum post, or why activity changed. Model attributions describe sensitivity to the training-average reference.</p>
        <p>These results describe retrospective UK distance learning. Application to Indonesian universities requires institutional review, local external validation, assessment of group-level reliability, and a consented support workflow.</p>
        <div className="button-row"><TextLink href="/reliability">Review reliability</TextLink><TextLink href="/dataset">Inspect dataset provenance</TextLink></div>
      </div></Panel>
    </div>
  </>;
}

type SavedView = { title: string; values: Context };
export function SettingsPage() {
  const { settings, update, theme, setTheme } = useWorkspace();
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<SavedView[]>([]);
  const status = useData<Health>("/health");
  const session = useData<{ role: string }>("/session");
  const client = useQueryClient();
  const role = useMutation({ mutationFn: (value: string) => send("/session", { role: value }), onSuccess: () => client.invalidateQueries({ queryKey: ["/session"] }) });
  useEffect(() => {
    try { setSaved(JSON.parse(localStorage.getItem("saews-views-v1") || "[]")); }
    catch { setSaved([]); }
  }, []);
  function persist(values: SavedView[]) {
    localStorage.setItem("saews-views-v1", JSON.stringify(values)); setSaved(values);
  }
  return <>
    <PageHeading title="System Settings" description="Set workspace appearance, saved views, and the local demo role." />
    <div className="grid-two">
      <div className="stack">
        <Panel title="Appearance" description="Theme preferences are saved in this browser."><div className="switcher" role="group" aria-label="Theme preference">
          {(["light", "dark", "system"] as const).map(value => <button key={value} aria-pressed={theme === value} onClick={() => setTheme(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}
        </div></Panel>
        <Panel title="Current context" description="Set the default filters shared by the analytical workspaces."><ContextControls presentation /></Panel>
        <Panel title="Demo workspace role" description="The advisor role can update local prototype intervention cases.">
          <div className="button-row">{["researcher", "advisor"].map(value => <Button key={value} aria-pressed={session.data?.role === value} variant={session.data?.role === value ? "primary" : "outline"} onClick={() => role.mutate(value)}>{value === "advisor" ? "Demo advisor" : "Researcher"}</Button>)}</div>
          {role.error && <Failure error={role.error} />}
        </Panel>
      </div>
      <div className="stack">
        <Panel title="Saved monitoring views" description="Restore a combination of model, horizon, module, and presentation.">
          <form className="button-row" onSubmit={e => { e.preventDefault(); if (name.trim()) { persist([...saved.filter(item => item.title !== name.trim()), { title: name.trim(), values: settings }]); setName(""); } }}>
            <input className="input" aria-label="Saved view name" value={name} maxLength={36} onChange={e => setName(e.target.value)} placeholder="View name…" required />
            <Button variant="primary" type="submit"><Save size={14} />Save view</Button>
          </form>
          {!saved.length ? <Empty title="No saved views" /> : <div className="stack spaced">{saved.map(item => <div className="button-row" key={item.title}>
            <Button onClick={() => update(item.values)}>{item.title}</Button><Button size="icon" variant="ghost" aria-label={`Remove view ${item.title}`} onClick={() => persist(saved.filter(value => value.title !== item.title))}><Trash2 size={15} /></Button>
          </div>)}</div>}
        </Panel>
        <Panel title="System status">
          {status.isPending ? <Loading /> : status.error ? <Failure error={status.error} /> : <dl className="definition-list">
            <div><dt>Research API</dt><dd>{status.data.status}</dd></div><div><dt>Dataset</dt><dd>{status.data.dataset_ready ? "Prepared" : "Pending"}</dd></div><div><dt>Completed experiments</dt><dd>{status.data.completed_experiments}</dd></div>
          </dl>}
        </Panel>
      </div>
    </div>
  </>;
}
