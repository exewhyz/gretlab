import { getDb, sql, type User } from "@workspace/db"
import { bonusFor, type SalaryComponent } from "@workspace/judge"
import { z } from "zod"

import { ApiError } from "@/lib/api/route"

import { rulesForYear } from "./rules"
import { addOneOffs } from "./runs"
import { payrollDesk, readPayrollSettings } from "./setup"
import { fyMonths } from "./year-end"

/*
 * Statutory bonus (the owner's decision, 5 December 2026: a switch per organization, off by
 * default, since the Payment of Bonus Act leaves out not-for-profit educational institutions):
 * each person's bonus for a financial year from its approved months (`bonusFor`: basic and DA,
 * the components that count for PF, capped; months within the eligibility limit; enough days
 * worked), at the organization's percent; added to a prepared month as a taxable one-off.
 */

const { sql: raw } = { sql: sql.sql }

export const bonusSchema = z.object({
  fy: z.string().regex(/^\d{4}-\d{2}$/),
  /** A prepared month to add it to; without one, it's only worked out. */
  runId: z.uuid().optional(),
})

/** Everyone's statutory bonus for a financial year; with a prepared month, added there. */
export async function statutoryBonus(
  slug: string,
  user: User,
  input: z.infer<typeof bonusSchema>
) {
  const { ctx } = await payrollDesk(slug, user, Boolean(input.runId))
  const settings = readPayrollSettings(ctx.org.moduleSettings)
  if (!settings.bonusEnabled)
    throw new ApiError(
      409,
      "bonus_off",
      "Statutory bonus is off; switch it on in the payroll settings if the Act covers you."
    )
  const rules = (await rulesForYear(input.fy)).bonus
  if (
    settings.bonusPercent < rules.minPercent ||
    settings.bonusPercent > rules.maxPercent
  )
    throw new ApiError(
      400,
      "bad_percent",
      `The bonus is between ${rules.minPercent}% and ${rules.maxPercent}%.`
    )
  const { from, to } = fyMonths(input.fy)
  // Each approved month's earnings and days paid, with the person's structure (for which
  // components are basic and DA).
  const lines = await getDb().execute<{
    user_id: string
    name: string
    earnings: { key: string; amount: number }[]
    days: number
    components: SalaryComponent[]
  }>(raw`
    select l.user_id::text, coalesce(u.name, u.email) as name, l.detail->'earnings' as earnings,
      l.payable_days::float8 as days, s.components
    from payroll_lines l join payroll_runs r on r.id = l.run_id
    join users u on u.id = l.user_id
    join staff_pay p on p.org_id = r.org_id and p.user_id = l.user_id
    join salary_structures s on s.id = p.structure_id
    where r.org_id = ${ctx.org.id} and r.status = 'approved'
      and r.month >= ${from} and r.month <= ${to}
    order by 2`)
  const people = new Map<
    string,
    { name: string; months: { wage: number }[]; days: number }
  >()
  for (const l of lines) {
    const pf = new Set(
      l.components.filter((c) => c.type === "earning" && c.pf).map((c) => c.key)
    )
    const wage = (l.earnings ?? [])
      .filter((e) => pf.has(e.key))
      .reduce((s, e) => s + e.amount, 0)
    const p = people.get(l.user_id) ?? { name: l.name, months: [], days: 0 }
    p.months.push({ wage })
    p.days += l.days
    people.set(l.user_id, p)
  }
  const list = [...people].map(([userId, p]) => ({
    userId,
    name: p.name,
    ...bonusFor({
      months: p.months,
      percent: settings.bonusPercent,
      daysWorked: p.days,
      rules,
    }),
  }))
  const due = list.filter((p) => p.amount > 0)
  const result = {
    fy: input.fy,
    percent: settings.bonusPercent,
    total: due.reduce((s, p) => s + p.amount, 0),
    people: list,
  }
  if (!input.runId) return { ...result, added: 0 }
  if (due.length === 0)
    throw new ApiError(409, "not_due", "Nobody is due a bonus for that year.")
  const { added } = await addOneOffs(
    slug,
    user,
    input.runId,
    due.map((p) => ({
      staffId: p.userId,
      adjustment: {
        name: `Statutory bonus ${input.fy}`,
        type: "earning" as const,
        amount: p.amount,
        reason: `${settings.bonusPercent}% of ${p.bonusWages} bonus wages`,
      },
    })),
    `Added the statutory bonus for ${input.fy} at ${settings.bonusPercent}%`
  )
  return { ...result, added }
}
