import { route } from "@/lib/api/route"
import { structureSchema } from "@/features/payroll/schemas"
import { deleteStructure, saveStructure } from "@/features/payroll/setup"

/** Changes a salary structure. */
export const PUT = route(
  { access: "user", body: structureSchema },
  ({ user, params, body }) =>
    saveStructure(params.slug ?? "", user, params.id ?? "", body)
)

/** Deletes a salary structure nobody is paid by. */
export const DELETE = route({ access: "user" }, ({ user, params }) =>
  deleteStructure(params.slug ?? "", user, params.id ?? "")
)
