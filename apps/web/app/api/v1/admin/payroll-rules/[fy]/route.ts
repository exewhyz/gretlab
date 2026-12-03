import { yearRulesSchema } from "@workspace/judge"

import { route } from "@/lib/api/route"
import { savePayrollYear } from "@/features/payroll/rules"

/** Saves a financial year's payroll rules (marking them checked lets payroll run on them). */
export const PUT = route(
  { access: "platform.payroll.manage", stepUp: true, body: yearRulesSchema },
  ({ user, params, body }) => savePayrollYear(user, params.fy ?? "", body)
)
