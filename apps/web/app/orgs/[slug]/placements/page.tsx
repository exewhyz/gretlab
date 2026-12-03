import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { getCurrentUser } from "@/features/auth/current-user"
import { OrgShell } from "@/features/home/components/org-shell"
import { MyPlacements } from "@/features/placements/components/my-placements"

export const metadata: Metadata = {
  title: "Placements",
  robots: { index: false },
}

/** A student's placements: their profile, standing and drives. */
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  if (!(await getCurrentUser()))
    redirect(`/sign-in?callbackUrl=/orgs/${slug}/placements`)
  return (
    <OrgShell slug={slug}>
      <MyPlacements slug={slug} />
    </OrgShell>
  )
}
