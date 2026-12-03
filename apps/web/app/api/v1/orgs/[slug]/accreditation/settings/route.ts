import { route } from "@/lib/api/route"
import { accreditationSettingsSchema } from "@/features/accreditation/schemas"
import {
  accreditationSettings,
  saveAccreditationSettings,
} from "@/features/accreditation/server"

/** The institution's own state. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  accreditationSettings(params.slug ?? "", user)
)

/** Sets the institution's own state. */
export const PUT = route(
  { access: "user", body: accreditationSettingsSchema },
  ({ user, params, body }) =>
    saveAccreditationSettings(params.slug ?? "", user, body)
)
