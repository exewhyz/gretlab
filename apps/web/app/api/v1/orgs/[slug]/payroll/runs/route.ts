import { z } from "zod"

import { route } from "@/lib/api/route"
import { listRuns, prepareMonth } from "@/features/payroll/runs"

/** Every month's payroll. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  listRuns(params.slug ?? "", user)
)

/** Prepares a month (again, while it isn't approved), as a background job. */
export const POST = route(
  { access: "user", body: z.object({ month: z.string() }) },
  ({ user, params, body }) => prepareMonth(params.slug ?? "", user, body.month)
)
