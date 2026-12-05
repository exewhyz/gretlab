import {
  getDb,
  payrollLines,
  payrollRuns,
  salaryStructures,
  sql,
  staffPay,
  users,
  type User,
} from "@workspace/db"
import {
  payrollLine,
  payrollYear,
  storedLine,
  type Adjustment,
  type SalaryComponent,
} from "@workspace/judge"
import { z } from "zod"

import { enqueue, kickJobs } from "@/features/jobs/server"
import { writeAudit, type OrgContext } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm, paged, type PageQuery } from "@/lib/api/paging"

import { tellPayslips } from "./outputs"
import { rulesForYear } from "./rules"
import { payrollContext, payrollDesk, readPayrollSettings } from "./setup"

/*
 * A month's payroll (the owner's decisions, 3 December 2026): prepared by a background job
 * (`payroll.prepare`, 100 staff a step) from each person's pay, the month's unpaid days (approved
 * unpaid leave and days marked absent or half-day), the rules of its financial year (only once
 * checked) and the year's earlier approved months; adjusted line by line; then approved by someone
 * other than whoever last prepared or adjusted it, which locks it.
 */

const { and, asc, desc, eq, gt, sql: raw } = { ...sql, sql: sql.sql }

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const PREPARE_STEP = 100

export const adjustmentSchema = z.object({
  name: z.string().trim().min(1, "Name it").max(60),
  type: z.enum(["earning", "deduction"]),
  amount: z.number().int().min(1).max(100_000_000),
  reason: z.string().trim().min(1, "Say why").max(200),
  /** An earning that isn't taxable (gratuity within its tax-free limit). */
  taxable: z.boolean().optional(),
})

async function runIn(ctx: OrgContext, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("Month not found")
  const [run] = await getDb()
    .select()
    .from(payrollRuns)
    .where(and(eq(payrollRuns.id, id), eq(payrollRuns.orgId, ctx.org.id)))
  if (!run) throw notFound("Month not found")
  return run
}

/** Every month's run, newest first. */
export async function listRuns(slug: string, user: User) {
  const { ctx, can } = await payrollDesk(slug, user, false)
  const runs = await getDb()
    .select()
    .from(payrollRuns)
    .where(eq(payrollRuns.orgId, ctx.org.id))
    .orderBy(desc(payrollRuns.month))
  return { can, runs }
}

/** Starts preparing a month (again, while it isn't approved), as a background job. */
export async function prepareMonth(slug: string, user: User, month: string) {
  const { ctx } = await payrollDesk(slug, user, true)
  if (!MONTH.test(month))
    throw new ApiError(400, "bad_month", "A month, like 2026-04.")
  await rulesForYear(payrollYear(month))
  const db = getDb()
  const [existing] = await db
    .select()
    .from(payrollRuns)
    .where(and(eq(payrollRuns.orgId, ctx.org.id), eq(payrollRuns.month, month)))
  if (existing?.status === "approved")
    throw new ApiError(409, "approved", "This month is approved and locked.")
  if (existing?.status === "preparing") {
    // Being prepared now, unless the job preparing it is gone (a run cut off is prepared again).
    const [live] = await db.execute<{ id: string }>(raw`
      select id from jobs where kind = 'payroll.prepare' and org_id = ${ctx.org.id}
        and input->>'runId' = ${existing.id} and status in ('queued', 'running') limit 1`)
    if (live)
      throw new ApiError(409, "preparing", "This month is being prepared.")
  }
  const [run] = existing
    ? await db
        .update(payrollRuns)
        .set({ status: "preparing", preparedBy: user.id })
        .where(eq(payrollRuns.id, existing.id))
        .returning()
    : await db
        .insert(payrollRuns)
        .values({
          orgId: ctx.org.id,
          month,
          status: "preparing",
          preparedBy: user.id,
        })
        .returning()
  const job = await enqueue(db, {
    kind: "payroll.prepare",
    orgId: ctx.org.id,
    userId: user.id,
    input: { slug, runId: run!.id },
  })
  kickJobs()
  await writeAudit(ctx, "payroll.run", `Prepared payroll for ${month}`)
  return { run: run!, job }
}

