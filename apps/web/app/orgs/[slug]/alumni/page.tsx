import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { AlumniNetwork } from "@/features/alumni/components/network"
import { getCurrentUser } from "@/features/auth/current-user"
import { OrgShell } from "@/features/home/components/org-shell"

export const metadata: Metadata = {
  title: "Alumni",
  robots: { index: false },
}

/** The alumni directory, and an alumnus's own profile. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ tab?: string }>
}) {
  const { slug } = await params
  const { tab } = await searchParams
  if (!(await getCurrentUser()))
    redirect(`/sign-in?callbackUrl=/orgs/${slug}/alumni`)
  return (
    <OrgShell slug={slug}>
      <AlumniNetwork slug={slug} tab={tab} />
    </OrgShell>
  )
}
