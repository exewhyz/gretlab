import { route } from "@/lib/api/route"
import { outcomeSchema } from "@/features/placements/schemas"
import { decideApplicants } from "@/features/placements/rounds"

/** Moves chosen applicants on from a round, or turns them down. */
export const POST = route(
  { access: "user", body: outcomeSchema },
  ({ user, params, body }) =>
    decideApplicants(params.slug ?? "", user, params.id ?? "", body)
)
