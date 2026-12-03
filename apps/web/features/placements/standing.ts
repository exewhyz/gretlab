import {
  getDb,
  groupMembers,
  orgGroups,
  orgMembers,
  orgRoles,
  placementApplications,
  placementProfiles,
  ratingChanges,
  roleAssignments,
  sql,
  submissions,
  users,
  type User,
} from "@workspace/db"
import type { Standing } from "@workspace/judge"

import { chainOf, type OrgContext } from "@/features/orgs/server"
import { likeTerm } from "@/lib/api/paging"
import { reportCard } from "@/features/results/report-cards"
import { universityResultsOf } from "@/features/university/exams"

/*
 * A student as the placement cell sees them: their classes (with the groups above), passing
 * year, CGPA and backlogs (the university's published results when the college is affiliated,
 * else its own grade cards, else a CGPA the office set by hand), their best offer, and their
 * coding record from the lab. Imports nothing from the placements server, so the server can
 * call it when a drive opens.
 */

const { and, desc, eq, sql: raw } = { ...sql, sql: sql.sql }

export type Academic = {
  cgpa: number | null
  backlogs: number | null
  /** Where the CGPA came from. */
  from: "university" | "college" | "office" | null
}

/** CGPA and backlogs from published results. Never throws: no results is no CGPA. */
async function academicOf(ctx: OrgContext, student: User): Promise<Academic> {
  if (ctx.org.type === "college") {
    const uni = await universityResultsOf(ctx.org.id, student.id).catch(
      () => null
    )
    if (uni && uni.cgpa !== null) {
      // The latest exam of each semester counts, as in the CGPA.
      const latest = new Map<number, number>()
      for (const e of uni.exams) latest.set(e.semester, e.result.backlogs)
      return {
        cgpa: uni.cgpa,
        backlogs: [...latest.values()].reduce((a, b) => a + b, 0),
        from: "university",
      }
    }
  }
  // The college's own grade cards, read as the student reads them: published exams only.
  const card = await reportCard(ctx.org.slug, student, "me").catch(() => null)
  if (card?.credits?.cgpa != null)
    return {
      cgpa: card.credits.cgpa,
      backlogs: card.credits.backlogs,
      from: "college",
    }
  return { cgpa: null, backlogs: null, from: null }
}

/** Problems solved (graded and accepted) and the latest contest rating. */
export async function codingRecord(userId: string) {
  const db = getDb()
  const [[solved], [rating]] = await Promise.all([
    db
      .select({
        n: raw<number>`count(distinct ${submissions.problemId})::int`,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          eq(submissions.kind, "submit"),
          eq(submissions.verdict, "AC")
        )
      ),
    db
      .select({ after: ratingChanges.after })
      .from(ratingChanges)
      .where(eq(ratingChanges.userId, userId))
      .orderBy(desc(ratingChanges.createdAt))
      .limit(1),
  ])
  return { solved: solved?.n ?? 0, rating: rating?.after ?? null }
}

/** The groups a person sits in, with every group above them. */
export async function groupsWithParents(ctx: OrgContext, userId: string) {
  const rows = await getDb()
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .innerJoin(orgGroups, eq(groupMembers.groupId, orgGroups.id))
    .where(
      and(eq(groupMembers.userId, userId), eq(orgGroups.orgId, ctx.org.id))
    )
  return [...new Set(rows.flatMap((r) => chainOf(ctx, r.groupId)))]
}

/** Their best offer still standing here (offered or accepted), lakh a year. */
export async function bestOffer(orgId: string, userId: string) {
  const [row] = await getDb()
    .select({
      ctc: raw<number | null>`max(${placementApplications.offerCtc})`,
    })
    .from(placementApplications)
    .where(
      and(
        eq(placementApplications.orgId, orgId),
        eq(placementApplications.studentId, userId),
        raw`${placementApplications.status} in ('offered', 'accepted')`
      )
    )
  return row?.ctc ?? null
}

export async function profileOf(orgId: string, userId: string) {
  const [row] = await getDb()
    .select()
    .from(placementProfiles)
    .where(
      and(
        eq(placementProfiles.orgId, orgId),
        eq(placementProfiles.userId, userId)
      )
    )
  return row ?? null
}

/** Everything eligibility needs about one student, with where the CGPA came from. */
export async function standingOf(ctx: OrgContext, student: User) {
  const [profile, groupIds, offer, academic] = await Promise.all([
    profileOf(ctx.org.id, student.id),
    groupsWithParents(ctx, student.id),
    bestOffer(ctx.org.id, student.id),
    academicOf(ctx, student),
  ])
  const office = profile?.cgpaOverride ?? null
  const cgpa = academic.cgpa ?? office
  const standing: Standing = {
    groupIds,
    passingYear: profile?.passingYear ?? null,
    cgpa,
    backlogs: academic.backlogs,
    optedOut: profile?.optedOut ?? false,
    bestOfferCtc: offer,
  }
  return {
    standing,
    profile,
    academic: {
      ...academic,
      cgpa,
      from:
        academic.cgpa !== null
          ? academic.from
          : office !== null
            ? ("office" as const)
            : null,
    },
  }
}

/** The groups under (and including) some groups; none: every group. */
export function groupsUnder(ctx: OrgContext, audience: string[]) {
  const scope = new Set(audience)
  return ctx.groups
    .filter(
      (g) => scope.size === 0 || chainOf(ctx, g.id).some((id) => scope.has(id))
    )
    .map((g) => g.id)
}

/**
 * Which users are students of some groups: active members sitting in one of them, holding
 * no role that grants something (staff who sit in a group aren't students). A condition on
 * `users`, so lists page and count in the database.
 */
export function studentsWhere(ctx: OrgContext, groups: string[], q?: string) {
  return and(
    raw`${users.disabled} is not true`,
    raw`exists (select 1 from ${orgMembers} m where m.user_id = ${users.id}
      and m.org_id = ${ctx.org.id} and m.status = 'active')`,
    raw`exists (select 1 from ${groupMembers} gm where gm.user_id = ${users.id}
      and gm.group_id = any(${sql.sql.param(groups)}::uuid[]))`,
    raw`not exists (select 1 from ${roleAssignments} ra
      join ${orgRoles} r on r.id = ra.role_id
      where ra.org_id = ${ctx.org.id} and ra.user_id = ${users.id}
      and (coalesce(r.system_key, '') in ('owner', 'admin', 'teacher')
        or (r.system_key is null and jsonb_array_length(r.permissions) > 0)))`,
    q
      ? raw`(${users.name} ilike ${likeTerm(q)} or ${users.email} ilike ${likeTerm(q)})`
      : undefined
  )
}
