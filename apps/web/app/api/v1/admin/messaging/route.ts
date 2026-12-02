import { route } from "@/lib/api/route"
import {
  adminMessaging,
  adminMessagingSchema,
  saveAdminMessaging,
} from "@/features/messaging/settings"

/** GretLab's text message account, its settings and this month's use. */
export const GET = route({ access: "platform.messaging.manage" }, () =>
  adminMessaging()
)

/** Saves them: a protected action. */
export const PUT = route(
  {
    access: "platform.messaging.manage",
    body: adminMessagingSchema,
    stepUp: true,
  },
  ({ user, body }) => saveAdminMessaging(user, body)
)
