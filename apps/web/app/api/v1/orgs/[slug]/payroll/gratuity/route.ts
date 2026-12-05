import { today } from "@/features/catalog/server"
import { gratuityLiability } from "@/features/payroll/gratuity"
import { route } from "@/lib/api/route"

/** The gratuity everyone paid here has earned so far (the liability). */
export const GET = route({ access: "user" }, async ({ user, params }) =>
  gratuityLiability(params.slug ?? "", user, await today())
)
