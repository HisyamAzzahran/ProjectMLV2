"use client";

import { ArrowDown, ArrowUp, Download, Eye, Search } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useEffect, useState } from "react";
import { createColumnHelper, flexRender, getCoreRowModel, type SortingState, useReactTable } from "@tanstack/react-table";
import { CASE_STATES, type Category, type Enrollment, type PageData, type Profile, type Weekly, useData, url } from "@/lib/api";
import { number, percent } from "@/lib/utils";
import { ContextControls, useWorkspace } from "@/components/workspace";
import { Empty, Failure, Loading, PageHeading, Pager, Panel, Probability, RiskPill, TextLink, Trend } from "@/components/blocks";
import { Chart } from "@/components/chart";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";

const column = createColumnHelper<Enrollment>();
const categories = ["High", "Moderate", "Low"];

export function EnrollmentTable({ studentExplorer = false, initialCategory = "" }: { studentExplorer?: boolean; initialCategory?: string }) {
  const { settings } = useWorkspace();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [category, setCategory] = useState(initialCategory);
  const [review, setReview] = useState("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "risk", desc: true }]);
  const [visibility, setVisibility] = useState({});
  const [page, setPage] = useState(1);
  const [quick, setQuick] = useState<Enrollment>();
  const [controls, setControls] = useState(false);
  const sort = sorting.map(item => `${item.desc ? "-" : ""}${item.id}`).join(",");
  const filter = { ...settings, search: deferredSearch, category, review, sort, descending: sorting[0]?.desc ?? true };
  const result = useData<PageData<Enrollment>>("/students", { ...filter, page, size: 15 });
  useEffect(() => setPage(1), [settings, deferredSearch, category, review, sort]);

  const columns = [
    column.accessor("student", { id: "student", header: "Student", cell: info => <code>{info.getValue()}</code> }),
    column.accessor("enrollment_id", { id: "enrollment", header: "Enrollment", enableSorting: false, cell: info => <Link href={`/students/${info.getValue()}`}><code>{info.getValue()}</code></Link> }),
    column.accessor("code_module", { id: "module", header: "Module", cell: info => <>{info.getValue()} <span className="muted small">· {info.row.original.code_presentation}</span></> }),
    column.accessor("probability", { id: "risk", header: "Risk estimate", cell: info => <div className="button-row"><Probability value={info.getValue()} category={info.row.original.category} /><RiskPill type={info.row.original.category} /></div> }),
    column.accessor("click_change", { id: "change", header: "Click change", cell: info => <Trend value={info.getValue()} /> }),
    column.accessor("completion", { header: "Due work completed", cell: info => percent(info.getValue(), 0) }),
    column.accessor("days_inactive", { id: "inactivity", header: "Inactive days", cell: info => info.getValue() }),
    column.accessor("review", { header: "Review status", enableSorting: false, cell: info => info.getValue() }),
    column.display({ id: "actions", header: "Review", enableHiding: false, cell: info => <Button variant="ghost" size="small" onClick={() => setQuick(info.row.original)} aria-label={`Quick review ${info.row.original.enrollment_id}`}><Eye size={15} /></Button> }),
  ];
  const table = useReactTable({ data: result.data?.items ?? [], columns, getCoreRowModel: getCoreRowModel(), manualSorting: true,
    onSortingChange: setSorting, onColumnVisibilityChange: setVisibility, state: { sorting, columnVisibility: visibility },
  });

  return <>
    <PageHeading title={studentExplorer ? "Student Explorer" : "Risk Monitoring"} description={studentExplorer ? "Find pseudonymous student records and explore their course enrollments." : "Filter eligible enrollments and inspect the behaviors behind estimated course risk."}><ContextControls presentation /></PageHeading>
    <Panel title={studentExplorer ? "Find an enrollment" : "Eligible enrollments"} description="Hold Shift when selecting column headers to sort by more than one column." action={<div className="button-row">
      <Button onClick={() => setControls(true)}>Columns</Button>
      <Button asChild><a href={url("/students/export", filter)} download><Download size={15} />Export CSV</a></Button>
    </div>}>
      <div className="risk-filters">
        <label className="field"><span>Student or enrollment ID</span><input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search EN- or ST-…" maxLength={48} autoComplete="off" /></label>
        <label className="select-wrap"><span>Risk category</span><select value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="select-wrap"><span>Review status</span><select value={review} onChange={e => setReview(e.target.value)}><option value="">All statuses</option>{["Unreviewed", ...CASE_STATES].map(value => <option key={value}>{value}</option>)}</select></label>
      </div>
      {result.isPending && <Loading label="Loading eligible enrollments…" />}
      {result.error && <Failure error={result.error} retry={() => result.refetch()} />}
      {result.data && (result.data.items.length ? <>
        <div className="table-wrap"><table><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => {
          const order = header.column.getIsSorted();
          return <th scope="col" key={header.id} aria-sort={order === "asc" ? "ascending" : order === "desc" ? "descending" : undefined}>
            {header.column.getCanSort() ? <button className="table-action" onClick={header.column.getToggleSortingHandler()}>
              {flexRender(header.column.columnDef.header, header.getContext())}{order === "asc" ? <ArrowUp size={13} /> : order === "desc" ? <ArrowDown size={13} /> : null}
            </button> : flexRender(header.column.columnDef.header, header.getContext())}</th>;
        })}</tr>)}</thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table></div>
        <Pager page={page} total={result.data.total} size={result.data.size} onPage={setPage} />
      </> : <Empty description="Adjust context, search, or filters." />)}
    </Panel>
    <Modal open={controls} onOpenChange={setControls} title="Table columns" description="Choose which fields appear in the table.">
      <div className="stack">{table.getAllLeafColumns().filter(item => item.getCanHide()).map(item => <label className="button-row" key={item.id}><input type="checkbox" checked={item.getIsVisible()} onChange={item.getToggleVisibilityHandler()} />{String(item.columnDef.header)}</label>)}</div>
    </Modal>
    <Modal open={Boolean(quick)} onOpenChange={open => { if (!open) setQuick(undefined); }} title="Quick enrollment review" description="Review the selected observation window." drawer>
      {quick && <div className="stack"><code>{quick.enrollment_id}</code><dl className="definition-list">
        <div><dt>Module</dt><dd>{quick.code_module} · {quick.code_presentation}</dd></div><div><dt>Risk</dt><dd><RiskPill type={quick.category} /> {percent(quick.probability)}</dd></div>
        <div><dt>Inactive days</dt><dd>{quick.days_inactive}</dd></div><div><dt>Overdue assessments</dt><dd>{number(quick.overdue)}</dd></div>
      </dl>
      <TextLink href={`/students/${quick.enrollment_id}`}>Open full profile</TextLink><TextLink href={`/interventions?enrollment=${quick.enrollment_id}`}>Open research case</TextLink></div>}
    </Modal>
  </>;
}

export function EnrollmentPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { settings } = useWorkspace();
  const [search, setSearch] = useState("");
  const token = useDeferredValue(search);
  const list = useData<PageData<Enrollment>>("/students", { ...settings, search: token, size: 8 });
  const options = list.data?.items ?? [];
  return <div className="stack">
    <div className="fields">
      <label className="field"><span>Search candidate IDs</span><input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Enter part of an EN- or ST- ID…" autoComplete="off" maxLength={48} /></label>
      <label className="field"><span>Eligible enrollment</span><select value={value} onChange={e => onChange(e.target.value)} aria-label="Eligible enrollment">
        <option value="">Select an enrollment…</option>
        {value && !options.some(row => row.enrollment_id === value) && <option value={value}>{value}</option>}
        {options.map(row => <option key={row.enrollment_id} value={row.enrollment_id}>{row.enrollment_id} · {row.code_module}</option>)}
      </select></label>
    </div>
    {list.error && <Failure error={list.error} />}
    {list.data && !options.length && <p className="muted small">No eligible enrollments for this search.</p>}
  </div>;
}
