import type { User } from "@workspace/db"

import { canFor, orgContext } from "@/features/orgs/server"

import { needUniversity } from "./affiliation"

/** A university's Oversight side: "See colleges" (or managing them) at a university. */
export async function universitySide(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  needUniversity(
    ctx,
    ctx.org.type === "university" && canFor(ctx, "university.colleges", [])
      ? "university.colleges"
      : "university.view"
  )
  return ctx
}
