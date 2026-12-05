import { INDIAN_STATES } from "@workspace/judge"
import { z } from "zod"

/*
 * Payroll's forms (browser-safe: zod and @workspace/judge only). Sealed details (PAN, account,
 * UAN, ESI number) are sent only when changed; an empty one keeps what's stored.
 */

const amount = z.number().int().min(0).max(100_000_000)

export const componentSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(
      /^[a-z][a-z0-9_]{0,29}$/,
      "Lower-case letters, digits and _, like hra"
    ),
  name: z.string().trim().min(1, "Name it").max(60),
  type: z.enum(["earning", "deduction"]),
  calc: z.enum(["fixed", "percent_of_basic"]),
  percent: z.number().min(0).max(1000).optional(),
  pf: z.boolean(),
  esi: z.boolean(),
  taxable: z.boolean(),
  prorated: z.boolean(),
})

export const structureSchema = z
  .object({
    name: z.string().trim().min(1, "Name the structure").max(80),
    components: z.array(componentSchema).min(1).max(30),
  })
  .superRefine((s, ctx) => {
    const keys = s.components.map((c) => c.key)
    if (new Set(keys).size !== keys.length)
      ctx.addIssue({
        code: "custom",
        message: "Each component needs its own key.",
      })
    const basic = s.components.find((c) => c.key === "basic")
    if (!basic || basic.type !== "earning" || basic.calc !== "fixed")
      ctx.addIssue({
        code: "custom",
        message: "A structure needs Basic (key basic), a fixed earning.",
      })
    for (const c of s.components)
      if (c.calc === "percent_of_basic" && c.percent === undefined)
        ctx.addIssue({
          code: "custom",
          message: `Give ${c.name}'s percent of Basic.`,
        })
  })

const sealedField = (re: RegExp, message: string) =>
  z
    .string()
    .trim()
    .max(40)
    .refine((v) => v === "" || re.test(v.toUpperCase()), message)
    .default("")

export const staffPaySchema = z.object({
  structureId: z.uuid(),
  /** The fixed components' monthly amounts, by key. */
  amounts: z.record(z.string(), amount),
  regime: z.enum(["new", "old"]).default("new"),
  /** Old regime: the year's declared deductions (80C and the like). */
  declared: amount.default(0),
  gender: z.enum(["", "female", "male", "other"]).default(""),
  pan: sealedField(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "A PAN, like ABCDE1234F"),
  account: sealedField(/^[0-9]{9,18}$/, "An account number, 9 to 18 digits"),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (v) => v === "" || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v),
      "An IFSC, like SBIN0001234"
    )
    .default(""),
  uan: sealedField(/^[0-9]{12}$/, "A UAN, 12 digits"),
  esiNumber: sealedField(
    /^[0-9]{10}([0-9]{7})?$/,
    "An ESI number, 10 or 17 digits"
  ),
  fromDate: z.iso.date(),
  active: z.boolean().default(true),
  /**
   * Taxable pay and TDS earlier in a financial year, before payroll here (months paid outside
   * GretLab, or a previous employer's): "" for none.
   */
  priorFy: z
    .string()
    .refine(
      (v) => v === "" || /^\d{4}-\d{2}$/.test(v),
      "A financial year, like 2026-27"
    )
    .default(""),
  priorTaxable: amount.default(0),
  priorTds: amount.default(0),
})

export const payrollSettingsSchema = z.object({
  state: z
    .string()
    .refine(
      (v) => v === "" || (INDIAN_STATES as readonly string[]).includes(v),
      "One of India's states"
    )
    .default(""),
  pfBasis: z.enum(["ceiling", "full"]).default("ceiling"),
  payDay: z.number().int().min(1).max(31).default(1),
  /** The institution's own account the bank file pays from; empty keeps what's stored. */
  debitAccount: sealedField(
    /^[0-9]{9,18}$/,
    "An account number, 9 to 18 digits"
  ),
  /** The employer's TAN (for TDS) and PAN, printed on Form 16 and the 24Q data. */
  tan: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (v) => v === "" || /^[A-Z]{4}[0-9]{5}[A-Z]$/.test(v),
      "A TAN, like BLRA12345B"
    )
    .default(""),
  employerPan: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (v) => v === "" || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v),
      "A PAN, like AAATN1234F"
    )
    .default(""),
  /** Statutory bonus, for organizations the Payment of Bonus Act covers; the year's percent. */
  bonusEnabled: z.boolean().default(false),
  bonusPercent: z.number().min(0).max(100).default(8.33),
})
