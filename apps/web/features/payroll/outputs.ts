import {
  getDb,
  orgMembers,
  payrollLines,
  payrollRuns,
  sql,
  staffPay,
  users,
  type User,
} from "@workspace/db"
import { ecrLine } from "@workspace/judge"
import { z } from "zod"

import { notify } from "@/features/notifications/server"
import { pdfBrand } from "@/features/orgs/pdf-brand"
import { writeAudit, type OrgContext } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import {
  COLORS,
  embedBrand,
  footers,
  letterhead,
  mm,
  newDocument,
  Writer,
} from "@/lib/pdf/document"
import { orgPages } from "@/lib/paths"
import { unseal } from "@/lib/sealed"

import { payrollContext, payrollDesk, readPayrollSettings, SEAL } from "./setup"
import { myYears } from "./year-end"

/*
 * What an approved month gives: payslips (each staff member's own under My payslips, any of them
 * for the payroll office), the bank transfer file, the salary register, and the PF, ESI,
 * professional tax and TDS summaries the office files from. Files with full PAN or account
 * numbers are for the payroll office only, every download is logged, and cells are never read
 * by a spreadsheet as formulas.
 */

const { and, asc, desc, eq } = sql

type Line = typeof payrollLines.$inferSelect
type Detail = {
  days: number
  earnings: { key: string; name: string; amount: number }[]
  deductions: { key: string; name: string; amount: number }[]
  employer: { pf: number; eps: number; epf: number; esi: number }
  pfWage: number
  /** The wage the pension share is worked on (capped at its own ceiling). */
  epsWage?: number
  pfEmployee: number
  esiCovered: boolean
  esiEmployee: number
  pt: number
  taxable: number
}

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`
export const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
const cell = (v: unknown) => {
  let text = v === null || v === undefined ? "" : String(v)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}
const csv = (rows: unknown[][]) =>
  rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"

/** Tells everyone in an approved month that their payslip is ready. */
export async function tellPayslips(
  ctx: OrgContext,
  runId: string,
  month: string
) {
  const ids = (
    await getDb()
      .select({ userId: payrollLines.userId })
      .from(payrollLines)
      .where(eq(payrollLines.runId, runId))
  ).map((r) => r.userId)
  await notify(ids, {
    kind: "payslip",
    orgId: ctx.org.id,
    title: `Your payslip for ${monthName(month)}`,
    body: "Open it under My payslips.",
    href: orgPages(ctx.org.slug).payslips,
  })
}

/* ---------- a staff member's own ---------- */

/** A staff member's payslips: every approved month they were paid in, newest first. */
export async function myPayslips(slug: string, user: User) {
  const { ctx } = await payrollContext(slug, user)
  if (ctx.membership?.status !== "active")
    throw notFound("Payslips are for this organization's staff.")
  const rows = await getDb()
    .select({ run: payrollRuns, line: payrollLines })
    .from(payrollLines)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId))
    .where(
      and(
        eq(payrollRuns.orgId, ctx.org.id),
        eq(payrollRuns.status, "approved"),
        eq(payrollLines.userId, user.id)
      )
    )
    .orderBy(desc(payrollRuns.month))
  return {
    /** Financial years with approved pay here: each has a Form 16 Part B. */
    years: await myYears(ctx.org.id, user.id),
    payslips: rows.map(({ run, line }) => ({
      runId: run.id,
      month: run.month,
      payableDays: line.payableDays,
      unpaidDays: line.unpaidDays,
      gross: line.gross,
      deductions: line.deductions,
      net: line.net,
      detail: line.detail as unknown as Detail,
    })),
  }
}

/**
 * One payslip as a PDF: the staff member's own (approved months), or anyone's for whoever may
 * see payroll. "me" is your own.
 */
export async function payslipPdf(
  slug: string,
  user: User,
  runId: string,
  staffId: string
) {
  const { ctx, can } = await payrollContext(slug, user)
  const id = staffId === "me" ? user.id : staffId
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(runId).success)
    throw notFound("Payslip not found")
  const own = id === user.id
  if (!own && !can.view) throw notFound("Payslip not found")
  const db = getDb()
  const [row] = await db
    .select({
      run: payrollRuns,
      line: payrollLines,
      name: users.name,
      email: users.email,
      profile: orgMembers.profile,
      pay: staffPay,
    })
    .from(payrollLines)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId))
    .innerJoin(users, eq(users.id, payrollLines.userId))
    .leftJoin(
      orgMembers,
      and(
        eq(orgMembers.orgId, ctx.org.id),
        eq(orgMembers.userId, payrollLines.userId)
      )
    )
    .leftJoin(
      staffPay,
      and(
        eq(staffPay.orgId, ctx.org.id),
        eq(staffPay.userId, payrollLines.userId)
      )
    )
    .where(
      and(
        eq(payrollRuns.id, runId),
        eq(payrollRuns.orgId, ctx.org.id),
        eq(payrollLines.userId, id),
        own ? eq(payrollRuns.status, "approved") : undefined
      )
    )
  if (!row) throw notFound("Payslip not found")
  const d = row.line.detail as unknown as Detail
  const last4 = (sealed: string | null | undefined) => {
    const v = unseal(SEAL, sealed)
    return v ? `••••${v.slice(-4)}` : "–"
  }
  const title = `Payslip for ${monthName(row.run.month)}`
  const { doc, fonts } = await newDocument({
    title: `${title}: ${row.name ?? row.email}`,
    author: ctx.org.name,
  })
  const w = new Writer(doc, fonts, { margin: mm(18) })
  letterhead(
    w,
    ctx.org.name,
    title,
    row.run.status === "approved"
      ? undefined
      : "NOT APPROVED: a draft for checking",
    await embedBrand(doc, await pdfBrand(slug))
  )
  const profile = (row.profile ?? {}) as {
    designation?: string
    employeeId?: string
  }
  w.facts([
    ["Name", row.name ?? row.email],
    ["Designation", profile.designation || "–"],
    ["Staff number", profile.employeeId || "–"],
    ["PAN", last4(row.pay?.pan)],
    ["UAN", last4(row.pay?.uan)],
    ["Bank account", last4(row.pay?.account)],
    ["Days in month", String(d.days)],
    [
      "Days paid",
      `${row.line.payableDays}${row.line.unpaidDays ? ` (${row.line.unpaidDays} unpaid)` : ""}`,
    ],
  ])
  w.gap(10)
  const n = Math.max(d.earnings.length, d.deductions.length)
  w.table(
    [
      { label: "Earnings", width: 3 },
      { label: "₹", width: 1.4, align: "right" },
      { label: "Deductions", width: 3 },
      { label: "₹", width: 1.4, align: "right" },
    ],
    [
      ...Array.from({ length: n }, (_, i) => ({
        cells: [
          d.earnings[i]?.name ?? "",
          d.earnings[i]
            ? Math.round(d.earnings[i]!.amount).toLocaleString("en-IN")
            : "",
          d.deductions[i]?.name ?? "",
          d.deductions[i]
            ? Math.round(d.deductions[i]!.amount).toLocaleString("en-IN")
            : "",
        ],
      })),
      {
        bold: true,
        shade: true,
        cells: [
          "Gross",
          row.line.gross.toLocaleString("en-IN"),
          "Total deductions",
          row.line.deductions.toLocaleString("en-IN"),
        ],
      },
    ],
    { size: 9 }
  )
  w.gap(10)
  w.text(`Net pay: ${rupees(row.line.net)}`, { bold: true, size: 13 })
  w.gap(6)
  w.text(
    `Paid by the employer besides: PF ${rupees(d.employer.pf)} (pension ${rupees(d.employer.eps)}, EPF ${rupees(d.employer.epf)})${d.esiCovered ? `, ESI ${rupees(d.employer.esi)}` : ""}.`,
    { size: 8, color: COLORS.body }
  )
  footers(doc, fonts, `${ctx.org.name} · ${title} · made by GretLab`)
  if (!own)
    await writeAudit(
      ctx,
      "payroll.download",
      `Downloaded ${row.name ?? row.email}'s payslip for ${row.run.month}`
    )
  return {
    filename: `payslip-${row.run.month}.pdf`,
    bytes: await doc.save(),
  }
}

