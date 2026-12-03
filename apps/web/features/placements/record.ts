import {
  getDb,
  groupMembers,
  orgGroups,
  placementApplications,
  placementCompanies,
  placementDrives,
  placementProfiles,
  sql,
  studentRecords,
  universityRegistrations,
  users,
  type User,
} from "@workspace/db"
import { z } from "zod"

import { pathName } from "@/features/campus/people"
import { chainOf, writeAudit, type OrgContext } from "@/features/orgs/server"
import { SEAL } from "@/features/records/records-core"
import { enqueue, kickJobs } from "@/features/jobs/server"
import { ApiError } from "@/lib/api/route"
import { byName } from "@/lib/by-name"
import { unseal } from "@/lib/sealed"

import { driveIn, placementContext } from "./server"
import {
  codingRecord,
  groupsUnder,
  standingOf,
  studentsWhere,
} from "./standing"

/*
 * What leaves the placement office: a drive's applicants as a CSV for the recruiter (never a
 * phone number unless the office ticks it; formulas defused; every download logged), and the
 * placement record by passing-out year and branch, with its companies.
 */

const { and, asc, eq, sql: raw } = { ...sql, sql: sql.sql }

/** A CSV cell: quoted, and never read by a spreadsheet as a formula. */
const cell = (v: unknown) => {
  let text = v === null || v === undefined ? "" : String(v)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}
const csv = (rows: unknown[][]) =>
  rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"

async function viewer(slug: string, user: User) {
  const { ctx, can } = await placementContext(slug, user)
  if (!can.view)
    throw new ApiError(
      403,
      "forbidden",
      "Running placements isn't part of your role."
    )
  return ctx
}

/** The deepest group a person sits in, by its full path; "" for none. */
async function classesOf(ctx: OrgContext, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>()
  const rows = await getDb()
    .select({ userId: groupMembers.userId, groupId: groupMembers.groupId })
    .from(groupMembers)
    .innerJoin(orgGroups, eq(orgGroups.id, groupMembers.groupId))
    .where(
      and(
        eq(orgGroups.orgId, ctx.org.id),
        sql.inArray(groupMembers.userId, ids)
      )
    )
  const out = new Map<string, string>()
  for (const r of rows) {
    const best = out.get(r.userId)
    const depth = chainOf(ctx, r.groupId).length
    if (!best || depth > Number(best.split("\0")[0]))
      out.set(r.userId, `${depth}\0${r.groupId}`)
  }
  return new Map(
    [...out].map(([u, v]) => [u, pathName(ctx, v.split("\0")[1]!)])
  )
}

/** Up to this many standings are worked out at once. */
const AT_ONCE = 8

async function inBatches<T, R>(items: T[], f: (t: T) => Promise<R>) {
  const out: R[] = []
  for (let i = 0; i < items.length; i += AT_ONCE)
    out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(f))))
  return out
}

export const exportQuerySchema = z.object({
  /** Applicants at this round (its index), or with this status; none: everyone. */
  round: z.coerce.number().int().min(0).max(20).optional(),
  status: z
    .enum([
      "in_process",
      "selected",
      "offered",
      "accepted",
      "declined",
      "not_selected",
      "withdrawn",
    ])
    .optional(),
  phone: z
    .enum(["0", "1"])
    .optional()
    .transform((v) => v === "1"),
})

const STATUS: Record<string, string> = {
  in_process: "In process",
  not_selected: "Not selected",
  selected: "Selected",
  offered: "Offer made",
  accepted: "Offer accepted",
  declined: "Offer declined",
  withdrawn: "Withdrawn",
}

/** Rows of a drive the export covers: everyone, a round's applicants, or one status. */
function exportWhere(
  drive: { id: string },
  query: z.infer<typeof exportQuerySchema>
) {
  return and(
    eq(placementApplications.driveId, drive.id),
    query.round !== undefined
      ? and(
          eq(placementApplications.status, "in_process"),
          eq(placementApplications.round, query.round)
        )
      : undefined,
    query.status ? eq(placementApplications.status, query.status) : undefined
  )
}

