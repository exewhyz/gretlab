import {
  getDb,
  placementApplications,
  placementCompanies,
  placementDrives,
  placementProfiles,
  sql,
  users,
  type User,
} from "@workspace/db"
import {
  driveEligibility,
  placementNext,
  readPlacementSettings,
  type PlacementStatus,
} from "@workspace/judge"
import { z } from "zod"

import { dbNow } from "@/features/exams/sittings"
import { pathName } from "@/features/campus/people"
import { writeAudit } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { paged, type PageQuery } from "@/lib/api/paging"

import {
  classPassingYearSchema,
  placementProfileSchema,
  studentPlacementSchema,
} from "./schemas"
import { driveIn, placementContext } from "./server"
import {
  codingRecord,
  groupsUnder,
  standingOf,
  studentsWhere,
} from "./standing"

/*
 * The students' side of the placement cell: their own profile (résumé link, skills, opting
 * out), their standing (CGPA and backlogs from results, coding record from the lab), the
 * drives they're for with whether they're eligible and why not, applying and withdrawing.
 * And the office's list of students, where it sets passing-out years and a CGPA by hand.
 */

const { and, asc, eq, sql: raw } = { ...sql, sql: sql.sql }

/** A member of an organization with Placements on; others have no placements here. */
async function student(slug: string, user: User) {
  const { ctx } = await placementContext(slug, user)
  if (ctx.membership?.status !== "active")
    throw notFound("Placements are for this organization's students.")
  return ctx
}

const roundName = (
  drive: { rounds: { name: string }[] },
  status: string,
  round: number
) => (status === "in_process" ? (drive.rounds[round]?.name ?? null) : null)

/** The student's page: their profile and standing, and the drives that are for them. */
export async function myPlacements(slug: string, user: User) {
  const ctx = await student(slug, user)
  const db = getDb()
  const settings = readPlacementSettings(ctx.org.moduleSettings)
  const [{ standing, profile, academic }, coding, drives, mine, now] =
    await Promise.all([
      standingOf(ctx, user),
      codingRecord(user.id),
      db
        .select({ drive: placementDrives, company: placementCompanies.name })
        .from(placementDrives)
        .innerJoin(
          placementCompanies,
          eq(placementCompanies.id, placementDrives.companyId)
        )
        .where(
          and(
            eq(placementDrives.orgId, ctx.org.id),
            raw`${placementDrives.status} <> 'draft'`
          )
        )
        .orderBy(asc(placementDrives.closesAt)),
      db
        .select()
        .from(placementApplications)
        .where(
          and(
            eq(placementApplications.orgId, ctx.org.id),
            eq(placementApplications.studentId, user.id)
          )
        ),
      dbNow(),
    ])
  const applied = new Map(mine.map((a) => [a.driveId, a]))
  const reaches = (audience: string[]) =>
    audience.length === 0 || audience.some((g) => standing.groupIds.includes(g))
  const shown = drives
    // Open drives for their classes still taking applications (or about to), and every
    // drive they applied to.
    .filter(
      ({ drive }) =>
        applied.has(drive.id) ||
        (drive.status === "open" &&
          now <= drive.closesAt &&
          reaches(drive.audience))
    )
    .map(({ drive, company }) => {
      const application = applied.get(drive.id) ?? null
      const check = driveEligibility(
        {
          groupIds: drive.audience,
          passingYear: drive.passingYear,
          minCgpa: drive.minCgpa,
          maxBacklogs: drive.maxBacklogs,
          ctc: drive.ctc,
        },
        standing,
        settings
      )
      const window =
        now < drive.opensAt
          ? ("soon" as const)
          : now > drive.closesAt
            ? ("closed" as const)
            : ("open" as const)
      return {
        id: drive.id,
        company,
        title: drive.title,
        role: drive.role,
        kind: drive.kind,
        ctc: drive.ctc,
        stipend: drive.stipend,
        location: drive.location,
        description: drive.description,
        opensAt: drive.opensAt,
        closesAt: drive.closesAt,
        status: drive.status,
        window,
        rounds: drive.rounds.map((r) => r.name),
        eligible: check.eligible,
        reasons: check.reasons,
        canApply:
          !application &&
          drive.status === "open" &&
          window === "open" &&
          check.eligible,
        application: application && {
          status: application.status,
          round: application.round,
          roundName: roundName(drive, application.status, application.round),
          offerCtc: application.offerCtc,
          offeredOn: application.offeredOn,
          appliedAt: application.appliedAt,
          canWithdraw: placementNext(application.status, "withdraw", {
            round: application.round,
            rounds: drive.rounds.length,
          }).ok,
        },
      }
    })
  return {
    profile: {
      resumeUrl: profile?.resumeUrl ?? "",
      skills: profile?.skills ?? "",
      note: profile?.note ?? "",
      optedOut: profile?.optedOut ?? false,
      progression: profile?.progression ?? "",
      progressionNote: profile?.progressionNote ?? "",
    },
    standing: {
      passingYear: standing.passingYear,
      cgpa: academic.cgpa,
      cgpaFrom: academic.from,
      backlogs: standing.backlogs,
      bestOfferCtc: standing.bestOfferCtc,
    },
    coding,
    settings,
    drives: shown,
  }
}

