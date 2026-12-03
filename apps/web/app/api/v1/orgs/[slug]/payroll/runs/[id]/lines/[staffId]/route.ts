import { z } from "zod"

import { route } from "@/lib/api/route"
import { adjustLine, adjustmentSchema } from "@/features/payroll/runs"

/** Replaces a line's adjustments (an arrear, a bonus, a one-off deduction) and works it out again. */
export const PUT = route(
  {
    access: "user",
    body: z.object({ adjustments: z.array(adjustmentSchema).max(20) }),
  },
  ({ user, params, body }) =>
    adjustLine(
      params.slug ?? "",
      user,
      params.id ?? "",
      params.staffId ?? "",
      body.adjustments
    )
)
