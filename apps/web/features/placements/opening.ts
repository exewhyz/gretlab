import {
  getDb,
  notifications,
  placementCompanies,
  placementDrives,
  placementProfiles,
  sql,
  users,
  type User,
} from "@workspace/db"
import { driveEligibility, lakh, readPlacementSettings } from "@workspace/judge"

import { enqueue, kickJobs } from "@/features/jobs/server"
import { notify } from "@/features/notifications/server"
import type { OrgContext } from "@/features/orgs/server"
import { getSettings } from "@/features/settings/server"
import { orgPages } from "@/lib/paths"

import { groupsUnder, standingOf, studentsWhere } from "./standing"

/*
 * When a drive first opens, every student it's for who is eligible is told (event
 * `placement.update`, which can also go by SMS and WhatsApp). A background job (kind
 * `placements.notify`, features/jobs) works through the students in steps, in id order, so a
 * drive for a whole university finishes however long it takes. The cheap bars (opted out,
 * passing-out year) are checked in the query, so standing is worked out only for those still
 * in. A step that runs again tells nobody twice: anyone already told about the drive is skipped.
 */

const { and, asc, eq, gt, sql: raw } = { ...sql, sql: sql.sql }

/** Students a step looks at. */
export const NOTIFY_STEP = 200
/** Standings worked out at once (each reads the student's results). */
const AT_ONCE = 8

type Drive = typeof placementDrives.$inferSelect

/** Queues the notice for a drive that has just opened. */
export async function queueOpeningNotice(
  ctx: OrgContext,
  user: User,
  drive: Drive
) {
  await enqueue(getDb(), {
    kind: "placements.notify",
    orgId: ctx.org.id,
    userId: user.id,
    input: { slug: ctx.org.slug, driveId: drive.id },
  })
  kickJobs()
}

function candidates(ctx: OrgContext, drive: Drive, groups: string[]) {
  return and(
    studentsWhere(ctx, groups),
    raw`${placementProfiles.optedOut} is not true`,
    drive.passingYear === null
      ? undefined
      : eq(placementProfiles.passingYear, drive.passingYear)
  )
}

/** One step: the next students after `after` (an id), the eligible among them told. */
export async function tellEligiblePart(
  ctx: OrgContext,
  drive: Drive,
  after: string | null,
  size = NOTIFY_STEP
) {
  const db = getDb()
  const groups = groupsUnder(ctx, drive.audience)
  if (groups.length === 0 || drive.status !== "open")
    return { told: 0, seen: 0, total: 0, next: after, done: true }
  const withProfiles = () =>
    db
      .select({ user: users })
      .from(users)
      .leftJoin(
        placementProfiles,
        and(
          eq(placementProfiles.userId, users.id),
          eq(placementProfiles.orgId, ctx.org.id)
        )
      )
  const [page, [count], [company], settings] = await Promise.all([
    withProfiles()
      .where(
        and(
          candidates(ctx, drive, groups),
          after ? gt(users.id, after) : undefined
        )
      )
      .orderBy(asc(users.id))
      .limit(size),
    db
      .select({ n: raw<number>`count(*)::int` })
      .from(users)
      .leftJoin(
        placementProfiles,
        and(
          eq(placementProfiles.userId, users.id),
          eq(placementProfiles.orgId, ctx.org.id)
        )
      )
      .where(candidates(ctx, drive, groups)),
    db
      .select({ name: placementCompanies.name })
      .from(placementCompanies)
      .where(eq(placementCompanies.id, drive.companyId)),
    getSettings(),
  ])
  const title = `New drive: ${company?.name ?? "A company"}, ${drive.title}`
  const href = orgPages(ctx.org.slug).placements
  const ids = page.map((p) => p.user.id)
  const already = new Set(
    ids.length
      ? (
          await db
            .select({ userId: notifications.userId })
            .from(notifications)
            .where(
              and(
                sql.inArray(notifications.userId, ids),
                eq(notifications.kind, "placement"),
                eq(notifications.title, title)
              )
            )
        ).map((r) => r.userId)
      : []
  )
  const placement = readPlacementSettings(ctx.org.moduleSettings)
  const bars = {
    groupIds: drive.audience,
    passingYear: drive.passingYear,
    minCgpa: drive.minCgpa,
    maxBacklogs: drive.maxBacklogs,
    ctc: drive.ctc,
  }
  const todo = page.filter((p) => !already.has(p.user.id))
  const eligible: string[] = []
  for (let i = 0; i < todo.length; i += AT_ONCE) {
    const checked = await Promise.all(
      todo.slice(i, i + AT_ONCE).map(async ({ user }) => {
        const { standing } = await standingOf(ctx, user)
        return driveEligibility(bars, standing, placement).eligible
          ? user.id
          : null
      })
    )
    eligible.push(...checked.filter((id): id is string => id !== null))
  }
  if (eligible.length) {
    const closes = drive.closesAt.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      timeZone: settings["site.timezone"],
    })
    await notify(eligible, {
      kind: "placement",
      orgId: ctx.org.id,
      title,
      body: `${drive.kind === "internship" ? "Internship" : lakh(drive.ctc)}. You're eligible; apply by ${closes}.`,
      href,
    })
  }
  return {
    told: eligible.length,
    seen: page.length,
    total: count?.n ?? 0,
    next: page.at(-1)?.user.id ?? after,
    done: page.length < size,
  }
}
