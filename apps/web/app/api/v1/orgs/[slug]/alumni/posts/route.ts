import { z } from "zod"

import { route, ApiError } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { createPost, listPosts } from "@/features/alumni/posts"
import { alumniPostSchema } from "@/features/alumni/schemas"

const kind = z.enum(["notice", "event", "job"]).optional()

/** Alumni posts, newest first (?kind, ?page). */
export const GET = route({ access: "user" }, ({ user, params, query }) => {
  const k = kind.safeParse(query.get("kind") || undefined)
  if (!k.success)
    throw new ApiError(400, "invalid_query", "A kind that isn't one.")
  return listPosts(params.slug ?? "", user, {
    page: readPage(query).page ?? 1,
    kind: k.data,
  })
})

/** A notice or event (the alumni office), or a job (alumni or the office). */
export const POST = route(
  { access: "user", body: alumniPostSchema },
  ({ user, params, body }) => createPost(params.slug ?? "", user, body)
)
