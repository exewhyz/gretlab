import assert from "node:assert/strict"
import { test } from "node:test"

import {
  componentAmounts,
  esiFor,
  incomeTax,
  monthlyTds,
  monthsLeftInYear,
  payrollLine,
  payrollYear,
  pfFor,
  professionalTax,
  prorate,
  ecrLine,
  form16PartB,
  paymentDate,
  quarterMonths,
  runTotals,
  storedLine,
  startingRules,
  type PayrollRules,
  type PtTable,
  type SalaryComponent,
} from "./payroll.ts"

// Rules for these examples (as entered in settings, not from code).
const rules: PayrollRules = {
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
      slabs: [
        { upTo: 400000, rate: 0 },
        { upTo: 800000, rate: 5 },
        { upTo: 1200000, rate: 10 },
        { upTo: 1600000, rate: 15 },
        { upTo: 2000000, rate: 20 },
        { upTo: 2400000, rate: 25 },
        { upTo: null, rate: 30 },
      ],
      standardDeduction: 75000,
      rebateLimit: 1200000,
      rebateMax: 60000,
      marginalRelief: true,
    },
    old: {
      slabs: [
        { upTo: 250000, rate: 0 },
        { upTo: 500000, rate: 5 },
        { upTo: 1000000, rate: 20 },
        { upTo: null, rate: 30 },
      ],
      standardDeduction: 50000,
      rebateLimit: 500000,
      rebateMax: 12500,
      marginalRelief: false,
    },
    cessRate: 4,
    surcharge: [
      { above: 5000000, rate: 10 },
      { above: 10000000, rate: 15 },
    ],
  },
  pt: {},
}

test("components: fixed amounts and percents of basic", () => {
  const structure: SalaryComponent[] = [
    {
      key: "basic",
      name: "Basic",
      type: "earning",
      calc: "fixed",
      pf: true,
      esi: true,
      taxable: true,
      prorated: true,
    },
    {
      key: "da",
      name: "DA",
      type: "earning",
      calc: "percent_of_basic",
      percent: 50,
      pf: true,
      esi: true,
      taxable: true,
      prorated: true,
    },
    {
      key: "hra",
      name: "HRA",
      type: "earning",
      calc: "percent_of_basic",
      percent: 40,
      pf: false,
      esi: true,
      taxable: true,
      prorated: true,
    },
    {
      key: "canteen",
      name: "Canteen",
      type: "deduction",
      calc: "fixed",
      pf: false,
      esi: false,
      taxable: false,
      prorated: false,
    },
  ]
  assert.deepEqual(
    componentAmounts(structure, { basic: 20000, canteen: 500 }),
    {
      basic: 20000,
      da: 10000,
      hra: 8000,
      canteen: 500,
    }
  )
})

test("proration by payable days, to the rupee", () => {
  assert.equal(prorate(31000, 31, 31), 31000)
  assert.equal(prorate(31000, 28, 31), 28000)
  assert.equal(prorate(30000, 0, 30), 0)
  assert.equal(prorate(10000, 29, 30), 9667)
})

test("PF on wages capped at the ceiling, with the pension share", () => {
  assert.deepEqual(pfFor(20000, rules.pf, "ceiling"), {
    wage: 15000,
    employee: 1800,
    employer: 1800,
    eps: 1250,
    epf: 550,
  })
  // On full wages the pension share stays on the capped wage.
  assert.deepEqual(pfFor(20000, rules.pf, "full"), {
    wage: 20000,
    employee: 2400,
    employer: 2400,
    eps: 1250,
    epf: 1150,
  })
  assert.deepEqual(pfFor(12000, rules.pf, "ceiling"), {
    wage: 12000,
    employee: 1440,
    employer: 1440,
    eps: 1000,
    epf: 440,
  })
})

test("ESI up to its gross ceiling, rounded up", () => {
  assert.deepEqual(esiFor(21000, 21000, rules.esi), {
    covered: true,
    employee: 158,
    employer: 683,
  })
  assert.deepEqual(esiFor(21001, 21001, rules.esi), {
    covered: false,
    employee: 0,
    employer: 0,
  })
})

const maharashtra: PtTable = {
  basis: "monthly",
  slabs: [
    { from: 0, amount: 0 },
    { from: 7501, amount: 175, women: 0 },
    { from: 10001, amount: 200, february: 300, women: 0 },
    { from: 25001, amount: 200, february: 300 },
  ],
}
const tamilNadu: PtTable = {
  basis: "half_yearly",
  deductIn: [9, 3],
  slabs: [
    { from: 0, amount: 0 },
    { from: 21001, amount: 135 },
    { from: 30001, amount: 315 },
    { from: 45001, amount: 690 },
    { from: 60001, amount: 1025 },
    { from: 75001, amount: 1250 },
  ],
}

