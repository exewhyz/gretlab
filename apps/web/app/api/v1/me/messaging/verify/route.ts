import { route } from "@/lib/api/route"
import { codeSchema, confirmVerification } from "@/features/messaging/numbers"

/** Confirms the code: the number becomes yours for text messages. */
export const POST = route(
  { access: "user", body: codeSchema },
  ({ user, body }) => confirmVerification(user, body)
)
