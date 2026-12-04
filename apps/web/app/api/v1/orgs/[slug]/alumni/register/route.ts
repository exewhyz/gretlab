import { z } from "zod"

import { route, ApiError } from "@/lib/api/route"
import { readPage } from "@/lib/api/paging"
import { addAlumnusSchema } from "@/features/alumni/schemas"
import { alumniCsv } from "@/features/alumni/figures"
import { addAlumnus, alumniRegister } from "@/features/alumni/server"

const filters = z.object({
  year: z.coerce.number().int().min(1900).max(3000).optional(),
  branch: z.string().max(120).optional(),
})

/** The alumni register for the office (?page, ?q, ?year, ?branch); ?format=csv for all of it. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    if (query.get("format") === "csv") {
      const { filename, body } = await alumniCsv(params.slug ?? "", user)
      return new Response(body, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "private, no-store",
        },
      })
    }
    const f = filters.safeParse({
      year: query.get("year") || undefined,
      branch: query.get("branch") || undefined,
    })
    if (!f.success)
      throw new ApiError(
        400,
        "invalid_query",
        "A year or branch that isn't one."
      )
    const page = readPage(query)
    return alumniRegister(params.slug ?? "", user, {
      page: page.page ?? 1,
      q: page.q,
      ...f.data,
    })
  }
)

/** Adds one alumnus. */
export const POST = route(
  { access: "user", body: addAlumnusSchema },
  ({ user, params, body }) => addAlumnus(params.slug ?? "", user, body)
)
