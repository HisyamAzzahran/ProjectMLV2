import { InterventionCenter } from "@/features/support";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const values = await searchParams;
  const value = values.enrollment;
  return <InterventionCenter initialEnrollment={typeof value === "string" ? value : ""} />;
}
