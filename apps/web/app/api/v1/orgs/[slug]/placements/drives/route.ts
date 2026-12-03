import { route } from "@/lib/api/route"
import { listDrives, saveDrive } from "@/features/placements/server"
import { driveSchema } from "@/features/placements/schemas"

/** The drives, newest first. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  listDrives(params.slug ?? "", user)
)

/** Adds a drive (a draft until opened). */
export const POST = route(
  { access: "user", body: driveSchema },
  ({ user, params, body }) => saveDrive(params.slug ?? "", user, null, body)
)
