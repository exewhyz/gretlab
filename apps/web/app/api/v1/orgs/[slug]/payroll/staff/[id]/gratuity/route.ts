import { route } from "@/lib/api/route"
import { gratuitySchema, staffGratuity } from "@/features/payroll/gratuity"

/** Works out someone's gratuity on leaving; with a prepared month (runId), adds it there. */
export const POST = route(
  { access: "user", body: gratuitySchema },
  ({ user, params, body }) =>
    staffGratuity(params.slug ?? "", user, params.id ?? "", body)
)
