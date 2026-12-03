import { route } from "@/lib/api/route"
import { placementProfileSchema } from "@/features/placements/schemas"
import { myPlacements, saveMyProfile } from "@/features/placements/students"

/** A student's placements: their profile, standing, and the drives that are for them. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  myPlacements(params.slug ?? "", user)
)

/** A student saves their own placement profile. */
export const PUT = route(
  { access: "user", body: placementProfileSchema },
  ({ user, params, body }) => saveMyProfile(params.slug ?? "", user, body)
)
