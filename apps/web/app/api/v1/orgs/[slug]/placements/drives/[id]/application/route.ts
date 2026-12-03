import { route } from "@/lib/api/route"
import { applyToDrive, withdrawFromDrive } from "@/features/placements/students"

/** A student applies to the drive. */
export const POST = route({ access: "user" }, ({ user, params }) =>
  applyToDrive(params.slug ?? "", user, params.id ?? "")
)

/** A student withdraws their application. */
export const DELETE = route({ access: "user" }, ({ user, params }) =>
  withdrawFromDrive(params.slug ?? "", user, params.id ?? "")
)
