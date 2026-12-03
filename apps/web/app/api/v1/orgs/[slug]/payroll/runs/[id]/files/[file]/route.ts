import { route, ApiError } from "@/lib/api/route"
import {
  FILES,
  payrollFile,
  type PayrollFile,
} from "@/features/payroll/outputs"

/** An approved month's file as CSV: bank, register, pf, esi, pt or tds (logged). */
export const GET = route({ access: "user" }, async ({ user, params }) => {
  const file = params.file as PayrollFile
  if (!FILES.includes(file))
    throw new ApiError(404, "not_found", "No such file.")
  const { filename, body } = await payrollFile(
    params.slug ?? "",
    user,
    params.id ?? "",
    file
  )
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  })
})
