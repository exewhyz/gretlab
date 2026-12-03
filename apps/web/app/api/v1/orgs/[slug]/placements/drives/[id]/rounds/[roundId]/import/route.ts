import { route } from "@/lib/api/route"
import { clearedListSchema } from "@/features/placements/schemas"
import { importRound } from "@/features/placements/rounds"

/** Who cleared a recorded round, from a pasted list of admission numbers or emails. */
export const POST = route(
  { access: "user", body: clearedListSchema },
  ({ user, params, body }) =>
    importRound(
      params.slug ?? "",
      user,
      params.id ?? "",
      params.roundId ?? "",
      body
    )
)
