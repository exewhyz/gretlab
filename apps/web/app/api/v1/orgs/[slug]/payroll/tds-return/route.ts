import { ApiError, route } from "@/lib/api/route"
import { tdsReturnCsv, tdsReturnSchema } from "@/features/payroll/tds-return"

/** A quarter's 24Q data as CSV (?fy, ?quarter, ?part=deductees|salary): Annexure I or II. */
export const GET = route(
  { access: "user" },
  async ({ user, params, query }) => {
    const parsed = tdsReturnSchema.safeParse(Object.fromEntries(query))
    if (!parsed.success)
      throw new ApiError(
        400,
        "bad_query",
        "Give a financial year, a quarter and a part."
      )
    const { filename, body } = await tdsReturnCsv(
      params.slug ?? "",
      user,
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