function whichOf(
  drive: { rounds: { name: string }[] },
  query: z.infer<typeof exportQuerySchema>
) {
  return query.round !== undefined
    ? `at ${drive.rounds[query.round]?.name ?? "a round"}`
    : query.status
      ? STATUS[query.status]!.toLowerCase()
      : "all"
}

/** Applicants a step of the export writes: each one's standing reads their results. */
export const EXPORT_PART = 200

/**
 * Part of a drive's applicants as CSV for the recruiter, from `offset` (the header with the
 * first). Checked as the person exporting at every step, so losing access stops the export.
 */
export async function driveExportPart(
  slug: string,
  user: User,
  driveId: string,
  query: z.infer<typeof exportQuerySchema>,
  offset: number,
  size: number
) {
  const ctx = await viewer(slug, user)
  const drive = await driveIn(ctx, driveId)
  const db = getDb()
  const where = exportWhere(drive, query)
  const [[count], rows] = await Promise.all([
    db
      .select({ n: raw<number>`count(*)::int` })
      .from(placementApplications)
      .where(where),
    db
      .select({
        application: placementApplications,
        user: users,
        admissionNo: studentRecords.admissionNo,
        phone: studentRecords.phone,
        regNo: raw<string | null>`(select ${universityRegistrations.regNo}
          from ${universityRegistrations}
          where ${universityRegistrations.collegeId} = ${ctx.org.id}
            and ${universityRegistrations.studentId} = ${users.id}
            and ${universityRegistrations.status} = 'approved' limit 1)`,
      })
      .from(placementApplications)
      .innerJoin(users, eq(users.id, placementApplications.studentId))
      .leftJoin(
        studentRecords,
        and(
          eq(studentRecords.orgId, ctx.org.id),
          eq(studentRecords.userId, users.id)
        )
      )
      .where(where)
      .orderBy(asc(users.name), asc(users.email), asc(users.id))
      .limit(size)
      .offset(offset),
  ])
  const classes = await classesOf(
    ctx,
    rows.map((r) => r.user.id)
  )
  const details = await inBatches(rows, async (r) => {
    const [{ standing, profile, academic }, coding] = await Promise.all([
      standingOf(ctx, r.user),
      codingRecord(r.user.id),
    ])
    return { standing, profile, academic, coding }
  })
  const lines: unknown[][] =
    offset === 0
      ? [
          [
            "Name",
            "Email",
            "Admission no.",
            "University reg. no.",
            "Class",
            "Passing out",
            "CGPA",
            "Backlogs",
            "Résumé",
            "Skills",
            "Note",
            "Problems solved",
            "Contest rating",
            "Status",
            ...drive.rounds.map((r) => r.name),
            ...(drive.kind === "internship" ? [] : ["Offer (LPA)"]),
            ...(query.phone ? ["Phone"] : []),
          ],
        ]
      : []
  rows.forEach((r, i) => {
    const d = details[i]!
    const a = r.application
    lines.push([
      r.user.name ?? "",
      r.user.email,
      r.admissionNo ?? "",
      r.regNo ?? "",
      classes.get(r.user.id) ?? "",
      d.standing.passingYear ?? "",
      d.academic.cgpa === null ? "" : d.academic.cgpa.toFixed(2),
      d.standing.backlogs ?? "",
      d.profile?.resumeUrl ?? "",
      d.profile?.skills ?? "",
      d.profile?.note ?? "",
      d.coding.solved,
      d.coding.rating ?? "",
      a.status === "in_process"
        ? `At ${drive.rounds[a.round]?.name ?? "the first round"}`
        : STATUS[a.status],
      ...drive.rounds.map((round) => {
        const res = a.results[round.id]
        if (!res) return ""
        return `${res.passed ? "Cleared" : "Not cleared"}${typeof res.score === "number" ? ` (${res.score})` : ""}`
      }),
      ...(drive.kind === "internship" ? [] : [a.offerCtc ?? ""]),
      ...(query.phone ? [unseal(SEAL, r.phone) ?? ""] : []),
    ])
  })
  const name = `${drive.title}-${whichOf(drive, query)}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  return {
    filename: `${name || "applicants"}.csv`,
    text: lines.length ? csv(lines) : "",
    total: count?.n ?? 0,
    next: offset + rows.length,
  }
}

async function logExport(
  ctx: OrgContext,
  drive: { title: string; rounds: { name: string }[] },
  query: z.infer<typeof exportQuerySchema>,
  count: number
) {
  await writeAudit(
    ctx,
    "placement.export",
    `Downloaded ${drive.title}'s applicants (${whichOf(drive, query)}, ${count})${query.phone ? " with phone numbers" : ""}`
  )
}

