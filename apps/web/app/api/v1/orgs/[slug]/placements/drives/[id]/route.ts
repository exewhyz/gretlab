import { route } from "@/lib/api/route"
import { deleteDrive, getDrive, saveDrive } from "@/features/placements/server"
import { driveSchema } from "@/features/placements/schemas"

/** One drive ("new" for the editor's choices only). */
export const GET = route({ access: "user" }, ({ user, params }) =>
  getDrive(params.slug ?? "", user, params.id ?? "")
)

/** Changes a drive; a stale save is refused. */
export const PUT = route(
  { access: "user", body: driveSchema },
  ({ user, params, body }) =>
    saveDrive(params.slug ?? "", user, params.id ?? "", body)
)

/** Deletes a drive nobody applied to: a protected action. */
export const DELETE = route(
  { access: "user", stepUp: true },
  ({ user, params }) => deleteDrive(params.slug ?? "", user, params.id ?? "")
)
