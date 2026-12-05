import type { User } from "@workspace/db"
import {
  BONUS_DEFAULTS,
  GRATUITY_DEFAULTS,
  yearRulesSchema,
  type YearRules,
} from "@workspace/judge"
import { z } from "zod"

import { platformCan } from "@/features/platform/access"
import { writePlatformAudit } from "@/features/platform/staff"
import { getSettings, updateSettings } from "@/features/settings/server"
import { ApiError, notFound } from "@/lib/api/route"

/*
 * The platform's payroll rules (Dashboard › Payroll rules): every financial year's PF, ESI,
 * income tax and professional tax figures, kept as a setting (`payroll.rules`), never code. A
 * year is used by organizations' payroll only once platform staff mark it checked.
 */

const FY = /^\d{4}-\d{2}$/

async function need(user: User) {
  if (!(await platformCan(user, "platform.payroll.manage")))
    throw new ApiError(
      403,
      "forbidden",
      "Managing payroll rules isn't part of your role."
    )
}

/** Every year's rules, newest first. */
export async function payrollRules(user: User) {
  await need(user)
  const all = (await getSettings())["payroll.rules"]
  return {
    years: Object.keys(all).sort().reverse(),
    rules: all,
  }
}

/** The rules a month's payroll uses: its financial year's, only once checked. */
export async function rulesForYear(fy: string): Promise<YearRules> {
  const all = (await getSettings())["payroll.rules"]
  const rules = all[fy]
  if (!rules)
    throw new ApiError(
      409,
      "no_rules",
      `GretLab hasn't entered payroll rules for ${fy} yet.`
    )
  if (!rules.checked)
    throw new ApiError(
      409,
      "rules_unchecked",
      `GretLab's payroll rules for ${fy} are waiting to be checked; payroll can't run on them yet.`
    )
  // Years saved before gratuity and bonus existed read their defaults.
  return {
    ...rules,
    gratuity: rules.gratuity ?? { ...GRATUITY_DEFAULTS },
    bonus: rules.bonus ?? { ...BONUS_DEFAULTS },
  }
}

/** Saves a year's rules (a protected action). Marking a year checked is logged by name. */
export async function savePayrollYear(
  user: User,
  fy: string,
  input: z.infer<typeof yearRulesSchema>
) {
  await need(user)
  if (!FY.test(fy)) throw notFound("Not a financial year")
  const all = (await getSettings())["payroll.rules"]
  const before = all[fy]
  await updateSettings({ "payroll.rules": { ...all, [fy]: input } })
  const checking = input.checked && !before?.checked
  await writePlatformAudit(
    user,
    "payroll.rules",
    checking
      ? `Checked the payroll rules for ${fy}`
      : `${before ? "Changed" : "Added"} the payroll rules for ${fy}${input.checked ? "" : " (not checked)"}`
  )
  return { ok: true }
}

/** Adds a financial year as a copy of another, unchecked. */
export async function addPayrollYear(user: User, fy: string, from: string) {
  await need(user)
  if (!FY.test(fy))
    throw new ApiError(400, "bad_year", "A financial year, like 2027-28.")
  const all = (await getSettings())["payroll.rules"]
  if (all[fy]) throw new ApiError(409, "exists", `${fy} is already there.`)
  const source = all[from]
  if (!source) throw notFound(`No rules for ${from} to copy.`)
  await updateSettings({
    "payroll.rules": {
      ...all,
      [fy]: {
        ...source,
        checked: false,
        note: `Copied from ${from}; check every figure.`,
      },
    },
  })
  await writePlatformAudit(
    user,
    "payroll.rules",
    `Added the payroll rules for ${fy}, copied from ${from}`
  )
  return { ok: true }
}
