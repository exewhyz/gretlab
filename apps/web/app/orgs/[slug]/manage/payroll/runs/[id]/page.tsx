import { RunPage } from "@/features/payroll/components/runs"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string; id: string }>
}) {
  const { slug, id } = await params
  return <RunPage slug={slug} id={id} />
}
