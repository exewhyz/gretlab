import { getDb, sql, staffPay, users, type User } from "@workspace/db"
import { form16PartB } from "@workspace/judge"
import { z } from "zod"

import { pdfBrand } from "@/features/orgs/pdf-brand"
import { writeAudit } from "@/features/orgs/server"
import { notFound } from "@/lib/api/route"
import { likeTerm, pageOf } from "@/lib/api/paging"
import {
  COLORS,
  embedBrand,
  footers,
  letterhead,
  mm,
  newDocument,
  Writer,
} from "@/lib/pdf/document"
import { unseal } from "@/lib/sealed"

import { rulesForYear } from "./rules"
import { payrollContext, payrollDesk, readPayrollSettings, SEAL } from "./setup"

/*
 * Year-end payroll (the owner's decisions, 5 December 2026): Form 16 Part B for each person and
 * financial year (packages/judge's form16PartB, the same tax rules the months used), and each
 * quarter's 24Q data (./tds-return.ts). GretLab files nothing: Part A comes from TRACES, and the
 * return is made in NSDL's own software from the data.
 */

const { and, eq, sql: raw } = { ...sql, sql: sql.sql }

const fySchema = z.string().regex(/^\d{4}-\d{2}$/)
/** "2026-27" → its months, "2026-04" to "2027-03". */
export const fyMonths = (fy: string) => {
  const start = Number(fy.slice(0, 4))
  return { from: `${start}-04`, to: `${start + 1}-03` }
}

/** Financial years with approved months here, newest first. */
async function yearsHere(orgId: string) {
  const rows = await getDb().execute<{ fy: string }>(raw`
    select distinct case when substr(month, 6, 2)::int >= 4
      then substr(month, 1, 4) || '-' || lpad(((substr(month, 1, 4)::int + 1) % 100)::text, 2, '0')
      else (substr(month, 1, 4)::int - 1)::text || '-' || substr(month, 3, 2) end as fy
    from payroll_runs where org_id = ${orgId} and status = 'approved'
    order by 1 desc`)
  return rows.map((r) => r.fy)
}

/** Year end for the office: each person paid in a financial year, with the year's pay and TDS. */
export async function yearEnd(
  slug: string,
  user: User,
  f: { fy?: string; page: number; q?: string }
) {
  const { ctx } = await payrollDesk(slug, user, false)
  const years = await yearsHere(ctx.org.id)
  const fy = f.fy && fySchema.safeParse(f.fy).success ? f.fy : years[0]
  if (!fy)
    return {
      years,
      fy: null,
      items: [],
      total: 0,
      page: 1,
      pages: 1,
      perPage: 50,
    }
  const { from, to } = fyMonths(fy)
  const search = f.q
    ? raw`and (u.name ilike ${likeTerm(f.q)} or u.email ilike ${likeTerm(f.q)})`
    : raw``
  const people = raw`
    select l.user_id, coalesce(u.name, u.email) as name, count(*)::int as months,
      sum(l.gross)::float8 as gross, sum(l.tds)::float8 as tds
    from payroll_lines l join payroll_runs r on r.id = l.run_id
    join users u on u.id = l.user_id
    where r.org_id = ${ctx.org.id} and r.status = 'approved'
      and r.month >= ${from} and r.month <= ${to} ${search}
    group by l.user_id, u.name, u.email`
  const [count] = await getDb().execute<{ n: number }>(
    raw`select count(*)::int as n from (${people}) p`
  )
  const at = pageOf(count?.n ?? 0, f.page, 50)
  const rows = await getDb().execute<{
    user_id: string
    name: string
    months: number
    gross: number
    tds: number
  }>(
    raw`select * from (${people}) p order by p.name limit 50 offset ${at.offset}`
  )
  return {
    years,
    fy,
    total: count?.n ?? 0,
    page: at.page,
    pages: at.pages,
    perPage: 50,
    items: [...rows].map((r) => ({
      userId: r.user_id,
      name: r.name,
      months: r.months,
      gross: r.gross,
      tds: r.tds,
    })),
  }
}

/** The years a person has approved pay in here, for My payslips. */
export async function myYears(orgId: string, userId: string) {
  const rows = await getDb().execute<{ fy: string }>(raw`
    select distinct case when substr(r.month, 6, 2)::int >= 4
      then substr(r.month, 1, 4) || '-' || lpad(((substr(r.month, 1, 4)::int + 1) % 100)::text, 2, '0')
      else (substr(r.month, 1, 4)::int - 1)::text || '-' || substr(r.month, 3, 2) end as fy
    from payroll_lines l join payroll_runs r on r.id = l.run_id
    where r.org_id = ${orgId} and r.status = 'approved' and l.user_id = ${userId}
    order by 1 desc`)
  return rows.map((r) => r.fy)
}

/**
 * Form 16 Part B as a PDF: a person's own (an active member), or anyone's for whoever may see
 * payroll ("me" is your own). From the year's approved months here and what's declared from
 * earlier in it; the tax by that year's rules.
 */
