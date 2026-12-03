import { route } from "@/lib/api/route"
import { myPayslips } from "@/features/payroll/outputs"

/** A staff member's own payslips, approved months only. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  myPayslips(params.slug ?? "", user)
)
