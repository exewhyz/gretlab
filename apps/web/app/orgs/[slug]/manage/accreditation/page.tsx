import { AccreditationPage } from "@/features/accreditation/components/accreditation-page"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <AccreditationPage slug={slug} />
}
