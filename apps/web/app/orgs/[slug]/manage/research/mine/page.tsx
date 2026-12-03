import { MyResearch } from "@/features/research/components/my-research"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <MyResearch slug={slug} />
}
