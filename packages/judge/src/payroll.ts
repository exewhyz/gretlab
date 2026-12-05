import { z } from "zod"

/**
 * Staff payroll (the owner's decisions, 3 December 2026): GretLab works out PF, ESI, professional
 * tax and monthly TDS, from rates kept as settings per financial year (never in code, as the
 * rules keep changing), and a month is prepared by one person and approved by another. These are
 * the pure parts. Unit-tested against worked examples.
 */

export interface PfRules {
  /** Percent of the PF wage. */
  employeeRate: number
  employerRate: number
  /** The wage PF is worked on, when capped. */
  wageCeiling: number
  /** The employer's pension (EPS) share, percent of the wage up to its own ceiling. */
  epsRate: number
  epsWageCeiling: number
}

export interface EsiRules {
  /** Covered while the month's gross is at most this. */
  grossCeiling: number
  employeeRate: number
  employerRate: number
}

export interface Regime {
  /** In order; the last has no upper end. Percent rates. */
  slabs: { upTo: number | null; rate: number }[]
  standardDeduction: number
  /** Taxable income up to this gets the rebate. */
  rebateLimit: number
  /** The most the rebate can be. */
  rebateMax: number
  /** Just over the limit, tax is held to what the income is over it. */
  marginalRelief: boolean
}

export interface TaxRules {
  new: Regime
  old: Regime
  cessRate: number
  /** Percent of tax for taxable income above each amount (the highest that applies). */
  surcharge: { above: number; rate: number }[]
}

export interface PtTable {
  /** Monthly slabs on the month's gross, or half-yearly on six months' gross. */
  basis: "monthly" | "half_yearly"
  /** Half-yearly tables: the months (1-12) it's deducted in. */
  deductIn?: number[]
  /** By the lowest gross each applies from; February and women may differ. */
  slabs: { from: number; amount: number; february?: number; women?: number }[]
}

export interface PayrollRules {
  pf: PfRules
  esi: EsiRules
  tax: TaxRules
  /** Professional tax tables by state. */
  pt: Record<string, PtTable>
}

export interface SalaryComponent {
  key: string
  name: string
  type: "earning" | "deduction"
  /** A fixed amount, or a percent of the Basic component. */
  calc: "fixed" | "percent_of_basic"
  percent?: number
  /** Counts toward the PF wage, the ESI wage, taxable income. */
  pf: boolean
  esi: boolean
  taxable: boolean
  /** Reduced for unpaid days. */
  prorated: boolean
}

const rupee = (n: number) => Math.round(n)

/** Each component's monthly amount: fixed ones from `values`, the rest from Basic. */
export function componentAmounts(
  structure: SalaryComponent[],
  values: Record<string, number>
) {
  const basic = values.basic ?? 0
  const out: Record<string, number> = {}
  for (const c of structure)
    out[c.key] =
      c.calc === "percent_of_basic"
        ? rupee((basic * (c.percent ?? 0)) / 100)
        : rupee(values[c.key] ?? 0)
  return out
}

/** An amount for the days payable out of the month's days, to the rupee. */
export function prorate(
  amount: number,
  payableDays: number,
  monthDays: number
) {
  if (monthDays <= 0) return 0
  return rupee(
    (amount * Math.max(0, Math.min(payableDays, monthDays))) / monthDays
  )
}

/** PF on a month's PF wage: capped at the ceiling or on the full wage; the pension share always capped. */
export function pfFor(pfWage: number, r: PfRules, basis: "ceiling" | "full") {
  const wage = basis === "ceiling" ? Math.min(pfWage, r.wageCeiling) : pfWage
  const employee = rupee((wage * r.employeeRate) / 100)
  const employer = rupee((wage * r.employerRate) / 100)
  const eps = Math.min(
    employer,
    rupee((Math.min(wage, r.epsWageCeiling) * r.epsRate) / 100)
  )
  return { wage, employee, employer, eps, epf: employer - eps }
}

