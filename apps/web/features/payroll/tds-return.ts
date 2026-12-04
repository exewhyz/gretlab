import { getDb, sql, type User } from "@workspace/db"
import { form16PartB, paymentDate, quarterMonths } from "@workspace/judge"
import { z } from "zod"

import { writeAudit } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { unseal } from "@/lib/sealed"

import { rulesForYear } from "./rules"
import { payrollDesk, readPayrollSettings, SEAL } from "./setup"
import { fyMonths } from "./year-end"

/*
 * A quarter's 24Q data (the owner's decision, 5 December 2026): Annexure I, one row per salary
 * payment (section 192), every quarter; Annexure II, each person's year (the Form 16 Part B
 * figures), with the fourth quarter. Laid out as the return asks, for the accountant to load into
 * NSDL's return software with the challans they deposited. GretLab files nothing.
 */

const { sql: raw } = { sql: sql.sql }

const cell = (v: unknown) => {
  let text = v === null || v === undefined ? "" : String(v)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}
const csv = (rows: unknown[][]) =>
  rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"

export const tdsReturnSchema = z.object({
  fy: z.string().regex(/^\d{4}-\d{2}$/),
  quarter: z.coerce.number().int().min(1).max(4),
  part: z.enum(["deductees", "salary"]),
})

