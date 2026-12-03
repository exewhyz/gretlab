import { route } from "@/lib/api/route"
import { classPassingYearSchema } from "@/features/placements/schemas"
import { setClassPassingYear } from "@/features/placements/students"

/** The office sets a passing-out year for a whole class. */
export const POST = route(
  { access: "user", body: classPassingYearSchema },
  ({ user, params, body }) => setClassPassingYear(params.slug ?? "", user, body)
)
