import { route } from "@/lib/api/route"
import {
  universityPlacements,
  universityPlacementsCsv,
} from "@/features/university/placements"

/** Each affiliated college's placements for a passing-out year (?year, ?q, ?page); ?format=csv. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    if (query.get("format") !== "csv")
      return universityPlacements(params.slug ?? "", user, query)
    const { filename, body } = await universityPlacementsCsv(
      params.slug ?? "",
      user,
      query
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
