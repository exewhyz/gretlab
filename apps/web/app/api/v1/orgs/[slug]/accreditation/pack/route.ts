import { z } from "zod"

import { route } from "@/lib/api/route"
import { startPack } from "@/features/accreditation/server"

/** Starts the year's NIRF and NAAC pack (a PDF) as a background job. */
export const POST = route(
  { access: "user", body: z.object({ yearId: z.uuid() }) },
  ({ user, params, body }) => startPack(params.slug ?? "", user, body.yearId)
)
