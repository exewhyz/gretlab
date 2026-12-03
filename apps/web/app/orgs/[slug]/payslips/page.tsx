import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { getCurrentUser } from "@/features/auth/current-user"
import { OrgShell } from "@/features/home/components/org-shell"
import { MyPayslips } from "@/features/payroll/components/my-payslips"

export const metadata: Metadata = {
  title: "My payslips",
  robots: { index: false },
}

/** A staff member's own payslips. */
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  if (!(await getCurrentUser()))
    redirect(`/sign-in?callbackUrl=/orgs/${slug}/payslips`)
  return (
    <OrgShell slug={slug}>
      <MyPayslips slug={slug} />
    </OrgShell>
  )
}
