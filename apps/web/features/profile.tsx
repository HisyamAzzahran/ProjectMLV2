"use client";

import Link from "next/link";
import { ArrowLeft, ClipboardPlus, ScanSearch } from "lucide-react";
import { useData, type Profile, type Weekly, type Explanation as ExplainData, type ReviewCase } from "@/lib/api";
import { number, percent } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Empty, Failure, Loading, Panel, PageHeading, PredictionCard, TextLink } from "@/components/blocks";
import { Chart } from "@/components/chart";
import { Attribution } from "./attribution";

export function ProfilePage({ enrollment }: { enrollment: string }) {
  const { settings } = useWorkspace();
  const root = `/enrollments/${enrollment}`;
  const profile = useData<Profile>(root, settings);
  const activity = useData<Weekly[]>(root + "/activity", { week: settings.week });
  const trajectory = useData<{ week: number; probability: number | null }[]>(root + "/predictions", { model: settings.model });
  const explain = useData<ExplainData>(root + "/explanations", settings, Boolean(profile.data?.eligible));
  const reviews = useData<ReviewCase[]>("/interventions", { enrollment_id: enrollment });
  const user = profile.data;
  const latest = activity.data?.at(-1);

  return <>
    <Link className="text-link" href="/students"><ArrowLeft size={15} />Student Explorer</Link>
    <PageHeading title={user?.student ?? "Enrollment profile"} description={user ? `${user.enrollment_id} · Module ${user.code_module} · ${user.code_presentation}` : enrollment}><ContextControls module={false} /></PageHeading>
    {profile.isPending && <Loading label="Loading enrollment profile…" />}
    {profile.error && <Failure error={profile.error} />}
    {user && <div className="stack">
      <div className="grid-two">
        {user.prediction ? <PredictionCard result={user.prediction} /> : <Panel title="Prediction eligibility"><Empty title="Ineligible at this cutoff" description="The enrollment was outside the registered, active population at the selected horizon." /></Panel>}
        <Panel title="Review context" description={`Observed prefix: course days 0–${settings.week * 7 - 1}`}>
          <dl className="definition-list">
            <div><dt>Module</dt><dd>{user.code_module}</dd></div><div><dt>Presentation</dt><dd>{user.code_presentation}</dd></div>
            <div><dt>Latest-week clicks</dt><dd>{number(latest?.clicks)}</dd></div><div><dt>Overdue assessments</dt><dd>{number(latest?.overdue)}</dd></div>
          </dl>
          {user.eligible && <div className="button-row spaced">
            <Button asChild variant="primary"><Link href={`/interventions?enrollment=${enrollment}`}><ClipboardPlus size={15} />Review case</Link></Button>
            <Button asChild><Link href={`/predict?enrollment=${enrollment}`}><ScanSearch size={15} />What-if scenario</Link></Button>
          </div>}
        </Panel>
      </div>
      <div className="grid-two">
        <Panel title="Learning timeline" description="Recorded clicks by observed course week">
          {activity.isPending ? <Loading /> : activity.error ? <Failure error={activity.error} /> :
            <Chart data={(activity.data ?? []).map(row => ({ ...row }))} x="week" xLabel={v => `Week ${v}`} unit="recorded clicks" label="Observed learning timeline" series={[{ key: "clicks", label: "VLE clicks", kind: "area" }]} />}
        </Panel>
        <Panel title="Risk trajectory" description="Changes reflect both the added observations and the separately trained horizon model.">
          {trajectory.isPending ? <Loading /> : trajectory.error ? <Failure error={trajectory.error} /> :
            <Chart data={(trajectory.data ?? []).map(row => ({ week: row.week, risk: row.probability === null ? null : row.probability * 100 }))} x="week" xLabel={v => `Week ${v}`} unit="%" yDomain={[0, 100]} label="Available horizon-specific risk estimates" series={[{ key: "risk", label: "Calibrated risk" }]} />}
        </Panel>
      </div>
      <Panel title="Observed weekly details">
        <div className="table-wrap"><table><thead><tr>{["Week", "Clicks", "Active days", "Resources", "Submitted to date", "Overdue to date"].map(value => <th scope="col" key={value}>{value}</th>)}</tr></thead>
          <tbody>{activity.data?.map(row => <tr key={row.week}><th scope="row">Week {row.week}</th><td>{number(row.clicks)}</td><td>{row.active_days}</td><td>{row.resources}</td><td>{row.submitted}</td><td>{row.overdue}</td></tr>)}</tbody></table></div>
      </Panel>
      {user.eligible && <Panel title="Why this estimate?" description="The model compares this sequence with training-average input.">
        {explain.isPending ? <Loading label="Calculating local attributions…" /> : explain.error ? <Failure error={explain.error} /> : explain.data && <Attribution data={explain.data} />}
      </Panel>}
      <Panel title="Prototype review timeline">
        {reviews.isPending ? <Loading /> : reviews.error ? <Failure error={reviews.error} /> : reviews.data.length ? <div className="stack">
          {reviews.data.map(item => <div key={item.id} className="stack">
            <p className="muted small">{item.status} · {item.advisor} · Follow-up {item.follow_up ?? "unscheduled"}</p>
            <ul className="history-list">{item.history.map(event => <li key={event.id}><strong>{event.status}</strong><small>{new Date(event.created).toLocaleString()}</small><p>{event.note || event.support || "Status recorded"}</p></li>)}</ul>
          </div>)}
          <TextLink href={`/interventions?enrollment=${enrollment}`}>Manage review case</TextLink>
        </div> : <Empty title="No local review history" />}
      </Panel>
      <Panel title="Course enrollments for this student" description="Select a course presentation to review its own observation window.">
        <div className="button-row">{user.related.map(row => row.enrollment_id !== enrollment
          ? <TextLink href={`/students/${row.enrollment_id}`} key={row.enrollment_id}>{row.code_module} · {row.code_presentation}</TextLink>
          : <span className="status ready" key={row.enrollment_id}><i />{row.code_module} · {row.code_presentation} (current)</span>)}</div>
      </Panel>
    </div>}
  </>;
}
