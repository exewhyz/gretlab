import { route } from "@/lib/api/route"
import { approveMonth } from "@/features/payroll/runs"

/** Approves a prepared month (someone else's), which locks it (a protected action). */
export const POST = route(
  { access: "user", stepUp: true },
  ({ user, params }) => approveMonth(params.slug ?? "", user, params.id ?? "")
)
