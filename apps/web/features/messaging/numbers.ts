import { createHash, randomInt, timingSafeEqual } from "node:crypto"

import { getDb, messageNumbers, sql, type User } from "@workspace/db"
import { normalizePhone } from "@workspace/judge"
import { z } from "zod"

import { writeEntry } from "@/features/audit/server"
import { needWithinLimit } from "@/lib/api/rate-limit"
import { ApiError } from "@/lib/api/route"
import { seal, unseal } from "@/lib/sealed"

import { platformAccount, sendTwilio } from "./twilio"

/*
 * A person's own number for SMS and WhatsApp: they add it, confirm it with a 6-digit code
 * texted from GretLab's account (10 minutes, 5 tries, once a minute, 5 an hour), then opt in
 * to SMS and/or WhatsApp, which records their consent. Only they see or change it. Nobody
 * else's records (an office's phone fields) are ever messaged.
 */

const { eq } = sql

const SEAL = "phone"
const CODE_MS = 10 * 60_000
const CODE_TRIES = 5
const RESEND_MS = 60_000

export const numberSchema = z.object({
  phone: z.string().trim().min(1).max(30),
})
export const codeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/, "Enter the 6-digit code."),
})
export const channelsSchema = z.object({
  sms: z.boolean(),
  whatsapp: z.boolean(),
})

/** The SHA-256 of an E.164 number: how a STOP reply finds whose it is. */
export const phoneHash = (e164: string) =>
  createHash("sha256").update(e164).digest("hex")
const codeHash = (userId: string, code: string) =>
  createHash("sha256").update(`${userId}:${code}`).digest("hex")

async function rowOf(userId: string) {
  const [row] = await getDb()
    .select()
    .from(messageNumbers)
    .where(eq(messageNumbers.userId, userId))
  return row ?? null
}

/** "+91 98765 •••10": enough to recognise, for screens that only confirm a number. */
export const maskPhone = (e164: string) =>
  `${e164.slice(0, -5).replace(/[0-9](?=[0-9]{2})/g, "•")}${e164.slice(-5)}`

/** The person's messaging settings. */
export async function myMessaging(user: User) {
  const row = await rowOf(user.id)
  const phone = unseal(SEAL, row?.phone) ?? null
  return {
    /** Codes can be sent (GretLab's Twilio account is set up). */
    canVerify: platformAccount() !== null,
    phone: row?.verifiedAt ? phone : null,
    pending:
      row?.codeExpires && row.codeExpires > new Date()
        ? unseal(SEAL, row.pendingPhone)
        : null,
    sms: Boolean(row?.verifiedAt && row.smsOn),
    whatsapp: Boolean(row?.verifiedAt && row.whatsappOn),
    consentedAt: row?.consentedAt ?? null,
  }
}

const log = (user: User, action: string, summary: string) =>
  writeEntry(getDb(), {
    orgId: null,
    actor: { id: user.id, name: user.name, email: user.email },
    action,
    summary,
  })

/** Texts a code to a new number. */
export async function startVerification(
  user: User,
  input: z.infer<typeof numberSchema>
) {
  const account = platformAccount()
  if (!account)
    throw new ApiError(
      503,
      "not_configured",
      "Text messages aren't set up on this site yet."
    )
  const e164 = normalizePhone(input.phone)
  if (!e164)
    throw new ApiError(
      400,
      "bad_phone",
      "That isn't a mobile number. Use digits, like +91 98765 43210."
    )
  const row = await rowOf(user.id)
  if (row?.codeSentAt && Date.now() - row.codeSentAt.getTime() < RESEND_MS)
    throw new ApiError(
      429,
      "too_soon",
      "A code was just sent. Wait a minute before asking for another."
    )
  await needWithinLimit("phone_code", user.id)
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const sent = await sendTwilio(account, {
    channel: "sms",
    to: e164,
    body: `Your GretLab code is ${code}. It expires in 10 minutes. If you didn't ask for it, ignore this message.`,
  })
  if (!sent.ok)
    throw new ApiError(
      sent.status && sent.status < 500 && sent.status !== 429 ? 400 : 502,
      "send_failed",
      sent.code === 21211 || sent.code === 21614
        ? "That number can't receive text messages."
        : "The code couldn't be sent. Try again in a few minutes."
    )
  const values = {
    pendingPhone: seal(SEAL, e164),
    codeHash: codeHash(user.id, code),
    codeExpires: new Date(Date.now() + CODE_MS),
    codeTries: 0,
    codeSentAt: new Date(),
    updatedAt: new Date(),
  }
  await getDb()
    .insert(messageNumbers)
    .values({ userId: user.id, ...values })
    .onConflictDoUpdate({ target: messageNumbers.userId, set: values })
  return { sentTo: e164 }
}

/** Confirms the code: the pending number becomes the person's number. */
export async function confirmVerification(
  user: User,
  input: z.infer<typeof codeSchema>
) {
  const row = await rowOf(user.id)
  const pending = unseal(SEAL, row?.pendingPhone)
  if (
    !row ||
    !pending ||
    !row.codeHash ||
    !row.codeExpires ||
    row.codeExpires < new Date()
  )
    throw new ApiError(
      400,
      "no_code",
      "That code has expired. Ask for a new one."
    )
  if (row.codeTries >= CODE_TRIES)
    throw new ApiError(
      429,
      "too_many_tries",
      "Too many wrong codes. Ask for a new one."
    )
  const given = Buffer.from(codeHash(user.id, input.code))
  const right = Buffer.from(row.codeHash)
  if (given.length !== right.length || !timingSafeEqual(given, right)) {
    await getDb()
      .update(messageNumbers)
      .set({ codeTries: row.codeTries + 1 })
      .where(eq(messageNumbers.userId, user.id))
    throw new ApiError(400, "wrong_code", "That code isn't right.")
  }
  const changed = unseal(SEAL, row.phone) !== pending
  await getDb()
    .update(messageNumbers)
    .set({
      phone: seal(SEAL, pending),
      phoneHash: phoneHash(pending),
      verifiedAt: new Date(),
      // A new number starts with nothing switched on: consent is per number.
      ...(changed
        ? { smsOn: false, whatsappOn: false, consentedAt: null }
        : {}),
      pendingPhone: null,
      codeHash: null,
      codeExpires: null,
      codeTries: 0,
      updatedAt: new Date(),
    })
    .where(eq(messageNumbers.userId, user.id))
  await log(
    user,
    "account.phone",
    `Confirmed a mobile number for text messages`
  )
  return myMessaging(user)
}

/** Opts in or out of SMS and WhatsApp on the verified number. */
export async function setChannels(
  user: User,
  input: z.infer<typeof channelsSchema>
) {
  const row = await rowOf(user.id)
  if (!row?.verifiedAt)
    throw new ApiError(409, "no_number", "Confirm your mobile number first.")
  const turningOn =
    (input.sms && !row.smsOn) || (input.whatsapp && !row.whatsappOn)
  await getDb()
    .update(messageNumbers)
    .set({
      smsOn: input.sms,
      whatsappOn: input.whatsapp,
      ...(turningOn ? { consentedAt: new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(messageNumbers.userId, user.id))
  await log(
    user,
    "account.messaging",
    `Text messages: SMS ${input.sms ? "on" : "off"}, WhatsApp ${input.whatsapp ? "on" : "off"}`
  )
  return myMessaging(user)
}

/** Removes the number and every channel. */
export async function removeNumber(user: User) {
  await getDb().delete(messageNumbers).where(eq(messageNumbers.userId, user.id))
  await log(
    user,
    "account.phone",
    "Removed their mobile number for text messages"
  )
}
