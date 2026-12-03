import { getDb, messageNumbers, sql } from "@workspace/db"
import { checkTwilioSignature } from "@workspace/judge/twilio"
import { NextResponse, type NextRequest } from "next/server"

import { optOut, recordStatus } from "./outbox"
import { phoneHash } from "./numbers"
import { ownAccountBySlug } from "./settings"
import { platformAccount } from "./twilio"
import { normalizePhone } from "@workspace/judge"

/*
 * Twilio's callbacks: delivery reports and incoming messages (STOP). Plain handlers (Twilio
 * posts from its own site), each checked against X-Twilio-Signature with the token of the
 * account it names: "platform" (GretLab's) or an organization's address (its own account).
 * The URL signed is the one GretLab gave Twilio, on NEXTAUTH_URL.
 */

const { eq } = sql

/** Words Twilio and WhatsApp treat as unsubscribing. */
const STOP_WORDS = new Set([
  "STOP",
  "STOPALL",
  "UNSUBSCRIBE",
  "CANCEL",
  "END",
  "QUIT",
])

async function verified(
  request: NextRequest,
  kind: "status" | "inbound",
  account: string
) {
  const form = Object.fromEntries(
    new URLSearchParams(await request.text())
  ) as Record<string, string>
  const token =
    account === "platform"
      ? (platformAccount()?.authToken ?? null)
      : ((await ownAccountBySlug(account).catch(() => null))?.authToken ?? null)
  const url = `${process.env.NEXTAUTH_URL ?? ""}/api/twilio/${kind}/${account}`
  const ok =
    token &&
    checkTwilioSignature(
      token,
      url,
      form,
      request.headers.get("x-twilio-signature") ?? ""
    )
  return ok ? form : null
}

const refused = () =>
  NextResponse.json({ error: "bad_signature" }, { status: 403 })

export async function statusCallback(request: NextRequest, account: string) {
  const form = await verified(request, "status", account)
  if (!form) return refused()
  if (form.MessageSid && form.MessageStatus)
    await recordStatus({
      account: account === "platform" ? "platform" : "org",
      orgSlug: account === "platform" ? null : account,
      sid: form.MessageSid,
      status: form.MessageStatus,
      errorCode: form.ErrorCode ? Number(form.ErrorCode) : null,
    })
  return new NextResponse(null, { status: 204 })
}

export async function inboundMessage(request: NextRequest, account: string) {
  const form = await verified(request, "inbound", account)
  if (!form) return refused()
  const from = form.From ?? ""
  const channel = from.startsWith("whatsapp:") ? "whatsapp" : "sms"
  const e164 = normalizePhone(from.replace(/^whatsapp:/, ""))
  if (e164 && STOP_WORDS.has((form.Body ?? "").trim().toUpperCase())) {
    const people = await getDb()
      .select({ userId: messageNumbers.userId })
      .from(messageNumbers)
      .where(eq(messageNumbers.phoneHash, phoneHash(e164)))
    for (const p of people) await optOut(p.userId, channel)
  }
  // An empty reply: GretLab doesn't answer messages.
  return new NextResponse("<Response/>", {
    status: 200,
    headers: { "content-type": "text/xml" },
  })
}
