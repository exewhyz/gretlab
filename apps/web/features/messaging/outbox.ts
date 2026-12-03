import {
  getDb,
  messageNumbers,
  messageOutbox,
  organizations,
  sql,
  users,
} from "@workspace/db"
import {
  composeSms,
  messageFailure,
  messagingFor,
  OUTBOX_RETRY_SECONDS,
  readPreferences,
  smsSegments,
  templateFor,
  type EventPolicy,
  type MessageChannel,
  type NotificationEvent,
} from "@workspace/judge"

import { unseal } from "@/lib/sealed"

import { allowanceOf, monthStart, senderFor, type Sender } from "./settings"
import { sendTwilio } from "./twilio"

/*
 * SMS and WhatsApp, as the email outbox: messages are written in the notification's
 * transaction (`queueMessages`), sent right after the response and by the cron
 * (`drainMessages`), retried on Twilio's temporary failures (OUTBOX_RETRY_SECONDS), and given
 * up on when permanent. A STOP (21610) turns that person's channel off. On GretLab's account,
 * what goes past the month's allowance is stored as skipped, never sent.
 */

const { and, eq, inArray, lte, or, sql: raw } = { ...sql, sql: sql.sql }

type Db = ReturnType<typeof getDb>
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

export interface MessagePlan {
  orgId: string
  orgName: string
  sender: Sender
  /** Units left this month on GretLab's account (null: no allowance). */
  left: number | null
}