/** Unpaid days in a month by person: approved unpaid leave (by overlap) and absences. */
async function unpaidDaysOf(orgId: string, month: string, ids: string[]) {
  if (ids.length === 0) return new Map<string, number>()
  const first = `${month}-01`
  const rows = await getDb().execute<{ user_id: string; days: number }>(raw`
    with m as (select ${first}::date as s, (${first}::date + interval '1 month' - interval '1 day')::date as e),
    leave as (
      select l.user_id,
        sum(case when l.half_day then 0.5 else
          l.days * (least(l.ends_on::date, m.e) - greatest(l.starts_on::date, m.s) + 1)::float8
            / nullif((l.ends_on::date - l.starts_on::date + 1), 0) end) as days
      from leave_requests l, m
      where l.org_id = ${orgId} and l.kind = 'staff' and l.status = 'approved' and l.type = 'unpaid'
        and l.starts_on::date <= m.e and l.ends_on::date >= m.s
        and l.user_id = any(${raw.param(ids)}::uuid[])
      group by l.user_id
    ),
    absent as (
      select a.user_id,
        sum(case a.status when 'absent' then 1 when 'half_day' then 0.5 else 0 end)::float8 as days
      from staff_attendance a, m
      where a.org_id = ${orgId} and a.day::date between m.s and m.e
        and a.user_id = any(${raw.param(ids)}::uuid[])
      group by a.user_id
    )
    select u.id::text as user_id, coalesce(l.days, 0) + coalesce(a.days, 0) as days
    from unnest(${raw.param(ids)}::uuid[]) as u(id)
    left join leave l on l.user_id = u.id
    left join absent a on a.user_id = u.id`)
  return new Map(
    rows.map((r) => [r.user_id, Math.round(Number(r.days) * 2) / 2])
  )
}

/** This financial year's earlier approved months, by person: taxable pay and TDS. */
async function sofarOf(orgId: string, month: string, ids: string[]) {
  const fy = payrollYear(month)
  const start = `${fy.slice(0, 4)}-04`
  const rows = await getDb().execute<{
    user_id: string
    taxable: number
    tds: number
  }>(raw`
    select l.user_id::text, coalesce(sum(l.taxable), 0)::float8 as taxable,
      coalesce(sum(l.tds), 0)::float8 as tds
    from (
      select l.user_id, (l.detail->>'taxable')::numeric as taxable, l.tds
      from payroll_lines l join payroll_runs r on r.id = l.run_id
      where r.org_id = ${orgId} and r.status = 'approved' and r.month >= ${start} and r.month < ${month}
        and l.user_id = any(${raw.param(ids)}::uuid[])
      union all
      -- Pay earlier in this financial year, before payroll here.
      select p.user_id, p.prior_taxable, p.prior_tds
      from staff_pay p
      where p.org_id = ${orgId} and p.prior_fy = ${fy} and p.user_id = any(${raw.param(ids)}::uuid[])
    ) l
    group by l.user_id`)
  return new Map(
    rows.map((r) => [
      r.user_id,
      { taxable: Number(r.taxable), tds: Number(r.tds) },
    ])
  )
}

/**
 * Works out some people's lines for a run and saves them, keeping each line's adjustments.
 * Used by the job (a step's staff) and by adjusting (one person).
 */
