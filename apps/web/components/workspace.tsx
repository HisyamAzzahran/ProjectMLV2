"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Activity, ArrowUpRight, Beaker, BellRing, BookOpen, ChartNoAxesCombined, ChevronRight, CircleHelp, Database,
  FlaskConical, Gauge, GitBranch, LayoutGrid, ListChecks, Menu, Moon, PanelLeftClose, PanelLeftOpen, ScanSearch,
  Search, Settings2, ShieldCheck, Sun, Target, UsersRound, Workflow,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import { MODELS, type Context, type Enrollment, type Experiment, type Health, type Model, type PageData, useData, WEEKS } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Modal } from "./ui/dialog";

export const NAVIGATION = [
  { title: "Workspace", items: [
    { path: "/", title: "Overview", icon: LayoutGrid }, { path: "/risk", title: "Risk Monitoring", icon: Activity },
    { path: "/students", title: "Student Explorer", icon: UsersRound }, { path: "/cohorts", title: "Cohort Intelligence", icon: ChartNoAxesCombined },
  ] }, { title: "Academic support", items: [
    { path: "/interventions", title: "Intervention Center", icon: ListChecks }, { path: "/alerts", title: "Alert Simulator", icon: BellRing },
    { path: "/predict", title: "Prediction Studio", icon: Target },
  ] }, { title: "AI intelligence", items: [
    { path: "/lab", title: "Deep Learning Lab", icon: Workflow }, { path: "/models", title: "Model Observatory", icon: Beaker },
    { path: "/explain", title: "Explainable AI", icon: ScanSearch }, { path: "/reliability", title: "Model Reliability", icon: ShieldCheck },
    { path: "/experiments", title: "Experiment Registry", icon: FlaskConical },
  ] }, { title: "Resources", items: [
    { path: "/dataset", title: "Dataset Explorer", icon: Database }, { path: "/methodology", title: "Methodology", icon: BookOpen },
    { path: "/settings", title: "System Settings", icon: Settings2 },
  ] },
];

const DEFAULT: Context = { model: "lstm", week: 4, module: "", presentation: "" };
type Theme = "light" | "dark" | "system";
type WorkspaceState = { settings: Context; update: (patch: Partial<Context>) => void; theme: Theme; setTheme: (theme: Theme) => void; reducedMotion: boolean; };
const WorkspaceContext = createContext<WorkspaceState>({ settings: DEFAULT, update: () => {}, theme: "light", setTheme: () => {}, reducedMotion: false });

export function useWorkspace() { return useContext(WorkspaceContext); }

function readStored<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback; }
  catch { return fallback; }
}

export function ContextControls({ module = true, presentation = false, models }: { module?: boolean; presentation?: boolean; models?: Model[] }) {
  const { settings, update } = useWorkspace();
  const choices = models ?? Object.keys(MODELS) as Model[];
  const selectedModel = choices.includes(settings.model) ? settings.model : choices[0];
  return <div className="context-controls">
    <label className="select-wrap"><span>Horizon</span><select aria-label="Observation horizon" value={settings.week} onChange={e => update({ week: Number(e.target.value) as Context["week"] })}>
      {WEEKS.map(week => <option key={week} value={week}>Week {week}</option>)}
    </select></label>
    <label className="select-wrap"><span>Model</span><select aria-label="Prediction model" value={selectedModel} onChange={e => update({ model: e.target.value as Context["model"] })}>
      {choices.map(key => <option key={key} value={key}>{MODELS[key]}</option>)}
    </select></label>
    {module && <label className="select-wrap"><span>Academic module</span><select aria-label="Academic module" value={settings.module} onChange={e => update({ module: e.target.value })}>
      <option value="">All modules</option>{["AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG"].map(key => <option key={key}>{key}</option>)}
    </select></label>}
    {presentation && <label className="select-wrap"><span>Presentation</span><select aria-label="Course presentation" value={settings.presentation} onChange={e => update({ presentation: e.target.value })}>
      <option value="">All presentations</option>{["2013B", "2013J", "2014B", "2014J"].map(key => <option key={key}>{key}</option>)}
    </select></label>}
  </div>;
}

