import { route } from "@/lib/api/route"
import { payrollSettingsSchema } from "@/features/payroll/schemas"
import { payrollSettings, savePayrollSettings } from "@/features/payroll/setup"

/** The organization's payroll settings (the account paid from shown as its last four digits). */
export const GET = route({ access: "user" }, ({ user, params }) =>
  payrollSettings(params.slug ?? "", user)
)

/** Changes the payroll settings (a protected action: it holds the account salaries are paid from). */
export const PUT = route(
  { access: "user", stepUp: true, body: payrollSettingsSchema },
  ({ user, params, body }) => savePayrollSettings(params.slug ?? "", user, body)
)