/** Starts the recruiter's CSV as a background job (features/jobs), for any number of applicants. */
export async function startDriveExport(
  slug: string,
  user: User,
  driveId: string,
  query: z.infer<typeof exportQuerySchema>
) {
  const ctx = await viewer(slug, user)
  const drive = await driveIn(ctx, driveId)
  const [count] = await getDb()
    .select({ n: raw<number>`count(*)::int` })
    .from(placementApplications)
    .where(exportWhere(drive, query))
  await logExport(ctx, drive, query, count?.n ?? 0)
  const job = await enqueue(getDb(), {
    kind: "placements.csv",
    orgId: ctx.org.id,
    userId: user.id,
    input: { slug, driveId: drive.id, query },
  })
  kickJobs()
  return { job }
}

/** The whole CSV in one request, for API callers and small drives. Logged too. */
export async function driveExport(
  slug: string,
  user: User,
  driveId: string,
  query: z.infer<typeof exportQuerySchema>
) {
  const part = await driveExportPart(
    slug,
    user,
    driveId,
    query,
    0,
    Number.MAX_SAFE_INTEGER
  )
  const ctx = await viewer(slug, user)
  await logExport(ctx, await driveIn(ctx, driveId), query, part.total)
  return { filename: part.filename, body: part.text }
}

/* ---------- the placement record ---------- */

/**
 * The placement record of a passing-out year: by branch (the top group a student sits under),
 * students eligible (not opted out), placed (a full-time offer standing), offers, and the
 * highest, median and average of each placed student's best package; internships counted
 * apart; and each company's offers. Without a year, the latest one students have.
 */
