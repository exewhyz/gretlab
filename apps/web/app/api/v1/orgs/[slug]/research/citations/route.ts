import { route } from "@/lib/api/route"
import { startCitationRefresh } from "@/features/research/citations"

/** The research cell refreshes every DOI's citation count (a background job). */
export const POST = route({ access: "user" }, ({ user, params }) =>
  startCitationRefresh(params.slug ?? "", user)
)
