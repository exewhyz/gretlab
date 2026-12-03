import { route } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { listStaffPay } from "@/features/payroll/setup"

/** The staff with their pay, 50 a page (?q, ?page). */
export const GET = route({ access: "user" }, ({ user, params, query }) =>
  listStaffPay(params.slug ?? "", user, readPage(query))
)
