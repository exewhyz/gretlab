import { route } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { getRun } from "@/features/payroll/runs"

/** A month's payroll and its lines, 50 a page (?q, ?page). */
export const GET = route({ access: "user" }, ({ user, params, query }) =>
  getRun(params.slug ?? "", user, params.id ?? "", readPage(query))
)
