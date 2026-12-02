import type { Metadata } from "next"

import { AdminMessaging } from "@/features/messaging/components/admin-messaging"

export const metadata: Metadata = { title: "Messaging" }

export default function Page() {
  return <AdminMessaging />
}
