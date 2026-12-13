import { useQuery } from "@tanstack/react-query";

export const MODELS = { lstm: "LSTM", gru: "GRU", xgboost: "XGBoost", logistic: "Logistic regression", forest: "Random forest", dummy: "Dummy baseline" } as const;
export const WEEKS = [2, 4, 6, 8] as const;
export type Model = keyof typeof MODELS;
export type Week = typeof WEEKS[number];
export type Category = "High" | "Moderate" | "Low";
export type Params = Record<string, string | number | boolean | null | undefined>;
export type Context = { model: Model; week: Week; module: string; presentation: string };
export type Metric = {
  n: number; positives: number; alerts: number; coverage: number; accuracy: number; balanced_accuracy: number;
  precision: number; recall: number; f1: number; macro_f1: number; roc_auc: number | null; average_precision: number | null;
  brier: number; raw_brier: number | null; false_positive_rate: number; false_negative_rate: number;
  tn: number; fp: number; fn: number; tp: number;
};
export type Health = { status: string; dataset_ready: boolean; completed_experiments: number };
export type Enrollment = {
  enrollment_id: string; student: string; code_module: string; code_presentation: string;
  probability: number; category: Category; clicks: number; click_change: number; days_inactive: number;
  completion: number; overdue: number; review?: string; recommendation?: string;
};
export type Weekly = { week: number; clicks: number; active_days: number; submitted: number; overdue: number; due?: number; resources?: number };
export type OverviewData = {
  eligible: number; students: number; threshold: number; coverage: number; activity: Weekly[]; version: string;
  distribution: Record<Category, number>; queue: Enrollment[]; test: Metric; dataset_version: string; model: string; week: Week; cases: number;
  modules: { code_module: string; population: number; high: number; mean_risk: number }[];
};
export type PageData<T> = { items: T[]; total: number; page: number; size: number };
export type Prediction = { probability: number; category: Category; threshold: number; model: string; version: string; week: Week; input: string; recommendations: string[] };
export type Profile = {
  enrollment_id: string; student: string; code_module: string; code_presentation: string; eligible: boolean;
  prediction: Prediction | null; related: { enrollment_id: string; code_module: string; code_presentation: string }[];
};
export type Explanation = {
  method: string; unit: string; baseline: number | null; residual: number | null;
  features: { name: string; label: string; contribution: number; weekly: number[] }[];
  ablations: { group: string; probability: number; change: number }[];
};
export type Experiment = {
  id: string; model: Model; name: string; horizon: Week; seed: number; dataset_version: string; features: string;
  status: string; started_at: string; threshold?: number; validation?: Metric; test?: Metric; duration_seconds?: number;
  parameters?: number; inference_ms?: number; best_epoch?: number; config: Record<string, unknown>;
};
export type DetailExperiment = Experiment & {
  history: { epoch: number; train_loss: number; validation_loss: number; validation_ap: number; learning_rate: number }[];
  roc: [number, number][]; pr: [number, number][];
  calibration: { predicted: number; observed: number; n: number }[];
  raw_calibration: { predicted: number; observed: number; n: number }[];
  groups: { dimension: string; group: string; n: number; metrics?: Metric }[];
  importance: { name: string; label: string; ap_drop: number; n: number }[];
  checkpoint?: { file: string; sha256: string }; error?: string;
};
export type DataMeta = {
  name: string; source: string; publication: string; attribution: string; downloaded_at: string; license: string;
  license_url: string; sha256: string; students: number; enrollments: number; modules: number; presentations: number;
  vle_interactions: number; assessment_records: number; resource_types: string[]; module_codes: string[];
  tables: Record<string, { rows: number; columns: { name: string; type: string; missing: number }[] }>;
  unmatched_keys: Record<string, number>; duplicate_keys: Record<string, number>;
};
export type FeatureSchema = { version: string; names: string[]; primitives: string[]; resources: string[]; features: { name: string; label: string }[]; eligible: Record<string, number>; partition_students: Record<string, number> };
export const CASE_STATES = ["New", "Under Review", "Support Planned", "Follow-up", "Closed"] as const;
export type CaseStatus = typeof CASE_STATES[number];
export type ReviewCase = {
  id: number; enrollment_id: string; status: CaseStatus; advisor: string; support: string; follow_up: string | null; created: string;
  history: { id: number; status: string; note: string; created: string; advisor: string; support: string; follow_up: string | null }[];
};

export function url(path: string, params: Params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") query.set(key, String(value));
  }
  const suffix = query.toString();
  return `/api/v1${path}${suffix ? "?" + suffix : ""}`;
}

export async function api<T>(path: string, params: Params = {}, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url(path, params), { ...options, headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers } });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = body?.detail;
    throw new Error(typeof message === "string" ? message : Array.isArray(message) ? message.map(item => item.msg).join(". ") : `Request failed (${response.status})`);
  }
  return response.json();
}

export function useData<T>(path: string, params: Params = {}, enabled = true) {
  return useQuery({ queryKey: [path, params], queryFn: ({ signal }) => api<T>(path, params, { signal }), enabled });
}

export function send<T>(path: string, body: object, method = "POST") {
  return api<T>(path, {}, { method, body: JSON.stringify(body) });
}
