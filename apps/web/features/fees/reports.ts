import {
  feeConcessions,
  feeHeads,
  feePayments,
  feePlans,
  getDb,
  groupMembers,
  sql,
  studentRecords,
  users,
  type User,
} from "@workspace/db"
import type { Permission } from "@workspace/judge"
import { z } from "zod"

import { today } from "@/features/catalog/server"
import { canFor, orgContext, type OrgContext } from "@/features/orgs/server"
import { ApiError } from "@/lib/api/route"
import { likeTerm, pageOf } from "@/lib/api/paging"

import { queueDuesRefresh } from "./dues"
import { CONCESSION_REASON, MODE_LABEL } from "./ledger"
import { needFees } from "./server"

/*
 * Fee reports (See fees, scoped): collection over a range of days (by mode, head and
 * collector, and every receipt), dues and defaulters (from the kept dues table, features/fees/
 * dues.ts, paged and totalled in SQL at any size), and concessions given. Each covers only the students of the groups
 * the person's role covers, or everyone with an organization-wide grant. CSV of each.
 */

const { and, desc, eq, gte, inArray, lt } = sql
const raw = sql.sql

const SEES: Permission[] = ["fees.view", "fees.collect", "fees.concede"]

export const reportQuerySchema = z.object({
  kind: z.enum(["collection", "dues", "concessions"]),
  /** YYYY-MM-DD, collection only: from this day through `to`. */
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** Dues only: students in this group or one inside it. */
  groupId: z.uuid().optional(),
  overdueOnly: z.enum(["true", "false"]).optional(),
  /** Dues only: a page of 100, and a search by name, email or admission number. */
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  q: z.string().trim().max(100).optional(),
})

/** The students this person may see fees of: null for everyone (an organization-wide grant). */
async function visibleStudents(ctx: OrgContext) {
  if (SEES.some((p) => canFor(ctx, p, []))) return null
  const groups = ctx.groups
    .filter((g) => SEES.some((p) => canFor(ctx, p, [[g.id]])))
    .map((g) => g.id)
  if (groups.length === 0)
    throw new ApiError(
      403,
      "forbidden",
      "Fee reports aren't part of your role."
    )
  const rows = await getDb()
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(inArray(groupMembers.groupId, groups))
  return new Set(rows.map((r) => r.userId))
}

/** The groups whose students this person may see fees of: null for everyone. */
function visibleGroups(ctx: OrgContext) {
  if (SEES.some((p) => canFor(ctx, p, []))) return null
  const groups = ctx.groups
    .filter((g) => SEES.some((p) => canFor(ctx, p, [[g.id]])))
    .map((g) => g.id)
  if (groups.length === 0)
    throw new ApiError(
      403,
      "forbidden",
      "Fee reports aren't part of your role."
    )
  return groups
}

/** A group and every group inside it. */
function subtree(ctx: OrgContext, groupId: string) {
  const ids = new Set([groupId])
  let grew = true
  while (grew) {
    grew = false
    for (const g of ctx.groups)
      if (g.parentId && ids.has(g.parentId) && !ids.has(g.id)) {
        ids.add(g.id)
        grew = true
      }
  }
  return ids
}

async function names(ids: string[]) {
  if (ids.length === 0)
    return new Map<
      string,
      { name: string; email: string; admissionNo: string | null }
    >()
  const rows = await getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      admissionNo: studentRecords.admissionNo,
    })
    .from(users)
    .leftJoin(studentRecords, eq(studentRecords.userId, users.id))
    .where(inArray(users.id, ids))
  return new Map(
    rows.map((r) => [
      r.id,
      { name: r.name ?? r.email, email: r.email, admissionNo: r.admissionNo },
    ])
  )
}

