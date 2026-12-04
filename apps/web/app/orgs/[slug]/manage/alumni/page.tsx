import { AlumniOffice } from "@/features/alumni/components/office"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <AlumniOffice slug={slug} />
}
