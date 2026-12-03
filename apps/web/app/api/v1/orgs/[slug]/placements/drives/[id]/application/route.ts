import { route } from "@/lib/api/route"
import { decisionSchema } from "@/features/placements/schemas"
import { decideMyOffer } from "@/features/placements/rounds"
import { applyToDrive, withdrawFromDrive } from "@/features/placements/students"

/** A student applies to the drive. */
export const POST = route({ access: "user" }, ({ user, params }) =>
  applyToDrive(params.slug ?? "", user, params.id ?? "")
)

/** A student withdraws their application. */
export const DELETE = route({ access: "user" }, ({ user, params }) =>
  withdrawFromDrive(params.slug ?? "", user, params.id ?? "")
)

/** A student accepts or declines their offer. */
export const PUT = route(
  { access: "user", body: decisionSchema },
  ({ user, params, body }) =>
    decideMyOffer(params.slug ?? "", user, params.id ?? "", body)
)