/** ESI while the month's gross is within the ceiling; contributions rounded up. */
export function esiFor(gross: number, esiWage: number, r: EsiRules) {
  if (gross > r.grossCeiling)
    return { covered: false, employee: 0, employer: 0 }
  return {
    covered: true,
    employee: Math.ceil((esiWage * r.employeeRate) / 100 - 1e-9),
    employer: Math.ceil((esiWage * r.employerRate) / 100 - 1e-9),
  }
}

/** Professional tax for a month (1-12) from a state's table; none without one. */
export function professionalTax(
  table: PtTable | undefined,
  monthlyGross: number,
  month: number,
  gender: string
) {
  if (!table) return 0
  if (table.basis === "half_yearly" && !(table.deductIn ?? []).includes(month))
    return 0
  const base = table.basis === "half_yearly" ? monthlyGross * 6 : monthlyGross
  const slab = [...table.slabs]
    .sort((a, b) => a.from - b.from)
    .filter((s) => base >= s.from)
    .at(-1)
  if (!slab) return 0
  if (gender === "female" && slab.women !== undefined) return slab.women
  if (month === 2 && slab.february !== undefined) return slab.february
  return slab.amount
}

/** Tax on taxable income by a regime's slabs. */
function slabTax(taxable: number, slabs: Regime["slabs"]) {
  let tax = 0
  let from = 0
  for (const s of slabs) {
    const to = s.upTo ?? Infinity
    if (taxable > from) tax += ((Math.min(taxable, to) - from) * s.rate) / 100
    from = to
    if (taxable <= to) break
  }
  return rupee(tax)
}

/**
 * The year's income tax on a gross salary: less the standard deduction (and, under the old
 * regime, declared deductions), by slabs, less the rebate (with marginal relief where the regime
 * has it), plus surcharge, plus cess.
 */
export function incomeTax(
  annualGross: number,
  who: { regime: "new" | "old"; declared: number },
  r: TaxRules
) {
  const regime = r[who.regime]
  const taxable = Math.max(
    0,
    annualGross -
      regime.standardDeduction -
      (who.regime === "old" ? Math.max(0, who.declared) : 0)
  )
  const raw = slabTax(taxable, regime.slabs)
  let rebate = 0
  if (taxable <= regime.rebateLimit) rebate = Math.min(raw, regime.rebateMax)
  else if (regime.marginalRelief)
    rebate = Math.max(0, raw - (taxable - regime.rebateLimit))
  const afterRebate = raw - rebate
  const band = [...r.surcharge]
    .sort((a, b) => a.above - b.above)
    .filter((s) => taxable > s.above)
    .at(-1)
  const surcharge = band ? rupee((afterRebate * band.rate) / 100) : 0
  const cess = rupee(((afterRebate + surcharge) * r.cessRate) / 100)
  return {
    taxable,
    slabTax: raw,
    rebate,
    surcharge,
    cess,
    total: afterRebate + surcharge + cess,
  }
}

/** This month's TDS: what's left of the year's tax over the months left (this one included). */
export function monthlyTds(
  annualTax: number,
  deductedSoFar: number,
  monthsLeft: number
) {
  const left = Math.max(0, annualTax - deductedSoFar)
  return monthsLeft <= 0 ? left : rupee(left / monthsLeft)
}

/** Months left in the financial year (April to March), this one included: April 12, March 1. */
export function monthsLeftInYear(month: number) {
  return month >= 4 ? 16 - month : 4 - month
}