test("professional tax by a state's slabs: February, women, half-yearly states", () => {
  assert.equal(professionalTax(maharashtra, 30000, 5, "male"), 200)
  assert.equal(professionalTax(maharashtra, 30000, 2, "male"), 300)
  assert.equal(professionalTax(maharashtra, 20000, 5, "female"), 0)
  assert.equal(professionalTax(maharashtra, 30000, 5, "female"), 200)
  assert.equal(professionalTax(maharashtra, 9000, 5, "male"), 175)
  assert.equal(professionalTax(maharashtra, 5000, 5, "male"), 0)
  // Half-yearly: slabs on six months' gross, deducted in September and March only.
  assert.equal(professionalTax(tamilNadu, 9000, 9, "male"), 690)
  assert.equal(professionalTax(tamilNadu, 9000, 6, "male"), 0)
  assert.equal(professionalTax(tamilNadu, 15000, 3, "female"), 1250)
  assert.equal(professionalTax(undefined, 50000, 5, "male"), 0)
})

test("the year's tax under the new regime: rebate to ₹12 lakh, marginal relief, cess", () => {
  // ₹12.75 lakh gross is ₹12 lakh taxable: no tax.
  assert.deepEqual(
    incomeTax(1275000, { regime: "new", declared: 0 }, rules.tax),
    {
      taxable: 1200000,
      slabTax: 60000,
      rebate: 60000,
      surcharge: 0,
      cess: 0,
      total: 0,
    }
  )
  // ₹25,000 over: tax is held to the ₹25,000 over the limit, plus cess.
  assert.deepEqual(
    incomeTax(1300000, { regime: "new", declared: 0 }, rules.tax),
    {
      taxable: 1225000,
      slabTax: 63750,
      rebate: 38750,
      surcharge: 0,
      cess: 1000,
      total: 26000,
    }
  )
  assert.equal(
    incomeTax(2075000, { regime: "new", declared: 0 }, rules.tax).total,
    208000
  )
})

test("the old regime with declared deductions", () => {
  assert.deepEqual(
    incomeTax(1050000, { regime: "old", declared: 150000 }, rules.tax),
    {
      taxable: 850000,
      slabTax: 82500,
      rebate: 0,
      surcharge: 0,
      cess: 3300,
      total: 85800,
    }
  )
  assert.equal(
    incomeTax(550000, { regime: "old", declared: 0 }, rules.tax).total,
    0
  )
})

test("surcharge above ₹50 lakh", () => {
  const t = incomeTax(6075000, { regime: "new", declared: 0 }, rules.tax)
  assert.equal(t.taxable, 6000000)
  assert.equal(t.slabTax, 1380000)
  assert.equal(t.surcharge, 138000)
  assert.equal(t.total, Math.round((1380000 + 138000) * 1.04))
})

test("a month's TDS: what's left of the year's tax over the months left", () => {
  assert.equal(monthlyTds(26000, 0, 12), 2167)
  // After a raise in October, with ₹10,000 deducted and six months left.
  assert.equal(monthlyTds(40000, 10000, 6), 5000)
  // Over-deducted already: nothing more.
  assert.equal(monthlyTds(20000, 25000, 3), 0)
  assert.equal(monthlyTds(20000, 0, 0), 20000)
})

test("the financial year's months: which year, and how many are left", () => {
  assert.equal(payrollYear("2026-04"), "2026-27")
  assert.equal(payrollYear("2027-03"), "2026-27")
  assert.equal(monthsLeftInYear(4), 12)
  assert.equal(monthsLeftInYear(12), 4)
  assert.equal(monthsLeftInYear(1), 3)
  assert.equal(monthsLeftInYear(3), 1)
})

test("starting rules are never checked: nobody runs payroll until staff confirm them", () => {
  const r = startingRules()
  assert.equal(r.checked, false)
  assert.equal(r.pf.wageCeiling, 15000)
  assert.equal(professionalTax(r.pt.Karnataka, 30000, 2, "male"), 300)
  assert.equal(professionalTax(r.pt.Delhi, 30000, 5, "male"), 0)
})

