import { z } from "zod"

import { route } from "@/lib/api/route"
import { deletePost, hidePost } from "@/features/alumni/posts"

/** The office hides a post, or shows it again. */
export const PATCH = route(
  { access: "user", body: z.object({ hidden: z.boolean() }) },
  ({ user, params, body }) =>
    hidePost(params.slug ?? "", user, params.id ?? "", body.hidden)
)

/** Its poster, or the office, deletes a post. */
export const DELETE = route({ access: "user" }, ({ user, params }) =>
  deletePost(params.slug ?? "", user, params.id ?? "")
)
