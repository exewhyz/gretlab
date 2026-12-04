import { route } from "@/lib/api/route"
import { myAlumniProfile, saveAlumniProfile } from "@/features/alumni/directory"
import { alumniProfileSchema } from "@/features/alumni/schemas"

/** An alumnus's own profile. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  myAlumniProfile(params.slug ?? "", user)
)

/** Saves it, and with it whether they're in the directory and contactable. */
export const PUT = route(
  { access: "user", body: alumniProfileSchema },
  ({ user, params, body }) => saveAlumniProfile(params.slug ?? "", user, body)
)