test("a person's month: unpaid days, PF, ESI, professional tax, TDS and net pay", () => {
  const structure: SalaryComponent[] = [
    {
      key: "basic",
      name: "Basic",
      type: "earning",
      calc: "fixed",
      pf: true,
      esi: true,
      taxable: true,
      prorated: true,
    },
    {
      key: "hra",
      name: "HRA",
      type: "earning",
      calc: "percent_of_basic",
      percent: 40,
      pf: false,
      esi: true,
      taxable: true,
      prorated: true,
    },
    {
      key: "canteen",
      name: "Canteen",
      type: "deduction",
      calc: "fixed",
      pf: false,
      esi: false,
      taxable: false,
      prorated: false,
    },
  ]
  const karnataka: PtTable = {
    basis: "monthly",
    slabs: [
      { from: 0, amount: 0 },
      { from: 25000, amount: 200, february: 300 },
    ],
  }
  const line = payrollLine({
    rules: { ...rules, pt: { Karnataka: karnataka } },
    structure,
    amounts: { basic: 60000, canteen: 500 },
    month: "2026-04",
    unpaidDays: 3,
    state: "Karnataka",
    pfBasis: "ceiling",
    gender: "male",
    regime: "new",
    declared: 0,
    adjustments: [
      {
        name: "Arrears",
        type: "earning",
        amount: 4000,
        reason: "March increment",
      },
    ],
    sofar: { taxable: 0, tds: 0 },
  })
  // April has 30 days; 3 unpaid: Basic 54,000, HRA 21,600; plus ₹4,000 arrears.
  assert.equal(line.payableDays, 27)
  assert.equal(line.gross, 79600)
  assert.deepEqual(line.pf, {
    wage: 15000,
    employee: 1800,
    employer: 1800,
    eps: 1250,
    epf: 550,
  })
  assert.equal(line.esi.covered, false)
  assert.equal(line.pt, 200)
  // The year projected: the regular 75,600 for the 12 months left, plus the arrear once:
  // 9,11,200 before the standard deduction; under the rebate limit, so no TDS.
  assert.equal(line.projected.annualTaxable, 911200)
  assert.equal(line.tds, 0)
  assert.equal(line.deductions, 500 + 1800 + 200)
  assert.equal(line.net, 79600 - 2500)
})

test("TDS once the projected year is over the rebate limit, after a raise", () => {
  const structure: SalaryComponent[] = [
    {
      key: "basic",
      name: "Basic",
      type: "earning",
      calc: "fixed",
      pf: true,
      esi: true,
      taxable: true,
      prorated: true,
    },
  ]
  const line = payrollLine({
    rules,
    structure,
    amounts: { basic: 150000 },
    month: "2026-10",
    unpaidDays: 0,
    state: "",
    pfBasis: "ceiling",
    gender: "",
    regime: "new",
    declared: 0,
    adjustments: [],
    // April to September at ₹1,00,000, with ₹30,000 deducted so far.
    sofar: { taxable: 600000, tds: 30000 },
  })
  // October to March at ₹1,50,000: 6,00,000 + 9,00,000 = 15,00,000 for the year.
  assert.equal(line.projected.annualTaxable, 1500000)
  const tax = incomeTax(
    1500000,
    { regime: "new", declared: 0 },
    rules.tax
  ).total
  assert.equal(line.projected.annualTax, tax)
  assert.equal(line.tds, monthlyTds(tax, 30000, 6))
})

test("what a month's line keeps, and the month's totals from its lines", () => {
  const structure: SalaryComponent[] = [
    {
      key: "basic",
      name: "Basic",
      type: "earning",
      calc: "fixed",
      pf: true,
      esi: true,
      taxable: true,
      prorated: true,
    },
  ]
  const line = (basic: number) =>
    payrollLine({
      rules,
      structure,
      amounts: { basic },
      month: "2026-04",
      unpaidDays: 0,
      state: "",
      pfBasis: "ceiling",
      gender: "male",
      regime: "new",
      declared: 0,
      adjustments: [],
      sofar: { taxable: 0, tds: 0 },
    })
  const big = storedLine(line(40000), rules)
  const small = storedLine(line(18000), rules)
  assert.equal(big.payableDays, 30)
  assert.equal(big.unpaidDays, 0)
  assert.equal(big.gross, 40000)
  // PF on the capped wage; the pension share on its own ceiling.
  assert.equal(big.detail.pfWage, 15000)
  assert.equal(big.detail.epsWage, 15000)
  assert.equal(big.detail.pfEmployee, 1800)
  assert.equal(big.detail.employer.pf, 1800)
  assert.equal(big.detail.esiCovered, false)
  assert.equal(small.detail.esiCovered, true)
  const totals = runTotals([big, small])
  assert.equal(totals.staff, 2)
  assert.equal(totals.gross, 58000)
  assert.equal(totals.net, big.net + small.net)
  assert.equal(
    totals.pfEmployee,
    big.detail.pfEmployee + small.detail.pfEmployee
  )
  assert.equal(totals.esiEmployer, small.detail.employer.esi)
  assert.equal(totals.pt, 0)
})

