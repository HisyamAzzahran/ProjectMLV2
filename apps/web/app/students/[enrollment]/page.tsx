import { notFound } from "next/navigation";
import { ProfilePage } from "@/features/profile";

export default async function Page({ params }: { params: Promise<{ enrollment: string }> }) {
  const { enrollment } = await params;
  if (!/^EN-[0-9A-F]{16}$/.test(enrollment)) notFound();
  return <ProfilePage enrollment={enrollment} />;
}
