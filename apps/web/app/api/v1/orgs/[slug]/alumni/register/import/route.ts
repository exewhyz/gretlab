import { route } from "@/lib/api/route"
import { importAlumniSchema } from "@/features/alumni/schemas"
import { importAlumni } from "@/features/alumni/server"

/** Adds alumni from a pasted list (email, name, passing year, branch), all or nothing. */
export const POST = route(
  { access: "user", body: importAlumniSchema },
  ({ user, params, body }) => importAlumni(params.slug ?? "", user, body.text)
)