test("an ECR line: EPFO's #~# fields, wages and shares from the stored line", () => {
  const structure: SalaryComponent[] = [
    {
      key: "basic",
      name: "Basic",
      type: "earning",
      calc: "fixed",
      pf: true,
      esi: false,
      taxable: true,
      prorated: true,
    },
    {
      key: "hra",
      name: "HRA",
      type: "earning",
      calc: "fixed",
      pf: false,
      esi: false,
      taxable: true,
      prorated: true,
    },
  ]
  const line = storedLine(
    payrollLine({
      rules,
      structure,
      amounts: { basic: 40000, hra: 10000 },
      month: "2026-04",
      unpaidDays: 3,
      state: "",
      pfBasis: "ceiling",
      gender: "female",
      regime: "new",
      declared: 0,
      adjustments: [],
      sofar: { taxable: 0, tds: 0 },
    }),
    rules
  )
  // Gross 45,000 (27 of 30 days); PF on the 15,000 ceiling: 1,800 each, 1,250 to pension, 550 EPF.
  assert.equal(
    ecrLine({ uan: "100200300400", name: "Asha  Rao", line }),
    "100200300400#~#ASHA RAO#~#45000#~#15000#~#15000#~#15000#~#1800#~#1250#~#550#~#3#~#0"
  )
  // A name with characters EPFO's upload refuses keeps letters, spaces and dots only.
  assert.match(
    ecrLine({ uan: "1", name: "D'Souza, J. (Dr)", line }),
    /#~#D SOUZA J. DR#~#/
  )
})

test("Form 16 Part B: the year's salary, deductions and tax, against the TDS deducted", () => {
  const months = [
    { gross: 60000, taxable: 55000, tds: 2000 },
    { gross: 60000, taxable: 55000, tds: 2000 },
  ]
  const b = form16PartB({
    months,
    prior: { taxable: 300000, tds: 10000 },
    regime: "old",
    declared: 150000,
    tax: rules.tax,
  })
  assert.equal(b.gross, 120000)
  // The components that aren't taxable (here 5,000 a month) are shown as exempt.
  assert.equal(b.exempt, 10000)
  assert.equal(b.salaryHere, 110000)
  assert.equal(b.salaryEarlier, 300000)
  assert.equal(b.totalSalary, 410000)
  assert.equal(b.standardDeduction, rules.tax.old.standardDeduction)
  assert.equal(b.chapterVIA, 150000)
  const expected = incomeTax(
    410000,
    { regime: "old", declared: 150000 },
    rules.tax
  )
  assert.equal(b.taxable, expected.taxable)
  assert.equal(b.tax, expected.total)
  assert.equal(b.tdsHere, 4000)
  assert.equal(b.tdsEarlier, 10000)
  assert.equal(b.balance, expected.total - 14000)
  // The new regime has no Chapter VI-A deductions.
  assert.equal(
    form16PartB({
      months,
      prior: { taxable: 0, tds: 0 },
      regime: "new",
      declared: 150000,
      tax: rules.tax,
    }).chapterVIA,
    0
  )
})

test("a financial year's quarters, and the day a month's salary is paid (as dd/mm/yyyy)", () => {
  assert.deepEqual(quarterMonths("2026-27", 1), [
    "2026-04",
    "2026-05",
    "2026-06",
  ])
  assert.deepEqual(quarterMonths("2026-27", 3), [
    "2026-10",
    "2026-11",
    "2026-12",
  ])
  assert.deepEqual(quarterMonths("2026-27", 4), [
    "2027-01",
    "2027-02",
    "2027-03",
  ])
  // A pay day up to the 10th is early next month; a later one is in the month worked.
  assert.equal(paymentDate("2026-04", 1), "01/05/2026")
  assert.equal(paymentDate("2026-12", 7), "07/01/2027")
  assert.equal(paymentDate("2026-04", 28), "28/04/2026")
  // A day the month doesn't have is its last.
  assert.equal(paymentDate("2027-02", 31), "28/02/2027")
})
