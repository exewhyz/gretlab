import { route } from "@/lib/api/route"
import { showInterest } from "@/features/alumni/posts"

/** A current student is interested in a job: their details go to its poster, once. */
export const POST = route({ access: "user" }, ({ user, params }) =>
  showInterest(params.slug ?? "", user, params.id ?? "")
)