export async function feeReport(
  slug: string,
  user: User,
  input: z.infer<typeof reportQuerySchema>
) {
  const ctx = await orgContext(slug, user)
  needFees(ctx)
  if (input.kind === "dues") return duesReport(ctx, input)
  const visible = await visibleStudents(ctx)
  const seen = (id: string) => visible === null || visible.has(id)
  const day = await today()
  const db = getDb()

  if (input.kind === "collection") {
    const to = input.to ?? day
    const from = input.from ?? `${day.slice(0, 7)}-01`
    if (from > to)
      throw new ApiError(
        400,
        "bad_range",
        "The first day comes after the last."
      )
    const end = new Date(`${to}T00:00:00Z`)
    end.setUTCDate(end.getUTCDate() + 1)
    const [rows, heads, collectors] = await Promise.all([
      db
        .select({
          id: feePayments.id,
          studentId: feePayments.studentId,
          amount: feePayments.amount,
          mode: feePayments.mode,
          receiptNo: feePayments.receiptNo,
          paidAt: feePayments.paidAt,
          allocation: feePayments.allocation,
          collectedBy: feePayments.collectedBy,
          plan: feePlans.name,
        })
        .from(feePayments)
        .innerJoin(feePlans, eq(feePlans.id, feePayments.planId))
        .where(
          and(
            eq(feePayments.orgId, ctx.org.id),
            eq(feePayments.status, "paid"),
            gte(feePayments.paidAt, new Date(`${from}T00:00:00Z`)),
            lt(feePayments.paidAt, end)
          )
        )
        .orderBy(desc(feePayments.paidAt)),
      db
        .select({ id: feeHeads.id, name: feeHeads.name })
        .from(feeHeads)
        .where(eq(feeHeads.orgId, ctx.org.id)),
      db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .innerJoin(feePayments, eq(feePayments.collectedBy, users.id))
        .where(eq(feePayments.orgId, ctx.org.id)),
    ])
    const mine = rows.filter((r) => seen(r.studentId))
    const who = await names([...new Set(mine.map((r) => r.studentId))])
    const headName = new Map(heads.map((h) => [h.id, h.name]))
    const collector = new Map(collectors.map((c) => [c.id, c.name ?? c.email]))
    const sum = (key: (r: (typeof mine)[number]) => string) => {
      const totals = new Map<string, number>()
      for (const r of mine)
        totals.set(key(r), (totals.get(key(r)) ?? 0) + r.amount)
      return [...totals]
        .map(([label, amount]) => ({ label, amount }))
        .sort((a, b) => b.amount - a.amount)
    }
    const byHead = new Map<string, number>()
    for (const r of mine)
      for (const a of r.allocation) {
        const label =
          a.headId === "fine"
            ? "Late fines"
            : a.headId === "advance"
              ? "Advances"
              : (headName.get(a.headId) ?? "Fee")
        byHead.set(label, (byHead.get(label) ?? 0) + a.amount)
      }
    return {
      kind: "collection" as const,
      from,
      to,
      total: mine.reduce((n, r) => n + r.amount, 0),
      count: mine.length,
      byMode: sum((r) => MODE_LABEL[r.mode] ?? r.mode),
      byHead: [...byHead]
        .map(([label, amount]) => ({ label, amount }))
        .sort((a, b) => b.amount - a.amount),
      byCollector: sum((r) =>
        r.mode === "online"
          ? "Online (Razorpay)"
          : (collector.get(r.collectedBy ?? "") ?? "—")
      ),
      rows: mine.map((r) => ({
        id: r.id,
        receiptNo: r.receiptNo,
        paidAt: r.paidAt,
        student: who.get(r.studentId)?.name ?? "",
        admissionNo: who.get(r.studentId)?.admissionNo ?? null,
        plan: r.plan,
        mode: MODE_LABEL[r.mode] ?? r.mode,
        amount: r.amount,
      })),
    }
  }

  const rows = await db
    .select({
      id: feeConcessions.id,
      studentId: feeConcessions.studentId,
      plan: feePlans.name,
      head: feeHeads.name,
      percent: feeConcessions.percent,
      amount: feeConcessions.amount,
      reason: feeConcessions.reason,
      note: feeConcessions.note,
      givenBy: users.name,
      createdAt: feeConcessions.createdAt,
    })
    .from(feeConcessions)
    .innerJoin(feePlans, eq(feePlans.id, feeConcessions.planId))
    .leftJoin(feeHeads, eq(feeHeads.id, feeConcessions.headId))
    .leftJoin(users, eq(users.id, feeConcessions.givenBy))
    .where(eq(feeConcessions.orgId, ctx.org.id))
    .orderBy(desc(feeConcessions.createdAt))
  const mine = rows.filter((r) => seen(r.studentId))
  const who = await names([...new Set(mine.map((r) => r.studentId))])
  return {
    kind: "concessions" as const,
    count: mine.length,
    rows: mine.map((r) => ({
      ...r,
      student: who.get(r.studentId)?.name ?? "",
      admissionNo: who.get(r.studentId)?.admissionNo ?? null,
      head: r.head ?? "Whole plan",
      reason: CONCESSION_REASON[r.reason] ?? r.reason,
    })),
  }
}