export async function placementRecord(
  slug: string,
  user: User,
  asked?: number
) {
  const ctx = await viewer(slug, user)
  const db = getDb()
  const years = (
    await db
      .selectDistinct({ year: placementProfiles.passingYear })
      .from(placementProfiles)
      .where(
        and(
          eq(placementProfiles.orgId, ctx.org.id),
          raw`${placementProfiles.passingYear} is not null`
        )
      )
  )
    .map((r) => r.year!)
    .sort((a, b) => b - a)
  const year = asked ?? years[0] ?? null
  const groups = groupsUnder(ctx, [])
  if (year === null || groups.length === 0)
    return { year, years, total: null, branches: [], companies: [] }
  // Each group with the top group above it: a student's branch. Counted in the database, so a
  // year of any size is one pass.
  const tops = ctx.groups.map((g) => {
    const chain = chainOf(ctx, g.id)
    return [g.id, chain[chain.length - 1] ?? g.id] as const
  })
  const students = raw`
    tops as (
      select * from unnest(
        ${raw.param(tops.map((t) => t[0]))}::uuid[],
        ${raw.param(tops.map((t) => t[1]))}::uuid[]
      ) as t(group_id, top)
    ),
    s as (
      select ${users.id} as id, ${placementProfiles.optedOut} as opted_out,
        (select min(tops.top::text) from ${groupMembers} gm
          join tops on tops.group_id = gm.group_id
          where gm.user_id = ${users.id}) as branch
      from ${users}
      join ${placementProfiles} on ${placementProfiles.userId} = ${users.id}
        and ${placementProfiles.orgId} = ${ctx.org.id}
      where ${studentsWhere(ctx, groups)}
        and ${placementProfiles.passingYear} = ${year}
    ),
    offers as (
      select a.student_id, a.status, a.offer_ctc, a.drive_id
      from ${placementApplications} a
      where a.org_id = ${ctx.org.id}
        and a.status in ('offered', 'accepted')
        and a.student_id in (select id from s)
    )`
  const [figures, companies] = await Promise.all([
    db.execute<{
      branch: string | null
      total: number
      students: number
      eligible: number
      placed: number
      offers: number
      highest: number | null
      median: number | null
      average: number | null
      internships: number
    }>(raw`
      with ${students},
      best as (
        select student_id, max(offer_ctc) as best, count(offer_ctc)::int as n,
          (count(*) - count(offer_ctc))::int as intern
        from offers group by student_id
      )
      select s.branch, grouping(s.branch)::int as total,
        count(*)::int as students,
        count(*) filter (where not s.opted_out)::int as eligible,
        count(best.best)::int as placed,
        coalesce(sum(best.n), 0)::int as offers,
        max(best.best)::float8 as highest,
        (percentile_cont(0.5) within group (order by best.best))::float8 as median,
        avg(best.best)::float8 as average,
        coalesce(sum(best.intern), 0)::int as internships
      from s left join best on best.student_id = s.id
      group by rollup(s.branch)`),
    db.execute<{
      name: string
      offers: number
      accepted: number
      highest: number | null
    }>(raw`
      with ${students}
      select c.name, count(*)::int as offers,
        count(*) filter (where offers.status = 'accepted')::int as accepted,
        max(offers.offer_ctc)::float8 as highest
      from offers
      join ${placementDrives} d on d.id = offers.drive_id
      join ${placementCompanies} c on c.id = d.company_id
      group by c.name
      order by count(*) desc, c.name`),
  ])
  const two = (v: number | null) =>
    v === null ? null : Math.round(Number(v) * 100) / 100
  const shape = (r: (typeof figures)[number]) => ({
    students: r.students,
    eligible: r.eligible,
    placed: r.placed,
    placedPercent:
      r.eligible > 0 ? Math.round((r.placed / r.eligible) * 1000) / 10 : null,
    offers: r.offers,
    highest: two(r.highest),
    median: two(r.median),
    average: two(r.average),
    internships: r.internships,
  })
  const total = figures.find((r) => r.total === 1)
  return {
    year,
    years: years.includes(year) ? years : [year, ...years],
    total: total && total.students > 0 ? shape(total) : null,
    branches: figures
      .filter((r) => r.total === 0)
      .map((r) => ({
        id: r.branch ?? "",
        name: r.branch
          ? (ctx.groups.find((g) => g.id === r.branch)?.name ?? "")
          : "No class",
        ...shape(r),
      }))
      .sort((a, b) => byName(a.name, b.name)),
    companies: companies.map((c) => ({ ...c, highest: two(c.highest) })),
  }
}

/** The record as CSV: the branches, the total, then the companies. */
export async function placementRecordCsv(
  slug: string,
  user: User,
  year?: number
) {
  const r = await placementRecord(slug, user, year)
  const lines: unknown[][] = [
    [
      "Branch",
      "Students",
      "Eligible",
      "Placed",
      "Placed %",
      "Offers",
      "Highest (LPA)",
      "Median (LPA)",
      "Average (LPA)",
      "Internships",
    ],
  ]
  const row = (name: string, f: NonNullable<typeof r.total>) => [
    name,
    f.students,
    f.eligible,
    f.placed,
    f.placedPercent ?? "",
    f.offers,
    f.highest ?? "",
    f.median ?? "",
    f.average ?? "",
    f.internships,
  ]
  for (const b of r.branches) lines.push(row(b.name, b))
  if (r.total) lines.push(row("All", r.total))
  lines.push([], ["Company", "Offers", "Accepted", "Highest (LPA)"])
  for (const c of r.companies)
    lines.push([c.name, c.offers, c.accepted, c.highest ?? ""])
  return {
    filename: `placement-record-${r.year ?? "none"}.csv`,
    body: csv(lines),
  }
}
