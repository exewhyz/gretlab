import { z } from "zod"

import { route, ApiError } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { alumniDirectory } from "@/features/alumni/directory"

const filters = z.object({
  year: z.coerce.number().int().min(1900).max(3000).optional(),
  branch: z.string().max(120).optional(),
})

/** The alumni directory (?page, ?q, ?year, ?branch): listed alumni, or everyone for the office. */
export const GET = route({ access: "user" }, ({ user, params, query }) => {
  const f = filters.safeParse({
    year: query.get("year") || undefined,
    branch: query.get("branch") || undefined,
  })
  if (!f.success)
    throw new ApiError(400, "invalid_query", "A year or branch that isn't one.")
  const page = readPage(query)
  return alumniDirectory(params.slug ?? "", user, {
    page: page.page ?? 1,
    q: page.q,
    ...f.data,
  })
})
