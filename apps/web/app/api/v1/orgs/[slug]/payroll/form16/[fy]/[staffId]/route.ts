import { route } from "@/lib/api/route"
import { form16Pdf } from "@/features/payroll/year-end"

/** Form 16 Part B for a financial year: your own ("me"), or anyone's for whoever may see payroll. */
export const GET = route({ access: "user" }, async ({ user, params }) => {
  const { filename, bytes } = await form16Pdf(
    params.slug ?? "",
    user,
    params.fy ?? "",
    params.staffId ?? ""
  )
  return new Response(
    new Blob([bytes as BlobPart], { type: "application/pdf" }),
    {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `inline; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    }
  )
})
