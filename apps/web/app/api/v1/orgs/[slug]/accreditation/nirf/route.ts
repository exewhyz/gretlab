import { route, ApiError } from "@/lib/api/route"
import { nirfCsv, nirfTables } from "@/features/accreditation/figures"

const TABLES = [
  "strength",
  "outcomes",
  "faculty",
  "results",
  "research",
] as const

/** The NIRF tables for an academic year (?year); ?format=csv&table= for one as CSV. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    const year = query.get("year") || undefined
    if (year && !/^[0-9a-f-]{36}$/.test(year))
      throw new ApiError(400, "invalid_query", "An academic year's id.")
    if (query.get("format") !== "csv")
      return nirfTables(params.slug ?? "", user, year)
    const table = query.get("table") as (typeof TABLES)[number]
    if (!TABLES.includes(table))
      throw new ApiError(
        400,
        "invalid_query",
        "Which table: strength, outcomes, faculty or results."
      )
    const { filename, body } = await nirfCsv(
      params.slug ?? "",
      user,
      table,
      year
    )
    return new Response(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    })
  }
)
