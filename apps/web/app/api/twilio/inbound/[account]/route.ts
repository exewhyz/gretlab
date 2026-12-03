import type { NextRequest } from "next/server"

import { inboundMessage } from "@/features/messaging/webhooks"

/** Messages people send back (STOP turns their texts off). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ account: string }> }
) {
  return inboundMessage(request, (await params).account)
}