/** A cell made safe for spreadsheets: quoted, and never read as a formula. */
const cell = (v: unknown) => {
  let text = v === null || v === undefined ? "" : String(v)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

/** The report as CSV, every row. */
export function feeReportCsv(report: Awaited<ReturnType<typeof feeReport>>) {
  const lines: unknown[][] = []
  if (report.kind === "collection") {
    lines.push([
      "Receipt",
      "Paid on",
      "Student",
      "Admission no.",
      "Plan",
      "Mode",
      "Amount",
    ])
    for (const r of report.rows)
      lines.push([
        r.receiptNo,
        r.paidAt?.toISOString().slice(0, 10),
        r.student,
        r.admissionNo,
        r.plan,
        r.mode,
        r.amount,
      ])
  } else if (report.kind === "dues") {
    lines.push([
      "Student",
      "Email",
      "Admission no.",
      "Plans",
      "Owed",
      "Overdue",
      "Days late",
    ])
    for (const r of report.rows)
      lines.push([
        r.student,
        r.email,
        r.admissionNo,
        r.plans,
        r.owed,
        r.overdue,
        r.daysLate,
      ])
  } else {
    lines.push([
      "Student",
      "Admission no.",
      "Plan",
      "Off",
      "Concession",
      "Reason",
      "Note",
      "Given by",
      "On",
    ])
    for (const r of report.rows)
      lines.push([
        r.student,
        r.admissionNo,
        r.plan,
        r.head,
        r.percent ? `${r.percent}%` : r.amount,
        r.reason,
        r.note,
        r.givenBy,
        r.createdAt.toISOString().slice(0, 10),
      ])
  }
  return lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n"
}

/**
 * Dues and defaulters from the kept dues table: each student's plans summed, most overdue first,
 * 100 a page (or every row for the CSV), filtered and totalled in the database.
 */
async function duesReport(
  ctx: OrgContext,
  input: z.infer<typeof reportQuerySchema>,
  all = false
) {
  const groups = visibleGroups(ctx)
  const inGroup = input.groupId ? [...subtree(ctx, input.groupId)] : null
  const db = getDb()
  const day = await today()
  const where = raw`d.org_id = ${ctx.org.id}
    ${groups ? raw`and d.student_id in (select user_id from group_members where group_id = any(${raw.param(groups)}::uuid[]))` : raw``}
    ${inGroup ? raw`and d.student_id in (select user_id from group_members where group_id = any(${raw.param(inGroup)}::uuid[]))` : raw``}
    ${input.q ? raw`and (u.name ilike ${likeTerm(input.q)} or u.email ilike ${likeTerm(input.q)} or r.admission_no ilike ${likeTerm(input.q)})` : raw``}`
  const per = raw`
    select d.student_id, sum(d.owed)::float8 as owed, sum(d.overdue)::float8 as overdue,
      max(d.days_late)::int as days_late,
      string_agg(p.name, ', ' order by p.name) as plans,
      min(coalesce(u.name, u.email)) as student, min(u.email) as email,
      min(r.admission_no) as admission_no
    from fee_dues d
    join users u on u.id = d.student_id
    join fee_plans p on p.id = d.plan_id
    left join student_records r on r.org_id = d.org_id and r.user_id = d.student_id
    where ${where}
    group by d.student_id
    ${input.overdueOnly === "true" ? raw`having sum(d.overdue) > 0` : raw``}`
  const [[totals], [asOf]] = await Promise.all([
    db.execute<{
      students: number
      owed: number
      overdue: number
      overdue_students: number
    }>(raw`
      select count(*)::int as students, coalesce(sum(owed), 0)::float8 as owed,
        coalesce(sum(overdue), 0)::float8 as overdue,
        count(*) filter (where overdue > 0)::int as overdue_students
      from (${per}) s`),
    db.execute<{ at: string | null }>(raw`
      select max(computed_at)::text as at from fee_dues where org_id = ${ctx.org.id}`),
  ])
  const total = totals?.students ?? 0
  const at = pageOf(total, input.page ?? 1, 100)
  const rows = await db.execute<{
    student_id: string
    owed: number
    overdue: number
    days_late: number
    plans: string
    student: string
    email: string
    admission_no: string | null
  }>(raw`
    select * from (${per}) s
    order by s.overdue desc, s.owed desc, s.student
    ${all ? raw`` : raw`limit 100 offset ${at.offset}`}`)
  return {
    kind: "dues" as const,
    today: day,
    asOf: asOf?.at ?? null,
    students: total,
    owed: totals?.owed ?? 0,
    overdue: totals?.overdue ?? 0,
    overdueStudents: totals?.overdue_students ?? 0,
    page: at.page,
    pages: at.pages,
    perPage: 100,
    rows: [...rows].map((r) => ({
      studentId: r.student_id,
      student: r.student,
      email: r.email,
      admissionNo: r.admission_no,
      plans: r.plans,
      owed: r.owed,
      overdue: r.overdue,
      daysLate: r.days_late,
    })),
  }
}

/** Every dues row, for the CSV. */
export async function duesForCsv(
  slug: string,
  user: User,
  input: z.infer<typeof reportQuerySchema>
) {
  const ctx = await orgContext(slug, user)
  needFees(ctx)
  return duesReport(ctx, input, true)
}

/** Works everyone's dues out again now (a background job), for whoever may see fee reports. */
export async function refreshDuesNow(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  needFees(ctx)
  visibleGroups(ctx)
  return { job: await queueDuesRefresh(ctx.org.id, user.id) }
}
