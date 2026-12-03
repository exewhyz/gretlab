import { z } from "zod"

import { route } from "@/lib/api/route"
import { addPayrollYear, payrollRules } from "@/features/payroll/rules"

/** Every financial year's payroll rules. */
export const GET = route({ access: "platform.payroll.manage" }, ({ user }) =>
  payrollRules(user)
)

/** Adds a financial year, copied from another and unchecked. */
export const POST = route(
  {
    access: "platform.payroll.manage",
    stepUp: true,
    body: z.object({ fy: z.string(), from: z.string() }),
  },
  ({ user, body }) => addPayrollYear(user, body.fy, body.from)
)