/** The financial year a month ("2026-04") falls in: "2026-27". */
export function payrollYear(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number]
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`
}

/** A financial year's rules as the platform keeps them, with whether staff have checked them. */
export interface YearRules extends PayrollRules {
  /** Platform staff confirmed these against current notifications; until then nobody runs on them. */
  checked: boolean
  /** Where they came from, or what changed. */
  note: string
  gratuity: GratuityRules
  bonus: BonusRules
}

/** The Payment of Gratuity Act's figures (settings, like every rate). */
export interface GratuityRules {
  /** Days' wages per year of service (15), over a month of `monthDays` (26). */
  daysPerYear: number
  monthDays: number
  /** Years of continuous service before it's paid on leaving (5; not on death or disablement). */
  minYears: number
  /** The most paid (₹20 lakh), and how much of it is tax-free (section 10(10)). */
  cap: number
  taxFree: number
}

/** The Payment of Bonus Act's figures. */
export interface BonusRules {
  /** Basic and DA a month up to which someone is covered (₹21,000). */
  eligibleWage: number
  /** Basic and DA a month the bonus is worked on, at most (₹7,000, or the minimum wage if higher). */
  wageCap: number
  minPercent: number
  maxPercent: number
  /** Days worked in the year to qualify (30), and the least bonus (₹100). */
  minDays: number
  minAmount: number
}

export const GRATUITY_DEFAULTS: GratuityRules = {
  daysPerYear: 15,
  monthDays: 26,
  minYears: 5,
  cap: 2000000,
  taxFree: 2000000,
}

export const BONUS_DEFAULTS: BonusRules = {
  eligibleWage: 21000,
  wageCap: 7000,
  minPercent: 8.33,
  maxPercent: 20,
  minDays: 30,
  minAmount: 100,
}

const slabsNew: Regime["slabs"] = [
  { upTo: 400000, rate: 0 },
  { upTo: 800000, rate: 5 },
  { upTo: 1200000, rate: 10 },
  { upTo: 1600000, rate: 15 },
  { upTo: 2000000, rate: 20 },
  { upTo: 2400000, rate: 25 },
  { upTo: null, rate: 30 },
]
const slabsOld: Regime["slabs"] = [
  { upTo: 250000, rate: 0 },
  { upTo: 500000, rate: 5 },
  { upTo: 1000000, rate: 20 },
  { upTo: null, rate: 30 },
]

/**
 * Starting values, entered from public sources in December 2026 and **not checked**: platform
 * staff confirm each against the current EPFO, ESIC, income tax and state notifications (the PF
 * ceiling is reported as both ₹15,000 and ₹25,000) and mark the year checked before anyone runs
 * payroll on it. States without a table here have no professional tax until one is added.
 */
export function startingRules(): YearRules {
  return {
    checked: false,
    note: "Starting values from public sources (December 2026). Check every figure before marking checked.",
    pf: {
      employeeRate: 12,
      employerRate: 12,
      wageCeiling: 15000,
      epsRate: 8.33,
      epsWageCeiling: 15000,
    },
    esi: { grossCeiling: 21000, employeeRate: 0.75, employerRate: 3.25 },
    tax: {
      new: {
        slabs: slabsNew,
        standardDeduction: 75000,
        rebateLimit: 1200000,
        rebateMax: 60000,
        marginalRelief: true,
      },
      old: {
        slabs: slabsOld,
        standardDeduction: 50000,
        rebateLimit: 500000,
        rebateMax: 12500,
        marginalRelief: false,
      },
      cessRate: 4,
      surcharge: [
        { above: 5000000, rate: 10 },
        { above: 10000000, rate: 15 },
        { above: 20000000, rate: 25 },
      ],
    },
    gratuity: { ...GRATUITY_DEFAULTS },
    bonus: { ...BONUS_DEFAULTS },
    pt: {
      Karnataka: {
        basis: "monthly",
        slabs: [
          { from: 0, amount: 0 },
          { from: 25000, amount: 200, february: 300 },
        ],
      },
      Maharashtra: {
        basis: "monthly",
        slabs: [
          { from: 0, amount: 0 },
          { from: 7501, amount: 175, women: 0 },
          { from: 10001, amount: 200, february: 300, women: 0 },
          { from: 25001, amount: 200, february: 300 },
        ],
      },
      Telangana: {
        basis: "monthly",
        slabs: [
          { from: 0, amount: 0 },
          { from: 15001, amount: 150 },
          { from: 20001, amount: 200 },
        ],
      },
      "Andhra Pradesh": {
        basis: "monthly",
        slabs: [
          { from: 0, amount: 0 },
          { from: 15001, amount: 150 },
          { from: 20001, amount: 200 },
        ],
      },
      "West Bengal": {
        basis: "monthly",
        slabs: [
          { from: 0, amount: 0 },
          { from: 10001, amount: 110 },
          { from: 15001, amount: 130 },
          { from: 25001, amount: 150 },
          { from: 40001, amount: 200 },
        ],
      },
      Gujarat: {
        basis: "monthly",
        slabs: [
          { from: 0, amount: 0 },
          { from: 12000, amount: 200 },
        ],
      },
      "Tamil Nadu": {
        basis: "half_yearly",
        deductIn: [9, 3],
        slabs: [
          { from: 0, amount: 0 },
          { from: 21001, amount: 180 },
          { from: 30001, amount: 425 },
          { from: 45001, amount: 930 },
          { from: 60001, amount: 1025 },
          { from: 75001, amount: 1250 },
        ],
      },
      Kerala: {
        basis: "half_yearly",
        deductIn: [9, 3],
        slabs: [
          { from: 0, amount: 0 },
          { from: 12000, amount: 120 },
          { from: 18000, amount: 180 },
          { from: 30000, amount: 300 },
          { from: 45000, amount: 450 },
          { from: 60000, amount: 600 },
          { from: 75000, amount: 750 },
          { from: 100000, amount: 1000 },
          { from: 125000, amount: 1250 },
        ],
      },
    },
  }
}

const money = z.number().min(0).max(1_000_000_000)
const pct = z.number().min(0).max(100)
const slabsSchema = z
  .array(z.object({ upTo: money.nullable(), rate: pct }))
  .min(1)
  .max(20)
  .refine((s) => s.at(-1)!.upTo === null, "The last slab has no upper end.")
const regimeSchema = z.object({
  slabs: slabsSchema,
  standardDeduction: money,
  rebateLimit: money,
  rebateMax: money,
  marginalRelief: z.boolean(),
})
const ptSchema = z.object({
  basis: z.enum(["monthly", "half_yearly"]),
  deductIn: z.array(z.number().int().min(1).max(12)).max(12).optional(),
  slabs: z
    .array(
      z.object({
        from: money,
        amount: money,
        february: money.optional(),
        women: money.optional(),
      })
    )
    .min(1)
    .max(30),
})

/** One financial year's rules, as an editor sends them. */
export const yearRulesSchema = z.object({
  checked: z.boolean(),
  note: z.string().trim().max(500).default(""),
  pf: z.object({
    employeeRate: pct,
    employerRate: pct,
    wageCeiling: money,
    epsRate: pct,
    epsWageCeiling: money,
  }),
  esi: z.object({ grossCeiling: money, employeeRate: pct, employerRate: pct }),
  tax: z.object({
    new: regimeSchema,
    old: regimeSchema,
    cessRate: pct,
    surcharge: z.array(z.object({ above: money, rate: pct })).max(10),
  }),
  pt: z.record(z.string().trim().min(1).max(60), ptSchema),
  // Years saved before these existed read the defaults.
  gratuity: z
    .object({
      daysPerYear: z.number().min(1).max(60),
      monthDays: z.number().min(20).max(31),
      minYears: z.number().min(0).max(10),
      cap: money,
      taxFree: money,
    })
    .default({ ...GRATUITY_DEFAULTS }),
  bonus: z
    .object({
      eligibleWage: money,
      wageCap: money,
      minPercent: pct,
      maxPercent: pct,
      minDays: z.number().int().min(0).max(366),
      minAmount: money,
    })
    .default({ ...BONUS_DEFAULTS }),
})

/** Every financial year's rules: { "2026-27": … }. */
export const payrollRulesSettingSchema = z.record(
  z.string().regex(/^\d{4}-\d{2}$/),
  yearRulesSchema
)

/** The setting's starting value: the current and next financial years, both unchecked. */
export const STARTING_PAYROLL_RULES: z.infer<typeof payrollRulesSettingSchema> =
  {
    "2025-26": startingRules(),
    "2026-27": startingRules(),
  }

export interface Adjustment {
  name: string
  type: "earning" | "deduction"
  amount: number
  reason: string
  /** An earning that isn't taxable (gratuity within its limit); taxable unless false. */
  taxable?: boolean
}

/** Days in a month ("2026-04"). */
export function daysInMonth(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/**
 * One person's month: earnings prorated for unpaid days, hand adjustments, PF and ESI (employee
 * and employer), professional tax, and TDS from the year projected (taxable pay so far, the
 * regular monthly pay for the months left, one-off adjustments once), less TDS already deducted.
 */
export function payrollLine(input: {
  rules: PayrollRules
  structure: SalaryComponent[]
  amounts: Record<string, number>
  month: string
  unpaidDays: number
  state: string
  pfBasis: "ceiling" | "full"
  gender: string
  regime: "new" | "old"
  declared: number
  adjustments: Adjustment[]
  /** This financial year's earlier approved months. */
  sofar: { taxable: number; tds: number }
}) {
  const days = daysInMonth(input.month)
  const payableDays = Math.max(0, days - input.unpaidDays)
  const parts = componentAmounts(input.structure, input.amounts)
  const earnings: { key: string; name: string; amount: number }[] = []
  const fixedDeductions: { key: string; name: string; amount: number }[] = []
  let pfWage = 0
  let esiWage = 0
  let taxableRegular = 0
  for (const c of input.structure) {
    const full = parts[c.key] ?? 0
    const amount = c.prorated ? prorate(full, payableDays, days) : full
    if (c.type === "earning") {
      earnings.push({ key: c.key, name: c.name, amount })
      if (c.pf) pfWage += amount
      if (c.esi) esiWage += amount
      if (c.taxable) taxableRegular += amount
    } else fixedDeductions.push({ key: c.key, name: c.name, amount })
  }
  const extraEarnings = input.adjustments.filter((a) => a.type === "earning")
  const extraDeductions = input.adjustments.filter(
    (a) => a.type === "deduction"
  )
  const paidOnce = extraEarnings.reduce((s, a) => s + a.amount, 0)
  // One-offs are taxed once, in this month, unless they aren't taxable at all.
  const oneOff = extraEarnings
    .filter((a) => a.taxable !== false)
    .reduce((s, a) => s + a.amount, 0)
  const gross = earnings.reduce((s, e) => s + e.amount, 0) + paidOnce
  const pf = pfFor(pfWage, input.rules.pf, input.pfBasis)
  const esi = esiFor(gross, esiWage + oneOff, input.rules.esi)
  const monthNumber = Number(input.month.slice(5, 7))
  const pt = professionalTax(
    input.rules.pt[input.state],
    gross,
    monthNumber,
    input.gender
  )
  const monthsLeft = monthsLeftInYear(monthNumber)
  const annualTaxable =
    input.sofar.taxable + taxableRegular * monthsLeft + oneOff
  const annualTax = incomeTax(
    annualTaxable,
    { regime: input.regime, declared: input.declared },
    input.rules.tax
  ).total
  const tds = monthlyTds(annualTax, input.sofar.tds, monthsLeft)
  const deductions =
    fixedDeductions.reduce((s, d) => s + d.amount, 0) +
    extraDeductions.reduce((s, a) => s + a.amount, 0) +
    pf.employee +
    esi.employee +
    pt +
    tds
  return {
    days,
    payableDays,
    earnings: [
      ...earnings,
      ...extraEarnings.map((a) => ({
        key: "adjustment",
        name: a.name,
        amount: a.amount,
      })),
    ],
    deductionLines: [
      ...fixedDeductions,
      ...extraDeductions.map((a) => ({
        key: "adjustment",
        name: a.name,
        amount: a.amount,
      })),
      { key: "pf", name: "Provident fund", amount: pf.employee },
      ...(esi.covered
        ? [{ key: "esi", name: "ESI", amount: esi.employee }]
        : []),
      ...(pt ? [{ key: "pt", name: "Professional tax", amount: pt }] : []),
      ...(tds ? [{ key: "tds", name: "Income tax (TDS)", amount: tds }] : []),
    ],
    pf,
    esi,
    pt,
    tds,
    /** This month's taxable pay, for the next months' projection. */
    taxable: taxableRegular + oneOff,
    projected: { annualTaxable, annualTax },
    gross,
    deductions,
    net: gross - deductions,
  }
}

/**
 * What a month's line keeps: the figures shown and summed, and the detail payslips and the
 * statutory files read. One shape for the app and the demo data.
 */
export function storedLine(
  line: ReturnType<typeof payrollLine>,
  rules: PayrollRules
) {
  return {
    payableDays: line.payableDays,
    unpaidDays: line.days - line.payableDays,
    gross: line.gross,
    deductions: line.deductions,
    net: line.net,
    tds: line.tds,
    detail: {
      days: line.days,
      earnings: line.earnings,
      deductions: line.deductionLines,
      employer: {
        pf: line.pf.employer,
        eps: line.pf.eps,
        epf: line.pf.epf,
        esi: line.esi.employer,
      },
      pfWage: line.pf.wage,
      epsWage: Math.min(line.pf.wage, rules.pf.epsWageCeiling),
      pfEmployee: line.pf.employee,
      esiCovered: line.esi.covered,
      esiEmployee: line.esi.employee,
      pt: line.pt,
      taxable: line.taxable,
      projected: line.projected,
    },
  }
}

/**
 * A month's totals from its lines (the app sums them in SQL over any number of staff; this is the
 * same sum, for the demo data and tests).
 */
export function runTotals(lines: ReturnType<typeof storedLine>[]) {
  const sum = (f: (l: ReturnType<typeof storedLine>) => number) =>
    lines.reduce((s, l) => s + f(l), 0)
  return {
    staff: lines.length,
    gross: sum((l) => l.gross),
    deductions: sum((l) => l.deductions),
    net: sum((l) => l.net),
    tds: sum((l) => l.tds),
    pfEmployee: sum((l) => l.detail.pfEmployee),
    pfEmployer: sum((l) => l.detail.employer.pf),
    esiEmployee: sum((l) => l.detail.esiEmployee),
    esiEmployer: sum((l) => l.detail.employer.esi),
    pt: sum((l) => l.detail.pt),
  }
}

/**
 * One member's line of EPFO's ECR (Electronic Challan cum Return) upload, from a month's stored
 * line: UAN, name, gross wages, EPF wages, EPS wages, EDLI wages (on the pension ceiling, as EPS),
 * the member's share, the pension share, the employer's EPF share, NCP (unpaid) days and refunds,
 * joined by "#~#". Names keep letters, dots and single spaces, in capitals, as the upload accepts.
 */
export function ecrLine(input: {
  uan: string
  name: string
  line: ReturnType<typeof storedLine>
}) {
  const d = input.line.detail
  const name = input.name
    .toUpperCase()
    .replace(/[^A-Z. ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return [
    input.uan,
    name,
    Math.round(input.line.gross),
    d.pfWage,
    d.epsWage,
    d.epsWage,
    d.pfEmployee,
    d.employer.eps,
    d.employer.epf,
    Math.round(input.line.unpaidDays),
    0,
  ].join("#~#")
}

/**
 * Form 16 Part B for a financial year: salary from the approved months here (what isn't taxable
 * shown as exempt), salary declared from earlier in the year, the standard deduction, Chapter
 * VI-A deductions (old regime only), the tax on it by the same rules the months used, and the TDS
 * deducted against it. `balance` is tax still payable (negative: deducted beyond the tax).
 */
export function form16PartB(input: {
  months: { gross: number; taxable: number; tds: number }[]
  prior: { taxable: number; tds: number }
  regime: "new" | "old"
  declared: number
  tax: TaxRules
}) {
  const sum = (f: (m: (typeof input.months)[number]) => number) =>
    input.months.reduce((s, m) => s + f(m), 0)
  const gross = sum((m) => m.gross)
  const salaryHere = sum((m) => m.taxable)
  const totalSalary = salaryHere + input.prior.taxable
  const result = incomeTax(
    totalSalary,
    { regime: input.regime, declared: input.declared },
    input.tax
  )
  const regime = input.tax[input.regime]
  const tdsHere = sum((m) => m.tds)
  return {
    gross,
    exempt: gross - salaryHere,
    salaryHere,
    salaryEarlier: input.prior.taxable,
    totalSalary,
    standardDeduction: Math.min(regime.standardDeduction, totalSalary),
    chapterVIA: input.regime === "old" ? Math.max(0, input.declared) : 0,
    taxable: result.taxable,
    slabTax: result.slabTax,
    rebate: result.rebate,
    surcharge: result.surcharge,
    cess: result.cess,
    tax: result.total,
    tdsHere,
    tdsEarlier: input.prior.tds,
    balance: result.total - tdsHere - input.prior.tds,
  }
}

/** A financial year's quarter (1 April–June … 4 January–March) as its months. */
export function quarterMonths(fy: string, quarter: 1 | 2 | 3 | 4) {
  const start = Number(fy.slice(0, 4))
  return [0, 1, 2].map((i) => {
    const m = 3 + (quarter - 1) * 3 + i // 0-based month from January of `start`
    const year = start + Math.floor(m / 12)
    return `${year}-${String((m % 12) + 1).padStart(2, "0")}`
  })
}

/**
 * The day a month's salary is paid and its tax deducted, as dd/mm/yyyy (the returns' form): a pay
 * day up to the 10th is early next month (the month just worked); a later one is in the month
 * itself (a day it doesn't have is its last).
 */
export function paymentDate(month: string, payDay: number) {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7)) - 1 // 0-based
  const at =
    payDay <= 10 ? new Date(Date.UTC(y, m + 1, 1)) : new Date(Date.UTC(y, m, 1))
  const last = new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)
  ).getUTCDate()
  const day = Math.min(Math.max(1, payDay), last)
  return `${String(day).padStart(2, "0")}/${String(at.getUTCMonth() + 1).padStart(2, "0")}/${at.getUTCFullYear()}`
}

const addMonths = (day: string, months: number) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10)
}

/**
 * Gratuity (Payment of Gratuity Act): `daysPerYear`/`monthDays` of the last month's basic and DA
 * for each completed year of service, a part over six months counting as a year; paid on leaving
 * or retirement after `minYears` completed years, and on death or disablement whatever the
 * service; at most `cap`. "liability" is what's earned so far, for the accounts, whether or not
 * the years are up.
 */
export function gratuityFor(input: {
  wage: number
  joined: string
  left: string
  reason: "leaving" | "retirement" | "death" | "disablement" | "liability"
  rules: GratuityRules
}) {
  // Service runs through the last day: count from the day after it.
  const end = addMonths(input.left, 0)
  const after = new Date(new Date(`${end}T00:00:00Z`).getTime() + 86_400_000)
    .toISOString()
    .slice(0, 10)
  let completed = 0
  while (addMonths(input.joined, (completed + 1) * 12) <= after) completed++
  const years =
    completed + (after > addMonths(input.joined, completed * 12 + 6) ? 1 : 0)
  const eligible =
    input.reason === "death" ||
    input.reason === "disablement" ||
    input.reason === "liability" ||
    completed >= input.rules.minYears
  const amount = eligible
    ? Math.min(
        input.rules.cap,
        Math.round(
          (input.wage * input.rules.daysPerYear * years) / input.rules.monthDays
        )
      )
    : 0
  return {
    completed,
    years,
    eligible,
    amount,
    taxFree: Math.min(amount, input.rules.taxFree),
  }
}

/**
 * Statutory bonus (Payment of Bonus Act) for a year: on each month's basic and DA up to
 * `wageCap`, counting only months within `eligibleWage`, at a percent between the Act's least and
 * most; nothing under `minDays` worked; at least `minAmount` once due.
 */
export function bonusFor(input: {
  months: { wage: number }[]
  percent: number
  daysWorked: number
  rules: BonusRules
}) {
  const r = input.rules
  if (input.percent < r.minPercent || input.percent > r.maxPercent)
    throw new Error(`Bonus is between ${r.minPercent}% and ${r.maxPercent}%`)
  const counted = input.months.filter((m) => m.wage <= r.eligibleWage)
  const bonusWages = counted.reduce(
    (s, m) => s + Math.min(m.wage, r.wageCap),
    0
  )
  const due = input.daysWorked >= r.minDays && counted.length > 0
  return {
    eligibleMonths: counted.length,
    bonusWages,
    amount: due
      ? Math.max(r.minAmount, Math.round((bonusWages * input.percent) / 100))
      : 0,
  }
}
