import { route } from "@/lib/api/route"
import { payslipPdf } from "@/features/payroll/outputs"

/** A payslip as a PDF: your own ("me", approved months), or anyone's for the payroll office. */
export const GET = route({ access: "user" }, async ({ user, params }) => {
  const { filename, bytes } = await payslipPdf(
    params.slug ?? "",
    user,
    params.id ?? "",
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
