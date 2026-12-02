import { route } from "@/lib/api/route"
import {
  orgMessaging,
  orgMessagingSchema,
  saveOrgMessaging,
} from "@/features/messaging/settings"

/** How the organization's text messages are sent, and in what words. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  orgMessaging(params.slug ?? "", user)
)

/** Saves it: a protected action (it can carry Twilio keys). */
export const PUT = route(
  { access: "user", body: orgMessagingSchema, stepUp: true },
  ({ user, params, body }) => saveOrgMessaging(params.slug ?? "", user, body)
)
