import { route } from "@/lib/api/route"
import { studentPlacementSchema } from "@/features/placements/schemas"
import { setStudentPlacement } from "@/features/placements/students"

/** The office sets a student's passing-out year and a CGPA by hand. */
export const PUT = route(
  { access: "user", body: studentPlacementSchema },
  ({ user, params, body }) =>
    setStudentPlacement(params.slug ?? "", user, params.id ?? "", body)
)
