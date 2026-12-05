import {
  getDb,
  orgMembers,
  payrollLines,
  salaryStructures,
  sql,
  staffPay,
  users,
  type User,
} from "@workspace/db"
import {
  componentAmounts,
  gratuityFor,
  payrollYear,
  type Adjustment,
  type SalaryComponent,
} from "@workspace/judge"
import { z } from "zod"

import { writeAudit } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"

import { rulesForYear } from "./rules"
import { adjustLine } from "./runs"
import { payrollDesk } from "./setup"

/*
 * Gratuity (the owner's decisions, 5 December 2026: on leaving, plus the liability): worked out
 * from a person's joining date (their staff details' start date, else when their pay here began)
 * and their monthly basic and DA (the components that count for PF), by the year's rules
 * (`gratuityFor`). On leaving, the office adds it to a prepared month as a one-off: tax-free up
 * to the limit, the rest taxable.
 */

const { and, eq } = sql

export const GRATUITY_REASONS = [
  "leaving",
  "retirement",
  "death",
  "disablement",
] as const

export const gratuitySchema = z.object({
  leftOn: z.iso.date(),
  reason: z.enum(GRATUITY_REASONS),
  /** A prepared month to add it to; without one, it's only worked out. */
  runId: z.uuid().optional(),
})

/**
 * Monthly basic and DA (the PF components, at full pay) and joining date: one person's, or every
 * active paid person's, in one query.
 */
async function basesOf(orgId: string, only?: string) {
  const rows = await getDb()
    .select({
      userId: staffPay.userId,
      pay: staffPay,
      components: salaryStructures.components,
      profile: orgMembers.profile,
      name: users.name,
      email: users.email,
    })
    .from(staffPay)
    .innerJoin(salaryStructures, eq(salaryStructures.id, staffPay.structureId))
    .innerJoin(users, eq(users.id, staffPay.userId))
    .leftJoin(
      orgMembers,
      and(
        eq(orgMembers.orgId, staffPay.orgId),
        eq(orgMembers.userId, staffPay.userId)
      )
    )
    .where(
      and(
        eq(staffPay.orgId, orgId),
        only ? eq(staffPay.userId, only) : eq(staffPay.active, true)
      )
    )
  return rows.map((row) => {
    const structure = row.components as unknown as SalaryComponent[]
    const parts = componentAmounts(structure, row.pay.amounts)
    const wage = structure
      .filter((c) => c.type === "earning" && c.pf)
      .reduce((s, c) => s + (parts[c.key] ?? 0), 0)
    const joinedOn = (row.profile as { joinedOn?: string } | null)?.joinedOn
    const known = Boolean(joinedOn && /^\d{4}-\d{2}-\d{2}$/.test(joinedOn))
    return {
      userId: row.userId,
      name: row.name ?? row.email,
      wage,
      joined: known ? joinedOn! : row.pay.fromDate,
      joinedFrom: known ? ("staff details" as const) : ("pay start" as const),
    }
  })
}

/** Works out someone's gratuity on leaving, and adds it to a prepared month when one is given. */
export async function staffGratuity(
  slug: string,
  user: User,
  staffId: string,
  input: z.infer<typeof gratuitySchema>
) {
  const { ctx } = await payrollDesk(slug, user, Boolean(input.runId))
  if (!z.uuid().safeParse(staffId).success) throw notFound("Not found")
  const [b] = await basesOf(ctx.org.id, staffId)
  if (!b) throw notFound("No pay set for this person.")
  if (input.leftOn < b.joined)
    throw new ApiError(400, "bad_date", "They can't leave before they joined.")
  const rules = await rulesForYear(payrollYear(input.leftOn.slice(0, 7)))
  const g = gratuityFor({
    wage: b.wage,
    joined: b.joined,
    left: input.leftOn,
    reason: input.reason,
    rules: rules.gratuity,
  })
  const result = { ...b, ...g, leftOn: input.leftOn, reason: input.reason }
  if (!input.runId) return { ...result, added: false }
  if (!g.eligible || g.amount === 0)
    throw new ApiError(409, "not_due", "No gratuity is due.")
  const [line] = await getDb()
    .select({ adjustments: payrollLines.adjustments })
    .from(payrollLines)
    .where(
      and(eq(payrollLines.runId, input.runId), eq(payrollLines.userId, staffId))
    )
  if (!line) throw notFound("They aren't in that month.")
  const kept = (line.adjustments as unknown as Adjustment[]).filter(
    (a) => !a.name.startsWith("Gratuity")
  )
  const why = `${g.years} years to ${input.leftOn} (${input.reason})`
  await adjustLine(slug, user, input.runId, staffId, [
    ...kept,
    {
      name: "Gratuity",
      type: "earning",
      amount: g.taxFree,
      reason: why,
      taxable: false,
    },
    ...(g.amount > g.taxFree
      ? [
          {
            name: "Gratuity (taxable part)",
            type: "earning" as const,
            amount: g.amount - g.taxFree,
            reason: why,
          },
        ]
      : []),
  ])
  await writeAudit(
    ctx,
    "payroll.gratuity",
    `Added gratuity for ${b.name} (${g.years} years, ${input.reason})`
  )
  return { ...result, added: true }
}

/**
 * The gratuity liability: what everyone paid here has earned so far, as if they left today,
 * whether or not five years are up (for the accounts). Staff are a few thousand at most, so it's
 * worked out in one pass.
 */
export async function gratuityLiability(
  slug: string,
  user: User,
  today: string
) {
  const { ctx } = await payrollDesk(slug, user, false)
  const rules = await rulesForYear(payrollYear(today.slice(0, 7))).catch(
    () => null
  )
  if (!rules) return { rules: false as const, total: 0, vested: 0, people: [] }
  const people = (await basesOf(ctx.org.id))
    .filter((b) => b.joined <= today)
    .map((b) => {
      const g = gratuityFor({
        wage: b.wage,
        joined: b.joined,
        left: today,
        reason: "liability",
        rules: rules.gratuity,
      })
      return {
        userId: b.userId,
        name: b.name,
        joined: b.joined,
        joinedFrom: b.joinedFrom,
        wage: b.wage,
        years: g.years,
        completed: g.completed,
        vested: g.completed >= rules.gratuity.minYears,
        amount: g.amount,
      }
    })
  people.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
  return {
    rules: true as const,
    asOf: today,
    total: people.reduce((s, p) => s + p.amount, 0),
    vested: people.filter((p) => p.vested).reduce((s, p) => s + p.amount, 0),
    people,
  }
}