/** A student saves their own profile. */
export async function saveMyProfile(
  slug: string,
  user: User,
  input: z.infer<typeof placementProfileSchema>
) {
  const ctx = await student(slug, user)
  const before = (
    await getDb()
      .select({ optedOut: placementProfiles.optedOut })
      .from(placementProfiles)
      .where(
        and(
          eq(placementProfiles.orgId, ctx.org.id),
          eq(placementProfiles.userId, user.id)
        )
      )
  )[0]
  await getDb()
    .insert(placementProfiles)
    .values({ orgId: ctx.org.id, userId: user.id, ...input })
    .onConflictDoUpdate({
      target: [placementProfiles.orgId, placementProfiles.userId],
      set: { ...input, updatedAt: new Date() },
    })
  if ((before?.optedOut ?? false) !== input.optedOut)
    await writeAudit(
      ctx,
      "placement.profile",
      input.optedOut ? "Opted out of placements" : "Opted back in to placements"
    )
  return { ok: true }
}

/** A student applies to an open drive they're eligible for, while it takes applications. */
export async function applyToDrive(slug: string, user: User, driveId: string) {
  const ctx = await student(slug, user)
  const drive = await driveIn(ctx, driveId)
  if (drive.status !== "open")
    throw new ApiError(409, "not_open", "This drive isn't taking applications.")
  const now = await dbNow()
  if (now < drive.opensAt)
    throw new ApiError(409, "not_yet", "Applications haven't opened yet.")
  if (now > drive.closesAt)
    throw new ApiError(409, "closed", "Applications have closed.")
  const { standing } = await standingOf(ctx, user)
  const check = driveEligibility(
    {
      groupIds: drive.audience,
      passingYear: drive.passingYear,
      minCgpa: drive.minCgpa,
      maxBacklogs: drive.maxBacklogs,
      ctc: drive.ctc,
    },
    standing,
    readPlacementSettings(ctx.org.moduleSettings)
  )
  if (!check.eligible)
    throw new ApiError(409, "not_eligible", check.reasons.join(" "))
  const [row] = await getDb()
    .insert(placementApplications)
    .values({ orgId: ctx.org.id, driveId, studentId: user.id })
    .onConflictDoNothing()
    .returning()
  if (!row)
    throw new ApiError(
      409,
      "already_applied",
      "You've already applied to this drive."
    )
  await writeAudit(ctx, "placement.apply", `Applied to ${drive.title}`)
  return { status: row.status }
}

/** A student withdraws while their application is in process. */
export async function withdrawFromDrive(
  slug: string,
  user: User,
  driveId: string
) {
  const ctx = await student(slug, user)
  const drive = await driveIn(ctx, driveId)
  const [application] = await getDb()
    .select()
    .from(placementApplications)
    .where(
      and(
        eq(placementApplications.driveId, driveId),
        eq(placementApplications.studentId, user.id)
      )
    )
  if (!application) throw notFound("You haven't applied to this drive.")
  const next = placementNext(
    application.status as PlacementStatus,
    "withdraw",
    {
      round: application.round,
      rounds: drive.rounds.length,
    }
  )
  if (!next.ok) throw new ApiError(409, "cant_withdraw", next.problem)
  await getDb()
    .update(placementApplications)
    .set({ status: next.status, updatedAt: new Date() })
    .where(
      and(
        eq(placementApplications.id, application.id),
        eq(placementApplications.status, application.status)
      )
    )
  await writeAudit(ctx, "placement.apply", `Withdrew from ${drive.title}`)
  return { status: next.status }
}

/* ---------- the office's list of students ---------- */

async function officeContext(slug: string, user: User, write: boolean) {
  const { ctx, can } = await placementContext(slug, user)
  if (!(write ? can.drives : can.view))
    throw new ApiError(
      403,
      "forbidden",
      "Running placements isn't part of your role."
    )
  return ctx
}

const STUDENT_PAGE = 25

/**
 * The students of a class (or all), a page at a time, with their passing-out year, CGPA and
 * where it came from, backlogs, profile and coding record. Standing is worked out only for
 * the page's students.
 */
