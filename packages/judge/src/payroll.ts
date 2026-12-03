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
