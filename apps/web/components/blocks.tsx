"use client";

import { ArrowDown, ArrowRight, ArrowUp, CircleAlert, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { type Category, type Prediction } from "@/lib/api";
import { cn, percent } from "@/lib/utils";

export function PageHeading({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{children && <div className="page-actions">{children}</div>}</div>;
}

export function Panel({ title, description, action, children, className }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={cn("panel", className)}><div className="panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>{children}</section>;
}

export function Loading({ label = "Loading workspace data…" }: { label?: string }) {
  return <div className="empty loading" role="status"><LoaderCircle size={20} className="spin" /><span>{label}</span></div>;
}

export function Empty({ title = "No matching records", description, children }: { title?: string; description?: string; children?: React.ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{description && <span>{description}</span>}{children}</div>;
}

export function Failure({ error, retry }: { error: Error | string; retry?: () => void }) {
  return <div className="error" role="alert"><CircleAlert size={18} /><div><strong>Unable to load this data</strong><p>{typeof error === "string" ? error : error.message}</p></div>{retry && <button className="text-link" onClick={retry}>Retry</button>}</div>;
}

export function RiskPill({ type }: { type: Category }) { return <span className={cn("risk-pill", `risk-${type.toLowerCase()}`)}><i />{type}</span>; }

export function Probability({ value, category }: { value: number; category?: Category }) {
  return <span className={cn("probability", category && `risk-${category.toLowerCase()}`)}><span aria-hidden="true"><i style={{ width: percent(value) }} /></span><strong>{percent(value)}</strong></span>;
}

export function Trend({ value }: { value: number }) {
  return <span className={cn("trend", value < 0 && "down", value > 0 && "up")}>
    {value < 0 ? <ArrowDown size={13} /> : value > 0 ? <ArrowUp size={13} /> : null}{value > 0 ? "+" : ""}{value}
  </span>;
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link className="text-link" href={href}>{children}<ArrowRight size={15} /></Link>;
}

export function PredictionCard({ result }: { result: Prediction }) {
  return <Panel title="Risk estimate" description={result.input} action={<RiskPill type={result.category} />}>
    <div className="prediction-result"><strong className="big-number">{percent(result.probability)}</strong><Probability value={result.probability} category={result.category} />
      <p>{result.model} · Week {result.week} · <code>{result.version}</code></p>
      <p>Validation-selected alert threshold {percent(result.threshold)}.</p>
      <ul>{result.recommendations.map(value => <li key={value}>{value}</li>)}</ul>
    </div>
  </Panel>;
}

export function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="pager"><span>Page {page} of {pages} · {total.toLocaleString("en")} records</span><div>
    <button className="button button-small" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
    <button className="button button-small" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
  </div></div>;
}
