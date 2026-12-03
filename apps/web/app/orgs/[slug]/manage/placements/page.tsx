import { PlacementsOffice } from "@/features/placements/components/office"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <PlacementsOffice slug={slug} />
}
