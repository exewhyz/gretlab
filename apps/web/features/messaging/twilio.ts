import type { MessageChannel } from "@workspace/judge"

/*
 * A small Twilio client: one POST to Messages.json, form-encoded with Basic auth. No SDK, so
 * typecheck stays fast and the answer is read as plain JSON. `TWILIO_API_URL` points tests at
 * a fake. It never throws: a failure comes back with Twilio's status and error code.
 */

export interface TwilioAccount {
  /** Account SID (AC…). */
  sid: string
  authToken: string
  /** An SMS sender: a number (+1…) or a Messaging Service SID (MG…). */
  smsFrom: string
  /** A WhatsApp sender ("whatsapp:+1…"), or "" when the account has none. */
  whatsappFrom: string
}

/** GretLab's own Twilio account, from the environment; null when it isn't set up. */
export function platformAccount(): TwilioAccount | null {
  const sid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  const smsFrom = process.env.TWILIO_SMS_FROM
  if (!sid || !authToken || !smsFrom) return null
  return {
    sid,
    authToken,
    smsFrom,
    whatsappFrom: process.env.TWILIO_WHATSAPP_FROM ?? "",
  }
}

const API = () => process.env.TWILIO_API_URL || "https://api.twilio.com"

export interface OutgoingMessage {
  channel: MessageChannel
  /** E.164. */
  to: string
  /** The text (SMS, or WhatsApp inside a conversation). */
  body?: string
  /** A WhatsApp template (Content SID, HX…) and its variables. */
  contentSid?: string
  variables?: Record<string, string>
  /** Where Twilio reports delivery. */
  statusCallback?: string
}

export type SendResult =
  | { ok: true; sid: string; status: string }
  | { ok: false; status: number | null; code: number | null; message: string }

export async function sendTwilio(
  account: TwilioAccount,
  message: OutgoingMessage
): Promise<SendResult> {
  const form = new URLSearchParams()
  if (message.channel === "whatsapp") {
    if (!account.whatsappFrom)
      return {
        ok: false,
        status: 400,
        code: null,
        message: "This account has no WhatsApp sender.",
      }
    form.set(
      "From",
      account.whatsappFrom.startsWith("whatsapp:")
        ? account.whatsappFrom
        : `whatsapp:${account.whatsappFrom}`
    )
    form.set("To", `whatsapp:${message.to}`)
  } else {
    if (account.smsFrom.startsWith("MG"))
      form.set("MessagingServiceSid", account.smsFrom)
    else form.set("From", account.smsFrom)
    form.set("To", message.to)
  }
  if (message.contentSid) {
    form.set("ContentSid", message.contentSid)
    if (message.variables)
      form.set("ContentVariables", JSON.stringify(message.variables))
  } else form.set("Body", message.body ?? "")
  if (message.statusCallback) form.set("StatusCallback", message.statusCallback)
  try {
    const res = await fetch(
      `${API()}/2010-04-01/Accounts/${encodeURIComponent(account.sid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${account.sid}:${account.authToken}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: form,
        signal: AbortSignal.timeout(10_000),
      }
    )
    const json = (await res.json().catch(() => null)) as {
      sid?: string
      status?: string
      code?: number
      message?: string
    } | null
    if (res.ok && json?.sid)
      return { ok: true, sid: json.sid, status: json.status ?? "queued" }
    return {
      ok: false,
      status: res.status,
      code: json?.code ?? null,
      message: json?.message ?? `Twilio answered ${res.status}`,
    }
  } catch (error) {
    return {
      ok: false,
      status: null,
      code: null,
      message: (error as Error).message || "Twilio didn't answer",
    }
  }
}
