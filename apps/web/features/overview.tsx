"use client";

import { Activity, ArrowUpRight, CircleCheck, Database, Fingerprint, Gauge, SignalHigh, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Empty, Failure, Loading, PageHeading, Panel, Probability, RiskPill, TextLink, Trend } from "@/components/blocks";
import { Chart } from "@/components/chart";
import { Button } from "@/components/ui/button";
import { type Category, type OverviewData, useData } from "@/lib/api";
import { number, percent } from "@/lib/utils";

const COLORS: Record<Category, string> = { High: "var(--risk-high-fill)", Moderate: "var(--risk-moderate-fill)", Low: "var(--risk-low-fill)" };

export function Overview() {
  const { settings } = useWorkspace();
  const result = useData<OverviewData>("/dashboard/overview", settings);
  const data = result.data;
  const router = useRouter();
  const highAngle = data?.eligible ? 100 * data.distribution.High / data.eligible : 0;
  const moderateAngle = data?.eligible ? 100 * (data.distribution.Moderate + data.distribution.High) / data.eligible : 0;
  function monitor(category: Category) { router.push(`/risk?category=${category}`); }

  return <>
    <PageHeading title="Academic Intelligence" description="Monitor historical learning activity and prioritize academic support."><ContextControls /></PageHeading>
    <div className="stack">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <div className="hero-tag"><Activity size={14} />Smart Academic Early Warning System</div>
          <h2 id="hero-title">Understand learning patterns.<br />Support students earlier.</h2>
          <p>Explore risk of course failure or future withdrawal using observed Open University activity.</p>
        </div>
        <div className="hero-context"><span className="status"><i />Historical research</span><strong>{settings.module || "All modules"} · Week {settings.week}</strong>
          <code>{data ? `${data.model} · ${data.version}` : "Open University · 2013–2014"}</code>
        </div>
      </section>
      {result.isPending && <Loading label="Loading cohort and risk estimates…" />}
      {result.error && <Failure error={result.error} retry={() => result.refetch()} />}
      {data && <>
        <div className="stat-strip" aria-label="Primary risk metrics">
          <Metric icon={UsersRound} title="Eligible enrollments" value={number(data.eligible)} note={`${number(data.students)} distinct students`} />
          <Metric icon={SignalHigh} title="High-risk enrollments" value={number(data.distribution.High)} note={`Alert threshold ≥ ${percent(data.threshold)}`} />
          <Metric icon={Fingerprint} title="Alert coverage" value={percent(data.coverage)} note="Share above the alert threshold" />
          <Metric icon={Gauge} title="Held-out average precision" value={percent(data.test.average_precision)} note={`${number(data.test.n)} test enrollments · all modules`} />
        </div>
        <div className="dashboard-grid">
          <Panel title="Weekly learning activity" description="Mean recorded VLE clicks per eligible enrollment" action={<span className="status ready"><i />Observed activity</span>}>
            <Chart data={data.activity.map(row => ({ ...row }))} x="week" xLabel={value => `Week ${value}`} label="Mean weekly recorded clicks" unit="clicks per enrollment" height={202} series={[{ key: "clicks", label: "Recorded clicks", kind: "area" }]} />
          </Panel>
          <Panel title="Risk distribution" description="Calibrated probabilities at the selected cutoff">
            {data.eligible ? <div className="donut-layout">
              <div className="donut" aria-hidden="true" style={{ background: `conic-gradient(${COLORS.High} 0% ${highAngle}%, ${COLORS.Moderate} ${highAngle}% ${moderateAngle}%, ${COLORS.Low} ${moderateAngle}% 100%)` }}>
                <div><strong>{number(data.eligible)}</strong><small>Enrollments</small></div>
              </div>
              <div className="legend-risk">{(["High", "Moderate", "Low"] as Category[]).map(category =>
                <button key={category} onClick={() => monitor(category)}>
                  <i style={{ color: COLORS[category] }} /><span>{category} risk</span><strong>{number(data.distribution[category])}</strong>
                </button>
              )}</div>
            </div> : <Empty description="Try a different academic module." />}
            <p className="risk-detail">High ≥ {percent(data.threshold)} · Moderate ≥ {percent(data.threshold / 2)}</p>
          </Panel>
        </div>
        <Panel title="Attention queue" description="Highest estimates in the selected cohort. Review the learning record before opening a case." action={<TextLink href="/risk">View risk monitoring</TextLink>}>
          {data.queue.length ? <div className="table-wrap queue-table"><table><thead><tr>
            <th scope="col">Enrollment</th><th scope="col">Module</th><th scope="col">Risk estimate</th><th scope="col">Last-week change</th><th scope="col">Suggested review</th><th scope="col"><span className="sr-only">Profile</span></th>
          </tr></thead><tbody>{data.queue.map(row => <tr key={row.enrollment_id}>
            <td><Link href={`/students/${row.enrollment_id}`}><code>{row.enrollment_id}</code></Link></td><td>{row.code_module}</td>
            <td><div className="button-row"><Probability value={row.probability} category={row.category} /><RiskPill type={row.category} /></div></td>
            <td><Trend value={row.click_change} /></td><td>{row.recommendation}</td>
            <td><Button asChild variant="ghost" size="icon"><Link href={`/students/${row.enrollment_id}`} aria-label={`Open profile ${row.enrollment_id}`}><ArrowUpRight size={16} /></Link></Button></td>
          </tr>)}</tbody></table></div> : <Empty />}
        </Panel>
        <div className="grid-two">
          <Panel title="Risk by academic module" description="High-risk share of the eligible population">
            <Chart data={data.modules.map(row => ({ module: row.code_module, alerts: 100 * row.high / row.population }))} x="module" label="High-risk share by module" unit="%" series={[{ key: "alerts", label: "High risk", kind: "bar" }]} />
          </Panel>
          <Panel title="Assessment activity" description="Cumulative mean per eligible enrollment">
            <Chart data={data.activity.map(row => ({ ...row }))} x="week" xLabel={value => `Week ${value}`} label="Observed submissions and overdue assessments" unit="assessments per enrollment" decimals={2} series={[{ key: "submitted", label: "Submitted" }, { key: "overdue", label: "Overdue", color: "var(--chart-3)" }]} />
          </Panel>
        </div>
        <div className="notice"><CircleCheck size={16} /><span>{number(data.cases)} local review cases. Historical risk estimates are intended to support advisor judgment.</span><TextLink href="/interventions">Intervention Center</TextLink></div>
      </>}
    </div>
  </>;
}

function Metric({ icon: Icon, title, value, note }: { icon: typeof Database; title: string; value: string; note: string }) {
  return <div className="stat"><span className="stat-label"><Icon size={16} />{title}</span><strong className="stat-value">{value}</strong><small>{note}</small></div>;
}
