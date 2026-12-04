import type { OrgContext } from "@/features/orgs/server"
import { notify } from "@/features/notifications/server"
import { orgPages } from "@/lib/paths"

/** Tells new alumni they're in the network, where Alumni is switched on. Never throws. */
export async function welcomeAlumni(ctx: OrgContext, userIds: string[]) {
  if (userIds.length === 0 || !ctx.modules.has("alumni")) return
  await notify(userIds, {
    kind: "alumni_welcome",
    orgId: ctx.org.id,
    title: `Welcome to the ${ctx.org.name} alumni network`,
    body: "Tell your college where you are now, and choose whether other alumni and students can find you.",
    href: orgPages(ctx.org.slug).alumni,
  }).catch(() => undefined)
}
