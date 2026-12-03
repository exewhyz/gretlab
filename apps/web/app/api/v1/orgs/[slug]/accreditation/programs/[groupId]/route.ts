import { route } from "@/lib/api/route"
import { deleteProgram } from "@/features/accreditation/server"

/** Stops counting a group as a program. */
export const DELETE = route({ access: "user" }, ({ user, params }) =>
  deleteProgram(params.slug ?? "", user, params.groupId ?? "")
)
