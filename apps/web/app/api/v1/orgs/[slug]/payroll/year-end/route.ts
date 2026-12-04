import { route } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { yearEnd } from "@/features/payroll/year-end"

/** Each person paid in a financial year, with the year's pay and TDS (?fy, ?page, ?q). */
export const GET = route({ access: "user" }, ({ user, params, query }) => {
  const page = readPage(query)
  return yearEnd(params.slug ?? "", user, {
    fy: query.get("fy") ?? undefined,
    page: page.page ?? 1,
    q: page.q,
  })
})
