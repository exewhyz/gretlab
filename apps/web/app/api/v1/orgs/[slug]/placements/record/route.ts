import { route, ApiError } from "@/lib/api/route"
import {
  placementRecord,
  placementRecordCsv,
} from "@/features/placements/record"

/** The placement record of a passing-out year (?year), by branch and company; ?format=csv. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    const raw = query.get("year")
    if (raw !== null && !/^\d{4}$/.test(raw))
      throw new ApiError(400, "invalid_query", "A year like 2027.")
    const year = raw === null ? undefined : Number(raw)
    if (query.get("format") !== "csv")
      return placementRecord(params.slug ?? "", user, year)
    const { filename, body } = await placementRecordCsv(
      params.slug ?? "",
      user,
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
