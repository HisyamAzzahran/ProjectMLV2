"use client";

import { Failure, PageHeading } from "@/components/blocks";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return <><PageHeading title="Workspace error" description="This view could not be rendered." /><Failure error={error} retry={reset} /></>;
}
