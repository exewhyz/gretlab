import { route, ApiError } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import {
  listResearch,
  researchCsv,
  researchQuerySchema,
} from "@/features/research/review"

/** Every research record for the research cell (?kind, ?status, ?year, ?q, ?page); ?format=csv. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    const filters = researchQuerySchema.safeParse({
      kind: query.get("kind") || undefined,
      status: query.get("status") || undefined,
      year: query.get("year") || undefined,
    })
    if (!filters.success)
      throw new ApiError(
        400,
        "invalid_query",
        "A kind, status or year that isn't one."
      )
    if (query.get("format") !== "csv")
      return listResearch(params.slug ?? "", user, {
        ...readPage(query),
        ...filters.data,
      })
    const { filename, body } = await researchCsv(params.slug ?? "", user, {
      ...filters.data,
      q: query.get("q") || undefined,
    })
    return new Response(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    })
  }
)
