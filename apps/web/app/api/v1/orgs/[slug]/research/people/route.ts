import { route } from "@/lib/api/route"
import { researchPeople } from "@/features/research/server"

/** The organization's teachers, for choosing co-authors (?q=). */
export const GET = route({ access: "user" }, ({ user, params, query }) =>
  researchPeople(params.slug ?? "", user, query.get("q") ?? "")
)
