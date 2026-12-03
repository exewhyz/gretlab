import { PayrollPage } from "@/features/payroll/components/payroll-page"

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <PayrollPage slug={slug} />
}
