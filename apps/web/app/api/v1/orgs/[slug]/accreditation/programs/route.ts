import { route } from "@/lib/api/route"
import { programSchema } from "@/features/accreditation/schemas"
import { listPrograms, saveProgram } from "@/features/accreditation/server"

/** The programs counted for NIRF and NAAC, with their intakes per year. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  listPrograms(params.slug ?? "", user)
)

/** Counts a group as a program, or changes its level and duration. */
export const POST = route(
  { access: "user", body: programSchema },
  ({ user, params, body }) => saveProgram(params.slug ?? "", user, body)
)
