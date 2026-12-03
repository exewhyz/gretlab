import { route } from "@/lib/api/route"
import { structureSchema } from "@/features/payroll/schemas"
import { listStructures, saveStructure } from "@/features/payroll/setup"

/** The organization's salary structures. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  listStructures(params.slug ?? "", user)
)

/** Adds a salary structure. */
export const POST = route(
  { access: "user", body: structureSchema },
  ({ user, params, body }) => saveStructure(params.slug ?? "", user, null, body)
)
