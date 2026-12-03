import { route } from "@/lib/api/route"
import { setDriveStatus } from "@/features/placements/server"
import { driveStatusSchema } from "@/features/placements/schemas"

/** Opens, closes or completes a drive. */
export const POST = route(
  { access: "user", body: driveStatusSchema },
  ({ user, params, body }) =>
    setDriveStatus(params.slug ?? "", user, params.id ?? "", body)
)
