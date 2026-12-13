import { PredictionStudio } from "@/features/prediction";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const values = await searchParams;
  const value = values.enrollment;
  return <PredictionStudio initialEnrollment={typeof value === "string" ? value : ""} />;
}
