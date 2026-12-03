import { z } from "zod"

import { route, ApiError } from "@/lib/api/route"
import {
  driveExport,
  exportQuerySchema,
  startDriveExport,
} from "@/features/placements/record"

/**
 * A drive's applicants as a CSV for the recruiter (?round, ?status; ?phone=1 adds phone
 * numbers). Every download is in the activity log.
 */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    const parsed = exportQuerySchema.safeParse(Object.fromEntries(query))
    if (!parsed.success)
      throw new ApiError(
        400,
        "invalid_query",
        "Choose everyone, a round or a status."
      )
    const { filename, body } = await driveExport(
      params.slug ?? "",
      user,
      params.id ?? "",
      parsed.data
    )
    return new Response(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    })
  }
)

const startSchema = z.object({
  round: z.number().int().min(0).max(20).optional(),
  status: exportQuerySchema.shape.status,
  phone: z.boolean().default(false),
})

/** Starts the CSV as a background job, for drives of any size; the page shows its progress. */
export const POST = route(
  { access: "user", body: startSchema },
  ({ user, params, body }) =>
    startDriveExport(params.slug ?? "", user, params.id ?? "", body)
)
