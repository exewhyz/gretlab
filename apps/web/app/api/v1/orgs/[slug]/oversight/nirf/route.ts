import { route } from "@/lib/api/route"
import { universityNirf, universityNirfCsv } from "@/features/university/nirf"

/** Each affiliated college's NIRF figures (?q, ?page); ?format=csv for every college. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    if (query.get("format") !== "csv")
      return universityNirf(params.slug ?? "", user, query)
    const { filename, body } = await universityNirfCsv(params.slug ?? "", user)
    return new Response(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    })
  }
)
