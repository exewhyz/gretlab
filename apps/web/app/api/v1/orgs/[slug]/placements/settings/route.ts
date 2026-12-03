import { route } from "@/lib/api/route"
import {
  placementSettings,
  savePlacementSettings,
} from "@/features/placements/server"
import { placementSettingsSchema } from "@/features/placements/schemas"

/** The offer policy. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  placementSettings(params.slug ?? "", user)
)

/** Changes the offer policy. */
export const PUT = route(
  { access: "user", body: placementSettingsSchema },
  ({ user, params, body }) =>
    savePlacementSettings(params.slug ?? "", user, body)
)