export function Workspace({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 25_000, retry: false, refetchOnWindowFocus: false } } }));
  return <QueryClientProvider client={client}><WorkspaceShell>{children}</WorkspaceShell></QueryClientProvider>;
}

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<Context>(DEFAULT);
  const [theme, setTheme] = useState<Theme>("light");
  const [ready, setReady] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [command, setCommand] = useState(false);
  const reducedMotion = Boolean(useReducedMotion());
  const path = usePathname();
  const group = NAVIGATION.find(row => row.items.some(item => item.path === path));
  const current = group?.items.find(item => item.path === path);
  const health = useData<Health>("/health");

  useEffect(() => {
    const stored = readStored("saews-context-v1", DEFAULT);
    setSettings({ ...DEFAULT, ...stored });
    setTheme(readStored<Theme>("saews-theme-v1", "light"));
    setCollapsed(readStored("saews-collapsed-v1", false));
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    localStorage.setItem("saews-context-v1", JSON.stringify(settings));
    localStorage.setItem("saews-theme-v1", JSON.stringify(theme));
    localStorage.setItem("saews-collapsed-v1", JSON.stringify(collapsed));
    const mode = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { document.documentElement.dataset.theme = theme === "system" ? mode.matches ? "dark" : "light" : theme; };
    apply();
    mode.addEventListener("change", apply);
    return () => mode.removeEventListener("change", apply);
  }, [settings, theme, collapsed, ready]);
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setCommand(value => !value);
      }
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);
  useEffect(() => { setMobile(false); setCommand(false); }, [path]);

  const navigation = <Navigation path={path} collapsed={collapsed} onSelect={() => setMobile(false)} />;
  return <WorkspaceContext.Provider value={{ settings, update: patch => setSettings(value => ({ ...value, ...patch })), theme, setTheme, reducedMotion }}>
    <div className={cn("shell", collapsed && "shell-collapsed")}>
      <a href="#main" className="skip">Skip to content</a>
      <aside className="sidebar">{navigation}</aside>
      <Modal open={mobile} onOpenChange={setMobile} title="Navigation" description="Browse the academic intelligence workspace." drawer>
        <div className="mobile-navigation"><Navigation path={path} collapsed={false} onSelect={() => setMobile(false)} /></div>
      </Modal>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-start">
            <Button variant="ghost" size="icon" className="collapse-trigger" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCollapsed(!collapsed)}>
              {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
            </Button>
            <Button variant="ghost" size="icon" className="mobile-trigger" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={22} /></Button>
            <div className="breadcrumbs"><span>{group?.title ?? "Workspace"}</span><ChevronRight size={14} /><strong>{current?.title ?? "Enrollment profile"}</strong></div>
          </div>
          <div className="topbar-end">
            <div className="search-control">
              <button className="search-trigger" onClick={() => setCommand(true)} aria-label="Search workspace" aria-keyshortcuts="Control+K Meta+K"><Search size={17} /><span>Search workspace</span></button>
              <kbd aria-hidden="true">Ctrl K</kbd>
            </div>
            <span className="topbar-divider" />
            <span className="status ready" title="Historical data workspace"><i />Research mode</span>
            <Button size="icon" variant="ghost" aria-label="Toggle color theme" onClick={() => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}</Button>
            <Link href="/settings" className="avatar" aria-label="SA workspace settings">SA</Link>
          </div>
        </header>
        <main id="main" className="main" tabIndex={-1}>{children}<footer className="footer"><span>SAEWS · Smart Academic Early Warning System</span><Link href="/dataset"><Database size={13} />{health.data?.dataset_ready ? "OULAD connected" : "Dataset status"} <ArrowUpRight size={12} /></Link></footer></main>
      </div>
      <CommandPalette open={command} onOpenChange={setCommand} />
    </div>
  </WorkspaceContext.Provider>;
}

function Navigation({ path, collapsed, onSelect }: { path: string; collapsed: boolean; onSelect: () => void }) {
  return <>
    <Link href="/" className="brand" onClick={onSelect}><img src="/mark.svg" width="38" height="38" alt="" /><div><strong>SAEWS</strong><span>Academic Intelligence</span></div></Link>
    <nav aria-label="Workspace navigation">
      {NAVIGATION.map(group => <div className="nav-group" key={group.title}><div className="nav-label">{group.title}</div>
        {group.items.map(({ path: href, title, icon: Icon }) => <Link key={href} href={href} className={cn("nav-link", path === href && "nav-active")} aria-current={path === href ? "page" : undefined} aria-label={title} title={collapsed ? title : undefined} onClick={onSelect}>
          <Icon size={17} strokeWidth={1.8} /><span>{title}</span>
        </Link>)}</div>)}
    </nav>
    <Link className="sidebar-note" href="/methodology" onClick={onSelect}><span className="sidebar-note-icon"><CircleHelp size={17} /></span><span><strong>Research workspace</strong><small>OULAD · 2013–2014</small></span><ArrowUpRight size={13} /></Link>
  </>;
}

function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [query, setQuery] = useState("");
  const router = useRouter();
  const { settings } = useWorkspace();
  const entries = NAVIGATION.flatMap(group => group.items).filter(x => x.title.toLowerCase().includes(query.toLowerCase()));
  const results = useData<PageData<Enrollment>>("/students", { ...settings, search: query, size: 4 }, open && /^(EN|ST)-/i.test(query));
  const experiments = useData<Experiment[]>("/experiments", {}, open && query.length >= 3);
  const matches = (experiments.data ?? []).filter(row => row.id.includes(query.toLowerCase())).slice(0, 4);
  const navigate = (href: string) => { onOpenChange(false); setQuery(""); router.push(href); };
  return <Modal open={open} onOpenChange={onOpenChange} title="Search workspace" description="Find pages, enrollment identifiers, and experiment IDs.">
    <input className="input command-input" aria-label="Search pages and records" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search… e.g. Deep Learning Lab" autoComplete="off" />
    <div className="command-results">
      {entries.slice(0, 8).map(({ path, icon: Icon, title }) => <button key={path} onClick={() => navigate(path)}><Icon size={17} />{title}<ArrowUpRight size={14} /></button>)}
      {results.data?.items.map(row => <button key={row.enrollment_id} onClick={() => navigate(`/students/${row.enrollment_id}`)}><UsersRound size={17} />{row.enrollment_id} · {row.code_module}<ArrowUpRight size={14} /></button>)}
      {matches.map(row => <button key={row.id} onClick={() => navigate(`/experiments?run=${row.id}`)}><GitBranch size={17} />{row.name} · Week {row.horizon} · {row.id}<ArrowUpRight size={14} /></button>)}
      {query && !entries.length && !results.data?.items.length && !matches.length && <p className="muted">No matching results.</p>}
    </div>
  </Modal>;
}
