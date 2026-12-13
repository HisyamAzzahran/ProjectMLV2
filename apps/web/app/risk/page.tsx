import { EnrollmentTable } from "@/features/enrollments";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const values = await searchParams;
  const value = values.category;
  return <EnrollmentTable initialCategory={typeof value === "string" ? value : ""} />;
}