async function computeLines(
  ctx: { orgId: string; moduleSettings: unknown },
  run: typeof payrollRuns.$inferSelect,
  people: {
    userId: string
    pay: typeof staffPay.$inferSelect
    components: SalaryComponent[]
  }[],
  adjustmentsOf?: Map<string, Adjustment[]>
) {
  if (people.length === 0) return
  const db = getDb()
  const rules = await rulesForYear(payrollYear(run.month))
  const settings = readPayrollSettings(ctx.moduleSettings)
  const ids = people.map((p) => p.userId)
  const [unpaid, sofar, existing] = await Promise.all([
    unpaidDaysOf(ctx.orgId, run.month, ids),
    sofarOf(ctx.orgId, run.month, ids),
    db
      .select({
        userId: payrollLines.userId,
        adjustments: payrollLines.adjustments,
      })
      .from(payrollLines)
      .where(
        and(
          eq(payrollLines.runId, run.id),
          sql.inArray(payrollLines.userId, ids)
        )
      ),
  ])
  const kept = new Map(
    existing.map((e) => [e.userId, e.adjustments as unknown as Adjustment[]])
  )
  for (const p of people) {
    const adjustments = adjustmentsOf?.get(p.userId) ?? kept.get(p.userId) ?? []
    const line = payrollLine({
      rules,
      structure: p.components,
      amounts: p.pay.amounts,
      month: run.month,
      unpaidDays: unpaid.get(p.userId) ?? 0,
      state: settings.state,
      pfBasis: settings.pfBasis,
      gender: p.pay.gender,
      regime: p.pay.regime,
      declared: p.pay.declared,
      adjustments,
      sofar: sofar.get(p.userId) ?? { taxable: 0, tds: 0 },
    })
    const stored = storedLine(line, rules)
    const values = {
      ...stored,
      detail: stored.detail as Record<string, unknown>,
      adjustments: adjustments as unknown as Record<string, unknown>[],
    }
    await db
      .insert(payrollLines)
      .values({ runId: run.id, userId: p.userId, ...values })
      .onConflictDoUpdate({
        target: [payrollLines.runId, payrollLines.userId],
        set: values,
      })
  }
}

async function paidStaff(
  orgId: string,
  after: string | null,
  limit: number,
  only?: string
) {
  return getDb()
    .select({ pay: staffPay, components: salaryStructures.components })
    .from(staffPay)
    .innerJoin(salaryStructures, eq(salaryStructures.id, staffPay.structureId))
    .where(
      and(
        eq(staffPay.orgId, orgId),
        eq(staffPay.active, true),
        after ? gt(staffPay.userId, after) : undefined,
        only ? eq(staffPay.userId, only) : undefined
      )
    )
    .orderBy(asc(staffPay.userId))
    .limit(limit)
}

/** One step of preparing: the next staff after `after`; at the end, totals and status. */
export async function preparePart(
  orgId: string,
  runId: string,
  after: string | null
) {
  const db = getDb()
  const [run] = await db
    .select()
    .from(payrollRuns)
    .where(eq(payrollRuns.id, runId))
  if (!run || run.orgId !== orgId) throw new Error("No such payroll month")
  if (run.status === "approved")
    return { seen: 0, total: 0, next: after, done: true }
  const [org] = await db.execute<{ module_settings: unknown }>(
    raw`select module_settings from organizations where id = ${orgId}`
  )
  const rows = await paidStaff(orgId, after, PREPARE_STEP)
  await computeLines(
    { orgId, moduleSettings: org?.module_settings },
    run,
    rows.map((r) => ({
      userId: r.pay.userId,
      pay: r.pay,
      components: r.components as unknown as SalaryComponent[],
    }))
  )
  const [count] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(staffPay)
    .where(and(eq(staffPay.orgId, orgId), eq(staffPay.active, true)))
  const done = rows.length < PREPARE_STEP
  if (done) {
    // Anyone no longer paid leaves the month; the totals are the lines'.
    await db.execute(raw`
      delete from payroll_lines l where l.run_id = ${run.id} and not exists (
        select 1 from staff_pay p where p.org_id = ${orgId} and p.user_id = l.user_id and p.active)`)
    await setTotals(run.id)
    await db
      .update(payrollRuns)
      .set({ status: "prepared", preparedAt: new Date() })
      .where(eq(payrollRuns.id, run.id))
  }
  return {
    seen: rows.length,
    total: count?.n ?? 0,
    next: rows.at(-1)?.pay.userId ?? after,
    done,
  }
}