/** A quarter's Annexure I (deductees) or, for the fourth quarter, Annexure II (salary), as CSV. */
export async function tdsReturnCsv(
  slug: string,
  user: User,
  input: z.infer<typeof tdsReturnSchema>
) {
  const { ctx } = await payrollDesk(slug, user, false)
  if (input.part === "salary" && input.quarter !== 4)
    throw new ApiError(
      400,
      "fourth_quarter",
      "Salary details (Annexure II) go with the fourth quarter."
    )
  const settings = readPayrollSettings(ctx.org.moduleSettings)
  const open = (v: string | null) => unseal(SEAL, v) ?? ""
  const db = getDb()
  const tag = `24Q ${input.fy} Q${input.quarter}`
  let rows: unknown[][]
  if (input.part === "deductees") {
    const months = quarterMonths(input.fy, input.quarter as 1 | 2 | 3 | 4)
    const lines = await db.execute<{
      month: string
      name: string
      pan: string | null
      staff_no: string | null
      gross: number
      tds: number
    }>(raw`
      select r.month, coalesce(u.name, u.email) as name, p.pan,
        m.profile->>'employeeId' as staff_no, l.gross::float8 as gross, l.tds::float8 as tds
      from payroll_lines l join payroll_runs r on r.id = l.run_id
      join users u on u.id = l.user_id
      left join staff_pay p on p.org_id = r.org_id and p.user_id = l.user_id
      left join org_members m on m.org_id = r.org_id and m.user_id = l.user_id
      where r.org_id = ${ctx.org.id} and r.status = 'approved'
        and r.month = any(${raw.param(months)}::text[])
      order by r.month, u.name, u.email`)
    if (lines.length === 0)
      throw notFound("No approved months in that quarter.")
    rows = [
      [
        "Employee reference",
        "PAN",
        "Name",
        "Section",
        "Date of payment or credit",
        "Amount paid or credited",
        "TDS",
        "Date of deduction",
        "Tax deposited",
        "BSR code",
        "Date of deposit",
        "Challan serial number",
        "Month",
      ],
      ...[...lines].map((l) => {
        const date = paymentDate(l.month, settings.payDay)
        return [
          l.staff_no ?? "",
          open(l.pan) || "PANNOTAVBL",
          l.name,
          "192",
          date,
          Math.round(l.gross),
          Math.round(l.tds),
          date,
          Math.round(l.tds),
          "",
          "",
          "",
          l.month,
        ]
      }),
    ]
  } else {
    const { from, to } = fyMonths(input.fy)
    const people = await db.execute<{
      user_id: string
      name: string
      first: string
      last: string
    }>(raw`
      select l.user_id::text, min(coalesce(u.name, u.email)) as name, min(r.month) as first, max(r.month) as last
      from payroll_lines l join payroll_runs r on r.id = l.run_id
      join users u on u.id = l.user_id
      where r.org_id = ${ctx.org.id} and r.status = 'approved' and r.month >= ${from} and r.month <= ${to}
      group by l.user_id order by 2`)
    if (people.length === 0) throw notFound("No approved months in that year.")
    const ids = people.map((p) => p.user_id)
    const [months, pays, rules] = await Promise.all([
      db.execute<{
        user_id: string
        gross: number
        taxable: number
        tds: number
      }>(raw`
        select l.user_id::text, l.gross::float8 as gross,
          coalesce((l.detail->>'taxable')::float8, 0) as taxable, l.tds::float8 as tds
        from payroll_lines l join payroll_runs r on r.id = l.run_id
        where r.org_id = ${ctx.org.id} and r.status = 'approved' and r.month >= ${from} and r.month <= ${to}
          and l.user_id = any(${raw.param(ids)}::uuid[])`),
      db.execute<{
        user_id: string
        pan: string | null
        regime: "new" | "old"
        declared: number
        prior_fy: string
        prior_taxable: number
        prior_tds: number
      }>(raw`
        select user_id::text, pan, regime, declared, prior_fy, prior_taxable, prior_tds
        from staff_pay where org_id = ${ctx.org.id} and user_id = any(${raw.param(ids)}::uuid[])`),
      rulesForYear(input.fy),
    ])
    const payOf = new Map(pays.map((p) => [p.user_id, p]))
    const monthsOf = new Map<
      string,
      { gross: number; taxable: number; tds: number }[]
    >()
    for (const m of months)
      monthsOf.set(m.user_id, [...(monthsOf.get(m.user_id) ?? []), m])
    const day = (month: string, last: boolean) => {
      const [y, mm] = month.split("-").map(Number)
      const d = last ? new Date(Date.UTC(y!, mm!, 0)).getUTCDate() : 1
      return `${String(d).padStart(2, "0")}/${String(mm).padStart(2, "0")}/${y}`
    }
    rows = [
      [
        "PAN",
        "Name",
        "Employed from",
        "Employed to",
        "Tax regime",
        "Gross salary",
        "Allowances not taxable",
        "Salary from this employer",
        "Salary from earlier in the year (declared)",
        "Standard deduction",
        "Chapter VI-A deductions",
        "Total taxable income",
        "Tax on total income",
        "Rebate (87A)",
        "Surcharge",
        "Cess",
        "Tax payable",
        "TDS by this employer",
        "TDS earlier in the year",
        "Tax still payable (negative: deducted beyond)",
      ],
      ...[...people].map((p) => {
        const pay = payOf.get(p.user_id)
        const prior =
          pay?.prior_fy === input.fy
            ? { taxable: pay.prior_taxable, tds: pay.prior_tds }
            : { taxable: 0, tds: 0 }
        const regime = pay?.regime ?? "new"
        const b = form16PartB({
          months: monthsOf.get(p.user_id) ?? [],
          prior,
          regime,
          declared: pay?.declared ?? 0,
          tax: rules.tax,
        })
        return [
          open(pay?.pan ?? null) || "PANNOTAVBL",
          p.name,
          day(p.first, false),
          day(p.last, true),
          regime === "new" ? "New (115BAC)" : "Old",
          Math.round(b.gross),
          Math.round(b.exempt),
          Math.round(b.salaryHere),
          Math.round(b.salaryEarlier),
          Math.round(b.standardDeduction),
          Math.round(b.chapterVIA),
          Math.round(b.taxable),
          Math.round(b.slabTax),
          Math.round(b.rebate),
          Math.round(b.surcharge),
          Math.round(b.cess),
          Math.round(b.tax),
          Math.round(b.tdsHere),
          Math.round(b.tdsEarlier),
          Math.round(b.balance),
        ]
      }),
    ]
  }
  await writeAudit(
    ctx,
    "payroll.download",
    `Downloaded the ${tag} ${input.part === "deductees" ? "deductee details (Annexure I)" : "salary details (Annexure II)"}`
  )
  return {
    filename: `24Q-${input.fy}-Q${input.quarter}-${input.part === "deductees" ? "annexure-1" : "annexure-2"}.csv`,
    body: csv(rows),
  }
}
