import type { NextRequest } from "next/server"

import { statusCallback } from "@/features/messaging/webhooks"

/** Twilio's delivery reports for GretLab's account ("platform") or an organization's own. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ account: string }> }
) {
  return statusCallback(request, (await params).account)
}