/** What sending for an organization needs, looked up before the notification's transaction. */
export async function planFor(orgId: string): Promise<MessagePlan | null> {
  const [org] = await getDb()
    .select({
      name: organizations.name,
      messaging: organizations.messaging,
      planFeatures: organizations.planFeatures,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
  if (!org) return null
  const sender = await senderFor(org)
  if (!sender) return null
  const left =
    sender.account === "platform" ? (await allowanceOf(orgId)).left : null
  return { orgId, orgName: org.name, sender, left }
}

/**
 * Queues the SMS and WhatsApp messages an event gives these people, in the caller's
 * transaction. `messages[i]` is people[i]'s (or one message for all). Returns how many
 * were queued, and whether any were skipped for the allowance.
 */
export async function queueMessages(
  tx: Tx,
  args: {
    plan: MessagePlan
    kind: string
    event: NotificationEvent
    policy: EventPolicy
    people: string[]
    messages: { title: string; body: string; href: string | null }[]
  }
) {
  const { plan, policy, event } = args
  const out = { sms: 0, whatsapp: 0, skipped: 0 }
  if (!policy.sms && !policy.whatsapp) return out
  const numbers = await tx
    .select({
      userId: messageNumbers.userId,
      phone: messageNumbers.phone,
      sms: messageNumbers.smsOn,
      whatsapp: messageNumbers.whatsappOn,
      emailOn: users.emailNotifications,
      prefs: users.notificationPrefs,
    })
    .from(messageNumbers)
    .innerJoin(users, eq(users.id, messageNumbers.userId))
    .where(
      and(
        inArray(messageNumbers.userId, args.people),
        raw`${messageNumbers.verifiedAt} is not null`,
        or(eq(messageNumbers.smsOn, true), eq(messageNumbers.whatsappOn, true)),
        eq(users.disabled, false)
      )
    )
  if (numbers.length === 0) return out
  const byPerson = new Map(numbers.map((n) => [n.userId, n]))
  const template = templateFor(plan.sender.templates, event)
  const site = process.env.NEXTAUTH_URL ?? ""
  let left = plan.left
  const rows: (typeof messageOutbox.$inferInsert)[] = []
  args.people.forEach((person, i) => {
    const n = byPerson.get(person)
    if (!n?.phone) return
    const m = args.messages[args.messages.length === 1 ? 0 : i]!
    const wants = messagingFor(
      event,
      policy,
      { sms: n.sms, whatsapp: n.whatsapp },
      {
        emailOn: n.emailOn,
        events: readPreferences(n.prefs),
      }
    )
    const values = {
      org: plan.orgName,
      title: m.title,
      body: m.body,
      link: m.href ? `${site}${m.href}` : "",
    }
    const add = (
      channel: MessageChannel,
      row: Omit<
        typeof messageOutbox.$inferInsert,
        "channel" | "account" | "to" | "kind"
      >
    ) => {
      const units = row.units ?? 1
      const over = left !== null && units > left
      if (left !== null && !over) left -= units
      if (over) out.skipped++
      else out[channel]++
      rows.push({
        ...row,
        channel,
        kind: args.kind,
        account: plan.sender.account,
        // The number stays sealed as it was stored (purpose "phone").
        to: n.phone!,
        ...(over
          ? { status: "skipped" as const, error: "Past this month's allowance" }
          : {}),
      })
    }
    if (wants.sms) {
      const body = composeSms(template.sms, values)
      add("sms", {
        orgId: plan.orgId,
        userId: person,
        body,
        units: Math.max(1, smsSegments(body).segments),
      })
    }
    // A WhatsApp message a business starts needs an approved template.
    if (wants.whatsapp && template.contentSid) {
      add("whatsapp", {
        orgId: plan.orgId,
        userId: person,
        contentSid: template.contentSid,
        variables: {
          1: values.org,
          2: values.title,
          3: values.body || " ",
          4: values.link || " ",
        },
        units: 1,
      })
    }
  })
  for (let i = 0; i < rows.length; i += 1000)
    await tx.insert(messageOutbox).values(rows.slice(i, i + 1000))
  return out
}

/** Whether this organization skipped a message for its allowance before this month's latest. */
export async function skippedBefore(orgId: string) {
  const [row] = await getDb()
    .select({ n: raw<number>`count(*)::int` })
    .from(messageOutbox)
    .where(
      and(
        eq(messageOutbox.orgId, orgId),
        eq(messageOutbox.status, "skipped"),
        raw`${messageOutbox.createdAt} >= ${monthStart().toISOString()}`
      )
    )
  return row?.n ?? 0
}

const BATCH = 50
const STUCK_MS = 10 * 60_000

/** Sends what's due, within a time budget. Never throws. */
export async function drainMessages(budgetMs = 20_000) {
  const started = Date.now()
  const done = { sent: 0, failed: 0, retried: 0 }
  try {
    const db = getDb()
    const senders = new Map<string, Sender | null>()
    const slugs = new Map<string, string>()
    while (Date.now() - started < budgetMs) {
      const batch = await db.execute<{
        id: string
        org_id: string | null
        user_id: string | null
        channel: MessageChannel
        account: "platform" | "org"
        to: string
        body: string
        content_sid: string
        variables: Record<string, string>
        attempts: number
      }>(raw`
        update message_outbox set status = 'sending', attempts = attempts + 1, next_attempt_at = now()
        where id in (
          select id from message_outbox
          where (status = 'queued' and next_attempt_at <= now())
             or (status = 'sending' and next_attempt_at <= now() - make_interval(secs => ${STUCK_MS / 1000}))
          order by created_at
          limit ${BATCH}
          for update skip locked
        )
        returning id, org_id, user_id, channel, account, "to", body, content_sid, variables, attempts`)
      const rows = [...batch]
      if (rows.length === 0) break
      for (const m of rows) {
        let sender = m.org_id ? senders.get(m.org_id) : null
        if (m.org_id && !senders.has(m.org_id)) {
          const [org] = await db
            .select({
              slug: organizations.slug,
              messaging: organizations.messaging,
              planFeatures: organizations.planFeatures,
            })
            .from(organizations)
            .where(eq(organizations.id, m.org_id))
          sender = org ? await senderFor(org) : null
          senders.set(m.org_id, sender)
          if (org) slugs.set(m.org_id, org.slug)
        }
        const to = unseal("phone", m.to)
        // Sent from the account it was queued for; if that's no longer possible, it's dropped.
        if (!sender || sender.account !== m.account || !to) {
          await finish(m.id, {
            status: "failed",
            error: "No account can send it now",
          })
          done.failed++
          continue
        }
        const site = process.env.NEXTAUTH_URL ?? ""
        const result = await sendTwilio(sender.twilio, {
          channel: m.channel,
          to,
          ...(m.content_sid
            ? { contentSid: m.content_sid, variables: m.variables }
            : { body: m.body }),
          statusCallback: site
            ? `${site}/api/twilio/status/${m.account === "platform" ? "platform" : slugs.get(m.org_id!)}`
            : undefined,
        })
        if (result.ok) {
          await finish(m.id, {
            status: "sent",
            providerSid: result.sid,
            sentAt: new Date(),
          })
          done.sent++
          continue
        }
        const verdict = messageFailure(result)
        if (verdict === "retry" && m.attempts <= OUTBOX_RETRY_SECONDS.length) {
          await finish(m.id, {
            status: "queued",
            nextAttemptAt: new Date(
              Date.now() + OUTBOX_RETRY_SECONDS[m.attempts - 1]! * 1000
            ),
            errorCode: result.code,
            error: result.message.slice(0, 500),
          })
          done.retried++
          continue
        }
        await finish(m.id, {
          status: "failed",
          errorCode: result.code,
          error: result.message.slice(0, 500),
        })
        if (verdict === "opted_out" && m.user_id)
          await optOut(m.user_id, m.channel)
        done.failed++
      }
    }
  } catch (error) {
    console.error("[messaging] couldn't send:", error)
  }
  return done
}

async function finish(
  id: string,
  set: Partial<typeof messageOutbox.$inferInsert>
) {
  await getDb().update(messageOutbox).set(set).where(eq(messageOutbox.id, id))
}

/** Turns a person's channel off: they replied STOP. */
export async function optOut(userId: string, channel: MessageChannel) {
  await getDb()
    .update(messageNumbers)
    .set(
      channel === "sms"
        ? { smsOn: false, updatedAt: new Date() }
        : { whatsappOn: false, updatedAt: new Date() }
    )
    .where(eq(messageNumbers.userId, userId))
}

/** Delivery reported by Twilio: by its message SID, from the account that sent it. */
export async function recordStatus(args: {
  account: "platform" | "org"
  orgSlug: string | null
  sid: string
  status: string
  errorCode: number | null
}) {
  const db = getDb()
  const [row] = await db
    .select({
      id: messageOutbox.id,
      userId: messageOutbox.userId,
      channel: messageOutbox.channel,
      account: messageOutbox.account,
      orgId: messageOutbox.orgId,
    })
    .from(messageOutbox)
    .where(eq(messageOutbox.providerSid, args.sid))
  if (!row || row.account !== args.account) return
  if (args.orgSlug) {
    const [org] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, args.orgSlug))
    if (org?.id !== row.orgId) return
  }
  if (args.status === "delivered" || args.status === "read")
    await finish(row.id, { status: "delivered" })
  else if (args.status === "failed" || args.status === "undelivered") {
    await finish(row.id, {
      status: "failed",
      errorCode: args.errorCode,
      error: `Twilio: ${args.status}`,
    })
    if (args.errorCode === 21610 && row.userId)
      await optOut(row.userId, row.channel)
  }
}

/** Deletes old messages: what's done after 90 days (this month's still count toward the allowance). */
export async function tidyMessages() {
  await getDb()
    .delete(messageOutbox)
    .where(
      and(
        inArray(messageOutbox.status, [
          "sent",
          "delivered",
          "failed",
          "skipped",
        ]),
        lte(messageOutbox.createdAt, new Date(Date.now() - 90 * 86_400_000))
      )
    )
}
