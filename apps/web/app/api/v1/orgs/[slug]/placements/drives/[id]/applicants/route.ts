import { route } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { driveApplicants } from "@/features/placements/rounds"

/** A drive's applicants, 50 a page (?status, ?round, ?q), with each round's counts. */
export const GET = route({ access: "user" }, ({ user, params, query }) => {
  const round = query.get("round")
  return driveApplicants(params.slug ?? "", user, params.id ?? "", {
    ...readPage(query),
    status: query.get("status") || undefined,
    round:
      round !== null && /^\d{1,2}$/.test(round) ? Number(round) : undefined,
  })
})
