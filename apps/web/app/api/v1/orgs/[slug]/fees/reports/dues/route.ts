import { refreshDuesNow } from "@/features/fees/reports"
import { route } from "@/lib/api/route"

/** Works everyone's dues out again now, as a background job (its id, for the progress bar). */
export const POST = route({ access: "user" }, ({ user, params }) =>
  refreshDuesNow(params.slug ?? "", user)
)
