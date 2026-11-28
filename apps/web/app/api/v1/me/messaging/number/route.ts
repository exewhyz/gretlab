import { route } from "@/lib/api/route"
import { numberSchema, startVerification } from "@/features/messaging/numbers"

/** Texts a code to confirm a mobile number. */
export const POST = route(
  { access: "user", body: numberSchema },
  ({ user, body }) => startVerification(user, body)
)
