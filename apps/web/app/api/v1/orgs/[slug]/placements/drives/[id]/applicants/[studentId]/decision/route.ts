import { route } from "@/lib/api/route"
import { decisionSchema } from "@/features/placements/schemas"
import { recordDecision } from "@/features/placements/rounds"

/** The office records a student's answer to their offer. */
export const POST = route(
  { access: "user", body: decisionSchema },
  ({ user, params, body }) =>
    recordDecision(
      params.slug ?? "",
      user,
      params.id ?? "",
      params.studentId ?? "",
      body
    )
)
