import { route } from "@/lib/api/route"
import { listCompanies, saveCompany } from "@/features/placements/server"
import { companySchema } from "@/features/placements/schemas"

/** The companies that recruit here. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  listCompanies(params.slug ?? "", user)
)

/** Adds a company. */
export const POST = route(
  { access: "user", body: companySchema },
  ({ user, params, body }) => saveCompany(params.slug ?? "", user, null, body)
)
