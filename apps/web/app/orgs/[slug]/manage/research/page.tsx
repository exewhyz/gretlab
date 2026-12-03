import { ResearchCell } from "@/features/research/components/research-cell"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <ResearchCell slug={slug} />
}
