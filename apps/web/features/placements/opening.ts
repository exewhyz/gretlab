import {
  getDb,
  placementCompanies,
  placementDrives,
  placementProfiles,
  sql,
  users,
} from "@workspace/db"
import { driveEligibility, lakh, readPlacementSettings } from "@workspace/judge"

import { notify } from "@/features/notifications/server"
import type { OrgContext } from "@/features/orgs/server"
import { getSettings } from "@/features/settings/server"
import { reportError } from "@/lib/report-error"
import { orgPages } from "@/lib/paths"

import { groupsUnder, standingOf, studentsWhere } from "./standing"

/*
 * When a drive first opens, every student it's for who is eligible is told (event
 * `placement.update`, which can also go by SMS and WhatsApp). Runs after the office's request
 * answers. Students are read a page at a time, and the cheap bars (opted out, passing-out year)
 * are checked in the query, so academic standing is worked out only for those still in.
 */

const { and, asc, eq, sql: raw } = { ...sql, sql: sql.sql }

const PAGE = 500
/** Standings worked out at once (each reads the student's results). */
const AT_ONCE = 8

type Drive = typeof placementDrives.$inferSelect

export async function tellEligible(ctx: OrgContext, drive: Drive) {
  try {
    const db = getDb()
    const settings = readPlacementSettings(ctx.org.moduleSettings)
    const groups = groupsUnder(ctx, drive.audience)
    if (groups.length === 0) return 0
    const [company] = await db
      .select({ name: placementCompanies.name })
      .from(placementCompanies)
      .where(eq(placementCompanies.id, drive.companyId))
    const bars = {
      groupIds: drive.audience,
      passingYear: drive.passingYear,
      minCgpa: drive.minCgpa,
      maxBacklogs: drive.maxBacklogs,
      ctc: drive.ctc,
    }
    const tz = (await getSettings())["site.timezone"]
    const closes = drive.closesAt.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      timeZone: tz,
    })
    let told = 0
    for (let offset = 0; ; offset += PAGE) {
      const page = await db
        .select({ user: users })
        .from(users)
        .leftJoin(
          placementProfiles,
          and(
            eq(placementProfiles.userId, users.id),
            eq(placementProfiles.orgId, ctx.org.id)
          )
        )
        .where(
          and(
            studentsWhere(ctx, groups),
            raw`${placementProfiles.optedOut} is not true`,
            drive.passingYear === null
              ? undefined
              : eq(placementProfiles.passingYear, drive.passingYear)
          )
        )
        .orderBy(asc(users.id))
        .limit(PAGE)
        .offset(offset)
      const eligible: string[] = []
      for (let i = 0; i < page.length; i += AT_ONCE) {
        const chunk = page.slice(i, i + AT_ONCE)
        const checked = await Promise.all(
          chunk.map(async ({ user }) => {
            const { standing } = await standingOf(ctx, user)
            return driveEligibility(bars, standing, settings).eligible
              ? user.id
              : null
          })
        )
        eligible.push(...checked.filter((id): id is string => id !== null))
      }
      if (eligible.length) {
        await notify(eligible, {
          kind: "placement",
          orgId: ctx.org.id,
          title: `New drive: ${company?.name ?? "A company"}, ${drive.title}`,
          body: `${drive.kind === "internship" ? "Internship" : lakh(drive.ctc)}. You're eligible; apply by ${closes}.`,
          href: orgPages(ctx.org.slug).placements,
        })
        told += eligible.length
      }
      if (page.length < PAGE) break
    }
    return told
  } catch (error) {
    reportError(error, { where: "placement opening notice" })
    return 0
  }
}
