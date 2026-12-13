import { Empty, PageHeading, TextLink } from "@/components/blocks";

export default function MissingPage() {
  return <><PageHeading title="Page unavailable" description="The requested workspace page or enrollment identifier could not be found." /><Empty title="Check the URL"><TextLink href="/">Return to Overview</TextLink></Empty></>;
}
