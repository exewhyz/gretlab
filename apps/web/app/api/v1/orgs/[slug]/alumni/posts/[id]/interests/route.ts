import { route } from "@/lib/api/route"
import { interestsIn } from "@/features/alumni/posts"

/** Who's interested in a post: for its poster and the office. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  interestsIn(params.slug ?? "", user, params.id ?? "")
)