/* ---------- the payroll office's files ---------- */

async function approvedRun(slug: string, user: User, runId: string) {
  const { ctx } = await payrollDesk(slug, user, false)
  if (!z.uuid().safeParse(runId).success) throw notFound("Month not found")
  const [run] = await getDb()
    .select()
    .from(payrollRuns)
    .where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, ctx.org.id)))
  if (!run) throw notFound("Month not found")
  if (run.status !== "approved")
    throw new ApiError(
      409,
      "not_approved",
      "These files are made once the month is approved."
    )
  const lines = await getDb()
    .select({
      line: payrollLines,
      name: users.name,
      email: users.email,
      pay: staffPay,
    })
    .from(payrollLines)
    .innerJoin(users, eq(users.id, payrollLines.userId))
    .leftJoin(
      staffPay,
      and(
        eq(staffPay.orgId, ctx.org.id),
        eq(staffPay.userId, payrollLines.userId)
      )
    )
    .where(eq(payrollLines.runId, run.id))
    .orderBy(asc(users.name), asc(users.email))
  return { ctx, run, lines }
}

export const FILES = [
  "bank",
  "register",
  "pf",
  "ecr",
  "esi",
  "pt",
  "tds",
] as const
export type PayrollFile = (typeof FILES)[number]

const FILE_NAME: Record<PayrollFile, string> = {
  bank: "bank transfer file",
  register: "salary register",
  pf: "PF summary",
  ecr: "PF ECR file",
  esi: "ESI summary",
  pt: "professional tax summary",
  tds: "TDS summary",
}

