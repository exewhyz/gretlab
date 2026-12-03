import { route } from "@/lib/api/route"
import { intakeSchema } from "@/features/accreditation/schemas"
import { setIntake } from "@/features/accreditation/server"

/** Sets or clears a program's sanctioned intake for an academic year. */
export const PUT = route(
  { access: "user", body: intakeSchema },
  ({ user, params, body }) =>
    setIntake(params.slug ?? "", user, params.groupId ?? "", body)
)