async function setTotals(runId: string) {
  const [t] = await getDb().execute<Record<string, number>>(raw`
    select count(*)::int as staff, coalesce(sum(gross), 0)::int as gross,
      coalesce(sum(deductions), 0)::int as deductions, coalesce(sum(net), 0)::int as net,
      coalesce(sum(tds), 0)::int as tds,
      coalesce(sum((detail->>'pfEmployee')::int), 0)::int as "pfEmployee",
      coalesce(sum((detail->'employer'->>'pf')::int), 0)::int as "pfEmployer",
      coalesce(sum((detail->>'esiEmployee')::int), 0)::int as "esiEmployee",
      coalesce(sum((detail->'employer'->>'esi')::int), 0)::int as "esiEmployer",
      coalesce(sum((detail->>'pt')::int), 0)::int as pt
    from payroll_lines where run_id = ${runId}`)
  await getDb()
    .update(payrollRuns)
    .set({
      totals: Object.fromEntries(
        Object.entries(t ?? {}).map(([k, v]) => [k, Number(v)])
      ),
    })
    .where(eq(payrollRuns.id, runId))
}

/** A month's lines, 50 a page (searched by name), with the run. */
export async function getRun(
  slug: string,
  user: User,
  id: string,
  query: PageQuery
) {
  const { ctx, can } = await payrollDesk(slug, user, false)
  const run = await runIn(ctx, id)
  const db = getDb()
  const where = and(
    eq(payrollLines.runId, run.id),
    query.q
      ? raw`(${users.name} ilike ${likeTerm(query.q)} or ${users.email} ilike ${likeTerm(query.q)})`
      : undefined
  )
  const page = await paged({
    page: query.page ?? 1,
    perPage: 50,
    count: async () =>
      (
        await db
          .select({ n: raw<number>`count(*)::int` })
          .from(payrollLines)
          .innerJoin(users, eq(users.id, payrollLines.userId))
          .where(where)
      )[0]!.n,
    rows: (limit, offset) =>
      db
        .select({ line: payrollLines, name: users.name, email: users.email })
        .from(payrollLines)
        .innerJoin(users, eq(users.id, payrollLines.userId))
        .where(where)
        .orderBy(asc(users.name), asc(users.email))
        .limit(limit)
        .offset(offset),
  })
  const names = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(
      sql.inArray(
        users.id,
        [run.preparedBy, run.approvedBy].filter((x): x is string => Boolean(x))
      )
    )
  const nameOf = (u: string | null) => {
    const n = names.find((x) => x.id === u)
    return n ? (n.name ?? n.email) : null
  }
  return {
    ...page,
    can: {
      ...can,
      approveThis:
        can.approve && run.status === "prepared" && run.preparedBy !== user.id,
    },
    run: {
      ...run,
      preparedByName: nameOf(run.preparedBy),
      approvedByName: nameOf(run.approvedBy),
    },
    items: page.items.map((r) => ({
      ...r.line,
      name: r.name ?? r.email,
      adjustments: r.line.adjustments as unknown as Adjustment[],
    })),
  }
}

/** Replaces a line's adjustments and works it out again; the month is then prepared by this person. */
export async function adjustLine(
  slug: string,
  user: User,
  runId: string,
  staffId: string,
  adjustments: Adjustment[]
) {
  const { ctx } = await payrollDesk(slug, user, true)
  const run = await runIn(ctx, runId)
  if (run.status !== "prepared")
    throw new ApiError(
      409,
      run.status === "approved" ? "approved" : "preparing",
      "Only a prepared month that isn't approved can be adjusted."
    )
  if (!z.uuid().safeParse(staffId).success) throw notFound("Not found")
  const [row] = await paidStaff(ctx.org.id, null, 1, staffId)
  if (!row) throw notFound("Not paid this month.")
  await computeLines(
    { orgId: ctx.org.id, moduleSettings: ctx.org.moduleSettings },
    run,
    [
      {
        userId: staffId,
        pay: row.pay,
        components: row.components as unknown as SalaryComponent[],
      },
    ],
    new Map([[staffId, adjustments]])
  )
  await setTotals(run.id)
  await getDb()
    .update(payrollRuns)
    .set({ preparedBy: user.id })
    .where(eq(payrollRuns.id, run.id))
  await writeAudit(
    ctx,
    "payroll.run",
    `Adjusted a line of payroll for ${run.month} (${adjustments.length} adjustments)`
  )
  return { ok: true }
}

