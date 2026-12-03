import { route } from "@/lib/api/route"
import { cutoffSchema } from "@/features/placements/schemas"
import { applyCutoff } from "@/features/placements/rounds"

/** Applies a contest round's cut-off once its contest has ended. */
export const POST = route(
  { access: "user", body: cutoffSchema },
  ({ user, params, body }) =>
    applyCutoff(
      params.slug ?? "",
      user,
      params.id ?? "",
      params.roundId ?? "",
      body
    )
)
