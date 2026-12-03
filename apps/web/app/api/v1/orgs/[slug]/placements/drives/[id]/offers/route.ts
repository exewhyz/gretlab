import { route } from "@/lib/api/route"
import { offerSchema } from "@/features/placements/schemas"
import { makeOffers } from "@/features/placements/rounds"

/** Offers to selected applicants. */
export const POST = route(
  { access: "user", body: offerSchema },
  ({ user, params, body }) =>
    makeOffers(params.slug ?? "", user, params.id ?? "", body)
)
