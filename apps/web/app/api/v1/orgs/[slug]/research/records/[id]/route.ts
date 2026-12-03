import { route } from "@/lib/api/route"
import { outputSchema } from "@/features/research/schemas"
import { deleteOutput, saveOutput } from "@/features/research/server"

/** Changes a research record (a teacher's change to a verified one sends it back). */
export const PUT = route(
  { access: "user", body: outputSchema },
  ({ user, params, body }) =>
    saveOutput(params.slug ?? "", user, params.id ?? "", body)
)

/** Deletes a research record. */
export const DELETE = route({ access: "user" }, ({ user, params }) =>
  deleteOutput(params.slug ?? "", user, params.id ?? "")
)
