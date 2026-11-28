import { route } from "@/lib/api/route"
import {
  channelsSchema,
  myMessaging,
  removeNumber,
  setChannels,
} from "@/features/messaging/numbers"

/** Your number for SMS and WhatsApp and the channels you opted in to. */
export const GET = route({ access: "user" }, ({ user }) => myMessaging(user))

/** Opts in or out of SMS and WhatsApp. */
export const PUT = route(
  { access: "user", body: channelsSchema },
  ({ user, body }) => setChannels(user, body)
)

/** Removes your number. */
export const DELETE = route({ access: "user" }, ({ user }) =>
  removeNumber(user)
)
