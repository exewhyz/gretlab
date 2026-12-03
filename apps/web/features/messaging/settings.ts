import {
  getDb,
  messageNumbers,
  messageOutbox,
  organizations,
  sql,
  type User,
} from "@workspace/db"
import {
  allowanceLeft,
  composeSms,
  DEFAULT_MESSAGE_TEMPLATES,
  MESSAGING_EVENTS,
  messageTemplatesSchema,
  readPlanFeatures,
  NOTIFICATION_EVENTS,
  templateFor,
  type EventDefinition,
  type MessageTemplate,
} from "@workspace/judge"
import { z } from "zod"

import { writeEntry } from "@/features/audit/server"
import { usageOf } from "@/features/billing/limits"
import {
  canFor,
  orgContext,
  writeAudit,
  type OrgContext,
} from "@/features/orgs/server"
import { getSettings, updateSettings } from "@/features/settings/server"
import { ApiError, notFound } from "@/lib/api/route"
import { seal, unseal } from "@/lib/sealed"

import { platformAccount, sendTwilio, type TwilioAccount } from "./twilio"

/*
 * Which Twilio account sends an organization's messages, and in what words. GretLab's account
 * (the server's environment, switched on and worded on Dashboard › Messaging) has a monthly
 * allowance of students × messaging.per_student; an organization's own (Manage › Settings ›
 * Messaging; its token sealed, purpose "messaging", never sent back; saving is step-up) has none
 * and its own wording, registered for DLT and WhatsApp by the organization.
 */

const { and, eq, gte, ne, sql: raw } = { ...sql, sql: sql.sql }

const SEAL = "messaging"
type Organization = typeof organizations.$inferSelect
type Stored = Organization["messaging"]

export type Sender =
  | {
      account: "platform"
      twilio: TwilioAccount
      templates: Record<string, MessageTemplate>
    }
  | {
      account: "org"
      twilio: TwilioAccount
      templates: Record<string, MessageTemplate>
    }

/** Whose account sends an organization's messages, or null when none can. */
export async function senderFor(
  org: Pick<Organization, "messaging" | "planFeatures">
): Promise<Sender | null> {
  const stored = org.messaging ?? {}
  if (stored.mode === "own" && stored.own) {
    const authToken = unseal(SEAL, stored.own.authToken)
    if (!authToken) return null
    return {
      account: "org",
      twilio: {
        sid: stored.own.sid,
        authToken,
        smsFrom: stored.own.smsFrom,
        whatsappFrom: stored.own.whatsappFrom,
      },
      templates: stored.templates ?? {},
    }
  }
  if (stored.mode === "platform") {
    const twilio = platformAccount()
    const settings = await getSettings()
    if (!twilio || !settings["messaging.enabled"] || !planAllows(org))
      return null
    return {
      account: "platform",
      twilio,
      templates: settings["messaging.templates"],
    }
  }
  return null
}

/**
 * Whether the plan includes GretLab's text messages: organizations without plan limits
 * (planFeatures null) have everything, as with every feature.
 */
export function planAllows(org: Pick<Organization, "planFeatures">) {
  const features = readPlanFeatures(org.planFeatures)
  return features === null || features.includes("messages")
}

