import { route } from "@/lib/api/route"
import { outputSchema } from "@/features/research/schemas"
import { myResearch, saveOutput } from "@/features/research/server"

/** A teacher's own research records. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  myResearch(params.slug ?? "", user)
)

/** Adds a research record, waiting for the research cell. */
export const POST = route(
  { access: "user", body: outputSchema },
  ({ user, params, body }) => saveOutput(params.slug ?? "", user, null, body)
)
