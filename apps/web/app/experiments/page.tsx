import { ExperimentRegistry } from "@/features/models";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const values = await searchParams;
  const value = values.run;
  return <ExperimentRegistry initial={typeof value === "string" ? value : ""} />;
}