/** The first moment of this month (UTC), when the allowance starts again. */
export const monthStart = () => {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

/** An organization's use of GretLab's account this month, and what it may send. */
export async function allowanceOf(orgId: string) {
  const [settings, students, [used]] = await Promise.all([
    getSettings(),
    usageOf(orgId).then((u) => u.students),
    getDb()
      .select({
        units: raw<number>`coalesce(sum(${messageOutbox.units}), 0)::int`,
      })
      .from(messageOutbox)
      .where(
        and(
          eq(messageOutbox.orgId, orgId),
          eq(messageOutbox.account, "platform"),
          ne(messageOutbox.status, "skipped"),
          ne(messageOutbox.status, "failed"),
          gte(messageOutbox.createdAt, monthStart())
        )
      ),
  ])
  const perStudent = settings["messaging.per_student"]
  const usedUnits = used?.units ?? 0
  return {
    students,
    perStudent,
    allowance: students * perStudent,
    used: usedUnits,
    left: allowanceLeft({ students, perStudent, used: usedUnits }),
  }
}

/** Events that can go by text, with their labels, for the wording forms. */
const events = () =>
  MESSAGING_EVENTS.map((e) => ({
    key: e,
    label: (NOTIFICATION_EVENTS[e] as EventDefinition).label,
    description: (NOTIFICATION_EVENTS[e] as EventDefinition).description,
  }))

/* ---------- an organization's ---------- */

function needSettings(ctx: OrgContext) {
  if (!canFor(ctx, "org.settings.manage", []))
    throw new ApiError(
      403,
      "forbidden",
      "Changing settings isn't part of your role."
    )
}

/** Manage › Settings › Messaging. */
export async function orgMessaging(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  needSettings(ctx)
  const stored: Stored = ctx.org.messaging ?? {}
  const settings = await getSettings()
  const site = process.env.NEXTAUTH_URL ?? ""
  return {
    mode: stored.mode ?? "off",
    /** GretLab's account can be chosen here. */
    platform: {
      available: platformAccount() !== null && settings["messaging.enabled"],
      /** Set up, but not in the organization's plan. */
      inPlan: planAllows(ctx.org),
    },
    own: stored.own
      ? {
          sid: stored.own.sid,
          smsFrom: stored.own.smsFrom,
          whatsappFrom: stored.own.whatsappFrom,
          hasToken: Boolean(stored.own.authToken),
        }
      : null,
    templates: Object.fromEntries(
      MESSAGING_EVENTS.map((e) => [e, templateFor(stored.templates, e)])
    ) as Record<string, MessageTemplate>,
    events: events(),
    usage: await allowanceOf(ctx.org.id),
    /** What to give Twilio for the organization's own account. */
    webhooks: {
      status: `${site}/api/twilio/status/${ctx.org.slug}`,
      inbound: `${site}/api/twilio/inbound/${ctx.org.slug}`,
    },
  }
}

export const orgMessagingSchema = z.object({
  mode: z.enum(["off", "platform", "own"]),
  own: z
    .object({
      sid: z
        .string()
        .trim()
        .regex(
          /^AC[0-9a-zA-Z]{32}$/,
          "An Account SID starts AC and has 32 more letters and digits."
        ),
      /** Empty keeps the saved token. */
      authToken: z.string().trim().max(100).default(""),
      smsFrom: z
        .string()
        .trim()
        .regex(
          /^(\+[1-9][0-9]{7,14}|MG[0-9a-zA-Z]{32}|[A-Za-z0-9]{3,11})$/,
          "A number (+…), a Messaging Service SID (MG…) or a sender ID."
        ),
      whatsappFrom: z
        .string()
        .trim()
        .regex(
          /^((whatsapp:)?\+[1-9][0-9]{7,14})?$/,
          "A WhatsApp number, like +14155238886."
        )
        .default(""),
    })
    .nullable()
    .default(null),
  templates: messageTemplatesSchema.default({}),
})

/** Saves the organization's choice (a protected action). */
export async function saveOrgMessaging(
  slug: string,
  user: User,
  input: z.infer<typeof orgMessagingSchema>
) {
  const ctx = await orgContext(slug, user)
  needSettings(ctx)
  const before: Stored = ctx.org.messaging ?? {}
  if (input.mode === "platform") {
    const settings = await getSettings()
    if (!platformAccount() || !settings["messaging.enabled"])
      throw new ApiError(
        409,
        "platform_off",
        "GretLab's text messages aren't available here. Use your own Twilio account."
      )
    if (!planAllows(ctx.org))
      throw new ApiError(
        403,
        "not_in_plan",
        "Text messages from GretLab's account aren't in your plan. Add them under Plan and billing, or use your own Twilio account."
      )
  }
  let own = before.own
  if (input.own) {
    const token =
      input.own.authToken ||
      (before.own?.sid === input.own.sid ? before.own.authToken : "")
    if (!token)
      throw new ApiError(400, "no_token", "Enter the account's auth token.")
    own = {
      sid: input.own.sid,
      authToken: input.own.authToken ? seal(SEAL, input.own.authToken) : token,
      smsFrom: input.own.smsFrom,
      whatsappFrom: input.own.whatsappFrom.replace(/^whatsapp:/, ""),
    }
  }
  if (input.mode === "own" && !own)
    throw new ApiError(400, "no_account", "Enter your Twilio account first.")
  // Wording that's the default isn't stored, so a later change of default reaches it.
  const templates = Object.fromEntries(
    Object.entries(input.templates).filter(
      ([e, t]) =>
        t.sms !== DEFAULT_MESSAGE_TEMPLATES[e]?.sms || t.contentSid !== ""
    )
  )
  await getDb()
    .update(organizations)
    .set({ messaging: { mode: input.mode, own, templates } })
    .where(eq(organizations.id, ctx.org.id))
  await writeAudit(
    ctx,
    "org.messaging",
    `Text messages: ${input.mode === "off" ? "off" : input.mode === "platform" ? "GretLab's account" : "the organization's own Twilio account"}`,
    {
      changes: [
        ...(before.mode !== input.mode
          ? [{ field: "Sent from", from: before.mode ?? "off", to: input.mode }]
          : []),
        ...(input.own?.authToken
          ? [{ field: "Twilio auth token", from: "", to: "changed" }]
          : []),
        ...(before.own?.sid !== own?.sid
          ? [
              {
                field: "Twilio account",
                from: before.own?.sid ?? "",
                to: own?.sid ?? "",
              },
            ]
          : []),
      ],
    }
  )
  return orgMessaging(slug, user)
}

export const testSchema = z.object({ channel: z.enum(["sms", "whatsapp"]) })

/** Sends a test to the person's own verified number from the organization's sender. */
export async function testMessage(
  slug: string,
  user: User,
  input: z.infer<typeof testSchema>
) {
  const ctx = await orgContext(slug, user)
  needSettings(ctx)
  const sender = await senderFor(ctx.org)
  if (!sender)
    throw new ApiError(409, "off", "Choose how text messages are sent first.")
  const [mine] = await getDb()
    .select()
    .from(messageNumbers)
    .where(eq(messageNumbers.userId, user.id))
  const to = mine?.verifiedAt ? unseal("phone", mine.phone) : null
  if (!to)
    throw new ApiError(
      409,
      "no_number",
      "Add and confirm your own number under Notification settings first."
    )
  const template =
    Object.values(sender.templates).find((t) => t.contentSid) ?? null
  if (input.channel === "whatsapp" && !template)
    throw new ApiError(
      409,
      "no_template",
      "Add a WhatsApp template's Content SID to one of the messages first."
    )
  const sent = await sendTwilio(
    sender.twilio,
    input.channel === "sms"
      ? {
          channel: "sms",
          to,
          body: composeSms(
            "{{org}}: a test message from GretLab. Text messages work.",
            { org: ctx.org.name }
          ),
        }
      : {
          channel: "whatsapp",
          to,
          contentSid: template!.contentSid,
          variables: {
            1: ctx.org.name,
            2: "A test message from GretLab",
            3: "",
            4: "",
          },
        }
  )
  if (!sent.ok)
    throw new ApiError(
      502,
      "send_failed",
      `Twilio refused it: ${sent.message}${sent.code ? ` (error ${sent.code})` : ""}`
    )
  await writeAudit(
    ctx,
    "org.messaging",
    `Sent a test ${input.channel === "sms" ? "SMS" : "WhatsApp message"}`
  )
  return { sent: true, sid: sent.sid }
}

/* ---------- the platform's ---------- */

/** Dashboard › Messaging: GretLab's account, its settings, and this month's use by organization. */
export async function adminMessaging() {
  const [settings, rows] = await Promise.all([
    getSettings(),
    getDb()
      .select({
        orgId: messageOutbox.orgId,
        name: organizations.name,
        slug: organizations.slug,
        sms: raw<number>`count(*) filter (where ${messageOutbox.channel} = 'sms')::int`,
        whatsapp: raw<number>`count(*) filter (where ${messageOutbox.channel} = 'whatsapp')::int`,
        units: raw<number>`coalesce(sum(${messageOutbox.units}), 0)::int`,
        failed: raw<number>`count(*) filter (where ${messageOutbox.status} = 'failed')::int`,
        skipped: raw<number>`count(*) filter (where ${messageOutbox.status} = 'skipped')::int`,
      })
      .from(messageOutbox)
      .innerJoin(organizations, eq(organizations.id, messageOutbox.orgId))
      .where(
        and(
          eq(messageOutbox.account, "platform"),
          gte(messageOutbox.createdAt, monthStart())
        )
      )
      .groupBy(messageOutbox.orgId, organizations.name, organizations.slug)
      .orderBy(raw`4 desc`),
  ])
  const account = platformAccount()
  return {
    account: account
      ? {
          sid: `${account.sid.slice(0, 6)}…${account.sid.slice(-4)}`,
          smsFrom: account.smsFrom,
          whatsapp: Boolean(account.whatsappFrom),
        }
      : null,
    enabled: settings["messaging.enabled"],
    perStudent: settings["messaging.per_student"],
    templates: Object.fromEntries(
      MESSAGING_EVENTS.map((e) => [
        e,
        templateFor(settings["messaging.templates"], e),
      ])
    ) as Record<string, MessageTemplate>,
    events: events(),
    usage: rows,
    webhooks: {
      status: `${process.env.NEXTAUTH_URL ?? ""}/api/twilio/status/platform`,
      inbound: `${process.env.NEXTAUTH_URL ?? ""}/api/twilio/inbound/platform`,
    },
  }
}

export const adminMessagingSchema = z.object({
  enabled: z.boolean(),
  perStudent: z.number().int().min(0).max(100),
  templates: messageTemplatesSchema,
})

/** Saves GretLab's account settings (a protected action), on the platform's activity log. */
export async function saveAdminMessaging(
  user: User,
  input: z.infer<typeof adminMessagingSchema>
) {
  if (input.enabled && !platformAccount())
    throw new ApiError(
      409,
      "not_configured",
      "Set GretLab's Twilio account in the server's environment first."
    )
  const before = await getSettings()
  await updateSettings({
    "messaging.enabled": input.enabled,
    "messaging.per_student": input.perStudent,
    "messaging.templates": input.templates,
  })
  await writeEntry(getDb(), {
    orgId: null,
    actor: { id: user.id, name: user.name, email: user.email },
    action: "platform.messaging",
    summary: `Text messages from GretLab's account: ${input.enabled ? "on" : "off"}, ${input.perStudent} a student a month`,
    detail: {
      changes: [
        ...(before["messaging.enabled"] !== input.enabled
          ? [
              {
                field: "On",
                from: before["messaging.enabled"],
                to: input.enabled,
              },
            ]
          : []),
        ...(before["messaging.per_student"] !== input.perStudent
          ? [
              {
                field: "Messages per student a month",
                from: before["messaging.per_student"],
                to: input.perStudent,
              },
            ]
          : []),
      ],
    },
  })
  return adminMessaging()
}

/** An organization by its address, for webhooks (null when it has no own account). */
export async function ownAccountBySlug(
  slug: string
): Promise<TwilioAccount | null> {
  const [org] = await getDb()
    .select({ messaging: organizations.messaging })
    .from(organizations)
    .where(eq(organizations.slug, slug))
  if (!org) throw notFound("Not found")
  const own = org.messaging?.own
  const authToken = own ? unseal(SEAL, own.authToken) : null
  return own && authToken
    ? {
        sid: own.sid,
        authToken,
        smsFrom: own.smsFrom,
        whatsappFrom: own.whatsappFrom,
      }
    : null
}