/**
 * Puts one one-off on many people's lines in a prepared month (a statutory bonus), replacing any
 * earlier one of the same name, in batches; the totals once, one log entry.
 */
export async function addOneOffs(
  slug: string,
  user: User,
  runId: string,
  items: { staffId: string; adjustment: Adjustment }[],
  summary: string
) {
  const { ctx } = await payrollDesk(slug, user, true)
  const run = await runIn(ctx, runId)
  if (run.status !== "prepared")
    throw new ApiError(
      409,
      run.status === "approved" ? "approved" : "preparing",
      "Only a prepared month that isn't approved can be adjusted."
    )
  const db = getDb()
  let added = 0
  for (let i = 0; i < items.length; i += PREPARE_STEP) {
    const part = items.slice(i, i + PREPARE_STEP)
    const ids = part.map((p) => p.staffId)
    const [rows, existing] = await Promise.all([
      db
        .select({ pay: staffPay, components: salaryStructures.components })
        .from(staffPay)
        .innerJoin(
          salaryStructures,
          eq(salaryStructures.id, staffPay.structureId)
        )
        .where(
          and(
            eq(staffPay.orgId, ctx.org.id),
            eq(staffPay.active, true),
            sql.inArray(staffPay.userId, ids)
          )
        ),
      db
        .select({
          userId: payrollLines.userId,
          adjustments: payrollLines.adjustments,
        })
        .from(payrollLines)
        .where(
          and(
            eq(payrollLines.runId, run.id),
            sql.inArray(payrollLines.userId, ids)
          )
        ),
    ])
    const inRun = new Map(
      existing.map((e) => [e.userId, e.adjustments as unknown as Adjustment[]])
    )
    const people = rows.filter((r) => inRun.has(r.pay.userId))
    const adjustments = new Map(
      people.map((r) => {
        const item = part.find((p) => p.staffId === r.pay.userId)!
        return [
          r.pay.userId,
          [
            ...inRun
              .get(r.pay.userId)!
              .filter((a) => a.name !== item.adjustment.name),
            item.adjustment,
          ],
        ]
      })
    )
    await computeLines(
      { orgId: ctx.org.id, moduleSettings: ctx.org.moduleSettings },
      run,
      people.map((r) => ({
        userId: r.pay.userId,
        pay: r.pay,
        components: r.components as unknown as SalaryComponent[],
      })),
      adjustments
    )
    added += people.length
  }
  await setTotals(run.id)
  await db
    .update(payrollRuns)
    .set({ preparedBy: user.id })
    .where(eq(payrollRuns.id, run.id))
  await writeAudit(
    ctx,
    "payroll.run",
    `${summary} (${added} people, ${run.month})`
  )
  return { added }
}

/** Approves a prepared month (someone other than whoever prepared or last adjusted it); locks it. */
export async function approveMonth(slug: string, user: User, runId: string) {
  const { ctx, can } = await payrollContext(slug, user)
  if (!can.approve)
    throw new ApiError(
      403,
      "forbidden",
      "Approving payroll isn't part of your role."
    )
  const run = await runIn(ctx, runId)
  if (run.status !== "prepared")
    throw new ApiError(
      409,
      run.status,
      "Only a prepared month can be approved."
    )
  if (run.preparedBy === user.id)
    throw new ApiError(
      409,
      "own_run",
      "Someone else must approve the month you prepared."
    )
  const [done] = await getDb()
    .update(payrollRuns)
    .set({ status: "approved", approvedBy: user.id, approvedAt: new Date() })
    .where(and(eq(payrollRuns.id, run.id), eq(payrollRuns.status, "prepared")))
    .returning()
  if (!done)
    throw new ApiError(409, "changed", "The month changed; open it again.")
  await writeAudit(ctx, "payroll.approve", `Approved payroll for ${run.month}`)
  // Everyone in the month is told their payslip is ready.
  await tellPayslips(ctx, run.id, run.month)
  return done
}
