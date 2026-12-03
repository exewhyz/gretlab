import { route } from "@/lib/api/route"
import { staffPaySchema } from "@/features/payroll/schemas"
import { saveStaffPay } from "@/features/payroll/setup"

/** Sets a staff member's pay (a protected action: it holds their bank account). */
export const PUT = route(
  { access: "user", stepUp: true, body: staffPaySchema },
  ({ user, params, body }) =>
    saveStaffPay(params.slug ?? "", user, params.id ?? "", body)
)
