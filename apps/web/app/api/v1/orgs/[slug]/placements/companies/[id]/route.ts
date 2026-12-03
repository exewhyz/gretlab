import { route } from "@/lib/api/route"
import { deleteCompany, saveCompany } from "@/features/placements/server"
import { companySchema } from "@/features/placements/schemas"

/** Changes a company. */
export const PUT = route(
  { access: "user", body: companySchema },
  ({ user, params, body }) =>
    saveCompany(params.slug ?? "", user, params.id ?? "", body)
)

/** Deletes a company with no drives. */
export const DELETE = route({ access: "user" }, ({ user, params }) =>
  deleteCompany(params.slug ?? "", user, params.id ?? "")
)
