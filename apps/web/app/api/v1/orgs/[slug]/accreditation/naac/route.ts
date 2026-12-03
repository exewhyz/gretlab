import { route, ApiError } from "@/lib/api/route"
import { naacCsv, naacMetrics } from "@/features/accreditation/naac"

/** NAAC's quantitative metrics for an academic year (?year); ?format=csv downloads them. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    const year = query.get("year") || undefined
    if (year && !/^[0-9a-f-]{36}$/.test(year))
      throw new ApiError(400, "invalid_query", "An academic year's id.")
    if (query.get("format") !== "csv")
      return naacMetrics(params.slug ?? "", user, year)
    const { filename, body } = await naacCsv(params.slug ?? "", user, year)
    return new Response(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    })
  }
)
