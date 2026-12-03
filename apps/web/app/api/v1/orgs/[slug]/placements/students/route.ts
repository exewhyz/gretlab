import { route } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { placementStudents } from "@/features/placements/students"

/** The placement office's students, a page at a time (?groupId, ?q, ?page). */
export const GET = route({ access: "user" }, ({ user, params, query }) =>
  placementStudents(params.slug ?? "", user, {
    ...readPage(query),
    groupId: query.get("groupId") || undefined,
  })
)
