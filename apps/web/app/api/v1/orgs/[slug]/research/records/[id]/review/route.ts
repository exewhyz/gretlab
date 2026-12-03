import { route } from "@/lib/api/route"
import { reviewSchema } from "@/features/research/schemas"
import { reviewOutput } from "@/features/research/review"

/** The research cell verifies a record, or returns it with a note. */
export const POST = route(
  { access: "user", body: reviewSchema },
  ({ user, params, body }) =>
    reviewOutput(params.slug ?? "", user, params.id ?? "", body)
)
