import { DriveEditor } from "@/features/placements/components/drive-editor"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string; id: string }>
}) {
  const { slug, id } = await params
  return <DriveEditor slug={slug} id={id} />
}
