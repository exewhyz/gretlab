import { route } from "@/lib/api/route"
import { bonusSchema, statutoryBonus } from "@/features/payroll/bonus"

/** Everyone's statutory bonus for a financial year; with a prepared month (runId), added there. */
export const POST = route(
  { access: "user", body: bonusSchema },
  ({ user, params, body }) => statutoryBonus(params.slug ?? "", user, body)
)