export async function form16Pdf(
  slug: string,
  user: User,
  fy: string,
  staffId: string
) {
  const { ctx, can } = await payrollContext(slug, user)
  const id = staffId === "me" ? user.id : staffId
  if (!fySchema.safeParse(fy).success || !z.uuid().safeParse(id).success)
    throw notFound("Form 16 not found")
  const own = id === user.id
  if (own ? ctx.membership?.status !== "active" : !can.view)
    throw notFound("Form 16 not found")
  const { from, to } = fyMonths(fy)
  const db = getDb()
  const [months, [person], [pay]] = await Promise.all([
    db.execute<{ gross: number; taxable: number; tds: number }>(raw`
      select l.gross::float8 as gross, coalesce((l.detail->>'taxable')::float8, 0) as taxable,
        l.tds::float8 as tds
      from payroll_lines l join payroll_runs r on r.id = l.run_id
      where r.org_id = ${ctx.org.id} and r.status = 'approved' and l.user_id = ${id}
        and r.month >= ${from} and r.month <= ${to}`),
    db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, id)),
    db
      .select()
      .from(staffPay)
      .where(and(eq(staffPay.orgId, ctx.org.id), eq(staffPay.userId, id))),
  ])
  if (months.length === 0 || !person)
    throw notFound("No approved pay in that financial year.")
  const rules = await rulesForYear(fy)
  const prior =
    pay?.priorFy === fy
      ? { taxable: pay.priorTaxable, tds: pay.priorTds }
      : { taxable: 0, tds: 0 }
  const regime = pay?.regime ?? "new"
  const b = form16PartB({
    months: [...months],
    prior,
    regime,
    declared: pay?.declared ?? 0,
    tax: rules.tax,
  })
  const settings = readPayrollSettings(ctx.org.moduleSettings)
  const assessment = `${Number(fy.slice(0, 4)) + 1}-${String((Number(fy.slice(0, 4)) + 2) % 100).padStart(2, "0")}`
  const title = `Form 16 Part B, ${fy}`
  const { doc, fonts } = await newDocument({
    title: `${title}: ${person.name ?? person.email}`,
    author: ctx.org.name,
  })
  const w = new Writer(doc, fonts, { margin: mm(18) })
  letterhead(
    w,
    ctx.org.name,
    title,
    undefined,
    await embedBrand(doc, await pdfBrand(slug))
  )
  w.facts([
    ["Employee", person.name ?? person.email],
    ["Employee's PAN", unseal(SEAL, pay?.pan) ?? "Not given"],
    ["Employer's TAN", settings.tan || "Not set"],
    ["Employer's PAN", settings.employerPan || "Not set"],
    ["Financial year", fy],
    ["Assessment year", assessment],
    ["Tax regime", regime === "new" ? "New (section 115BAC)" : "Old"],
    ["Months paid here", String(months.length)],
  ])
  w.gap(10)
  const money = (n: number) => Math.round(n).toLocaleString("en-IN")
  w.table(
    [
      { label: "Details of salary paid and tax deducted", width: 5 },
      { label: "₹", width: 1.6, align: "right" },
    ],
    [
      { cells: ["1. Gross salary paid here", money(b.gross)] },
      { cells: ["   Less: allowances that aren't taxable", money(b.exempt)] },
      { cells: ["2. Salary from this employer", money(b.salaryHere)] },
      {
        cells: [
          "3. Salary earlier in the year (declared: before payroll here, or another employer)",
          money(b.salaryEarlier),
        ],
      },
      { bold: true, cells: ["4. Total salary (2 + 3)", money(b.totalSalary)] },
      {
        cells: [
          "5. Standard deduction, section 16(ia)",
          money(b.standardDeduction),
        ],
      },
      {
        cells: [
          "6. Deductions under Chapter VI-A (declared)",
          money(b.chapterVIA),
        ],
      },
      { bold: true, cells: ["7. Total taxable income", money(b.taxable)] },
      { cells: ["8. Tax on total income", money(b.slabTax)] },
      { cells: ["9. Rebate under section 87A", money(b.rebate)] },
      { cells: ["10. Surcharge", money(b.surcharge)] },
      { cells: ["11. Health and education cess", money(b.cess)] },
      { bold: true, shade: true, cells: ["12. Tax payable", money(b.tax)] },
      { cells: ["13. Tax deducted here (TDS)", money(b.tdsHere)] },
      {
        cells: [
          "14. Tax deducted earlier in the year (declared)",
          money(b.tdsEarlier),
        ],
      },
      {
        bold: true,
        shade: true,
        cells: [
          b.balance >= 0
            ? "15. Tax still payable"
            : "15. Deducted beyond the tax",
          money(Math.abs(b.balance)),
        ],
      },
    ],
    { size: 9 }
  )
  w.gap(10)
  w.text(
    `Prepared from the payroll in GretLab by the rules set for ${fy}. Part A (the TDS certificate) is downloaded by the employer from TRACES; this Part B goes with it. Check it before signing and issuing.`,
    { size: 8, color: COLORS.body }
  )
  w.gap(24)
  w.text("Signature of the person responsible for deduction of tax", {
    size: 9,
  })
  footers(doc, fonts, `${ctx.org.name} · ${title} · made by GretLab`)
  if (!own)
    await writeAudit(
      ctx,
      "payroll.download",
      `Downloaded Form 16 Part B for ${person.name ?? person.email}, ${fy}`
    )
  return {
    filename: `Form16-PartB-${fy}.pdf`,
    bytes: await doc.save(),
  }
}