/** One of an approved month's files as CSV, logged. */
export async function payrollFile(
  slug: string,
  user: User,
  runId: string,
  file: PayrollFile
) {
  const { ctx, run, lines } = await approvedRun(slug, user, runId)
  const open = (v: string | null | undefined) => unseal(SEAL, v) ?? ""
  const settings = readPayrollSettings(ctx.org.moduleSettings)
  const name = (l: (typeof lines)[number]) => l.name ?? l.email
  const d = (l: Line) => l.detail as unknown as Detail
  if (file === "ecr") {
    // EPFO's upload: one line per member with PF this month and a UAN; no header.
    const members = lines.filter((l) => d(l.line).pfEmployee > 0)
    const withUan = members.filter((l) => open(l.pay?.uan))
    const body = withUan
      .map((l) =>
        ecrLine({
          uan: open(l.pay?.uan),
          name: name(l),
          line: {
            ...l.line,
            detail: d(l.line),
          } as unknown as Parameters<typeof ecrLine>[0]["line"],
        })
      )
      .join("\n")
    const missing = members.length - withUan.length
    await writeAudit(
      ctx,
      "payroll.download",
      `Downloaded the ${FILE_NAME[file]} for ${run.month}${missing ? ` (${missing} without a UAN left out)` : ""}`
    )
    return {
      filename: `ECR-${run.month}.txt`,
      body: body + "\n",
      type: "text/plain; charset=utf-8",
    }
  }
  let rows: unknown[][]
  if (file === "bank") {
    rows = [
      [
        "Beneficiary",
        "Account number",
        "IFSC",
        "Amount",
        "Narration",
        "Paid from",
      ],
      ...lines.map((l) => [
        name(l),
        open(l.pay?.account),
        l.pay?.ifsc ?? "",
        l.line.net,
        `Salary ${monthName(run.month)}`,
        open(settings.debitAccount),
      ]),
    ]
  } else if (file === "register") {
    const earn = [
      ...new Set(lines.flatMap((l) => d(l.line).earnings.map((e) => e.name))),
    ]
    const ded = [
      ...new Set(lines.flatMap((l) => d(l.line).deductions.map((e) => e.name))),
    ]
    const sum = (list: { name: string; amount: number }[], n: string) =>
      list.filter((x) => x.name === n).reduce((s, x) => s + x.amount, 0)
    rows = [
      [
        "Name",
        "PAN",
        "UAN",
        "Days paid",
        "Unpaid days",
        ...earn,
        "Gross",
        ...ded,
        "Deductions",
        "Net pay",
        "Employer PF",
        "Employer ESI",
      ],
      ...lines.map((l) => [
        name(l),
        open(l.pay?.pan),
        open(l.pay?.uan),
        l.line.payableDays,
        l.line.unpaidDays,
        ...earn.map((n) => sum(d(l.line).earnings, n)),
        l.line.gross,
        ...ded.map((n) => sum(d(l.line).deductions, n)),
        l.line.deductions,
        l.line.net,
        d(l.line).employer.pf,
        d(l.line).employer.esi,
      ]),
    ]
  } else if (file === "pf") {
    rows = [
      [
        "UAN",
        "Name",
        "Gross wages",
        "EPF wages",
        "EPS wages",
        "Employee share",
        "Employer pension (EPS)",
        "Employer EPF",
        "Unpaid days",
      ],
      ...lines
        .filter((l) => d(l.line).pfEmployee > 0)
        .map((l) => [
          open(l.pay?.uan),
          name(l),
          l.line.gross,
          d(l.line).pfWage,
          d(l.line).epsWage ?? d(l.line).pfWage,
          d(l.line).pfEmployee,
          d(l.line).employer.eps,
          d(l.line).employer.epf,
          l.line.unpaidDays,
        ]),
    ]
  } else if (file === "esi") {
    rows = [
      [
        "ESI number",
        "Name",
        "Days paid",
        "Gross wages",
        "Employee share",
        "Employer share",
      ],
      ...lines
        .filter((l) => d(l.line).esiCovered)
        .map((l) => [
          open(l.pay?.esiNumber),
          name(l),
          l.line.payableDays,
          l.line.gross,
          d(l.line).esiEmployee,
          d(l.line).employer.esi,
        ]),
    ]
  } else if (file === "pt") {
    rows = [
      ["Name", "State", "Gross wages", "Professional tax"],
      ...lines
        .filter((l) => d(l.line).pt > 0)
        .map((l) => [name(l), settings.state, l.line.gross, d(l.line).pt]),
    ]
  } else {
    rows = [
      ["Name", "PAN", "Taxable pay this month", "TDS"],
      ...lines.map((l) => [
        name(l),
        open(l.pay?.pan),
        d(l.line).taxable,
        l.line.tds,
      ]),
    ]
  }
  await writeAudit(
    ctx,
    "payroll.download",
    `Downloaded the ${FILE_NAME[file]} for ${run.month}`
  )
  return {
    filename: `${file}-${run.month}.csv`,
    body: csv(rows),
    type: "text/csv; charset=utf-8",
  }
}
