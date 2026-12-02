import { route } from "@/lib/api/route"
import { testMessage, testSchema } from "@/features/messaging/settings"

/** Sends a test to your own confirmed number. */
export const POST = route(
  { access: "user", body: testSchema },
  ({ user, params, body }) => testMessage(params.slug ?? "", user, body)
)