export async function placementStudents(
  slug: string,
  user: User,
  query: PageQuery & { groupId?: string }
) {
  const ctx = await officeContext(slug, user, false)
  if (query.groupId && !ctx.groups.some((g) => g.id === query.groupId))
    throw notFound("No such class here.")
  const groups = groupsUnder(ctx, query.groupId ? [query.groupId] : [])
  const where = groups.length ? studentsWhere(ctx, groups, query.q) : raw`false`
  const db = getDb()
  const page = await paged({
    page: query.page ?? 1,
    perPage: STUDENT_PAGE,
    count: async () =>
      (
        await db
          .select({ n: raw<number>`count(*)::int` })
          .from(users)
          .where(where)
      )[0]!.n,
    rows: (limit, offset) =>
      db
        .select()
        .from(users)
        .where(where)
        .orderBy(asc(users.name), asc(users.email))
        .limit(limit)
        .offset(offset),
  })
  const items = await Promise.all(
    page.items.map(async (s) => {
      const [{ standing, profile, academic }, coding] = await Promise.all([
        standingOf(ctx, s),
        codingRecord(s.id),
      ])
      const leaf = ctx.groups.find(
        (g) =>
          standing.groupIds.includes(g.id) &&
          !ctx.groups.some(
            (c) => c.parentId === g.id && standing.groupIds.includes(c.id)
          )
      )
      return {
        id: s.id,
        name: s.name ?? s.email,
        email: s.email,
        className: leaf ? pathName(ctx, leaf.id) : "",
        passingYear: standing.passingYear,
        cgpa: academic.cgpa,
        cgpaFrom: academic.from,
        cgpaOverride: profile?.cgpaOverride ?? null,
        progression: profile?.progression ?? "",
        backlogs: standing.backlogs,
        optedOut: standing.optedOut,
        resumeUrl: profile?.resumeUrl ?? "",
        skills: profile?.skills ?? "",
        coding,
      }
    })
  )
  return {
    ...page,
    items,
    students: items,
    groups: ctx.groups.map((g) => ({
      id: g.id,
      name: g.name,
      parentId: g.parentId,
    })),
    levels: ctx.org.groupLevels,
    can: { edit: (await placementContext(slug, user)).can.drives },
  }
}

async function needStudent(slug: string, user: User, studentId: string) {
  const ctx = await officeContext(slug, user, true)
  if (!z.uuid().safeParse(studentId).success) throw notFound("Not found")
  const [row] = await getDb()
    .select()
    .from(users)
    .where(
      and(eq(users.id, studentId), studentsWhere(ctx, groupsUnder(ctx, [])))
    )
  if (!row) throw notFound("No such student here.")
  return { ctx, student: row }
}

/** The office sets one student's passing-out year and a CGPA by hand. */
export async function setStudentPlacement(
  slug: string,
  user: User,
  studentId: string,
  input: z.infer<typeof studentPlacementSchema>
) {
  const { ctx, student: s } = await needStudent(slug, user, studentId)
  await getDb()
    .insert(placementProfiles)
    .values({ orgId: ctx.org.id, userId: s.id, ...input })
    .onConflictDoUpdate({
      target: [placementProfiles.orgId, placementProfiles.userId],
      set: { ...input, updatedAt: new Date() },
    })
  await writeAudit(
    ctx,
    "placement.student",
    `${s.name ?? s.email}: passing out ${input.passingYear ?? "not set"}, CGPA set by hand ${input.cgpaOverride ?? "none"}`
  )
  return { ok: true }
}

/** The office sets a passing-out year for every student of a class. */
export async function setClassPassingYear(
  slug: string,
  user: User,
  input: z.infer<typeof classPassingYearSchema>
) {
  const ctx = await officeContext(slug, user, true)
  if (!ctx.groups.some((g) => g.id === input.groupId))
    throw notFound("No such class here.")
  const groups = groupsUnder(ctx, [input.groupId])
  const db = getDb()
  const result = await db.execute<{ n: number }>(raw`
    with picked as (
      select ${users.id} as id from ${users} where ${studentsWhere(ctx, groups)}
    ), saved as (
      insert into ${placementProfiles} (org_id, user_id, passing_year)
      select ${ctx.org.id}, id, ${input.passingYear} from picked
      on conflict (org_id, user_id)
      do update set passing_year = excluded.passing_year, updated_at = now()
      returning 1
    )
    select count(*)::int as n from saved`)
  const n = result[0]?.n ?? 0
  await writeAudit(
    ctx,
    "placement.student",
    `${pathName(ctx, input.groupId)}: passing out ${input.passingYear} for ${n} students`
  )
  return { students: n }
}
