import { route } from "@/lib/api/route"
import { roundContestSchema } from "@/features/placements/schemas"
import { createRoundContest } from "@/features/placements/rounds"

/** Makes a contest round's contest, as a draft to fill in the contest editor. */
export const POST = route(
  { access: "user", body: roundContestSchema },
  ({ user, params, body }) =>
    createRoundContest(
      params.slug ?? "",
      user,
      params.id ?? "",
      params.roundId ?? "",
      body
    )
)
