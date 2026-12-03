"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@workspace/ui/components/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible"
import {
  RadioGroup,
  RadioGroupItem,
} from "@workspace/ui/components/radio-group"

import { Field, FormMessage, TextInput } from "@/components/form"
import { Card } from "@/features/admin/components/shell"
import type { orgMessaging } from "@/features/messaging/settings"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

import { WordingEditor, type Wording } from "./wording"

type Data = ApiResult<typeof orgMessaging>
type Mode = Data["mode"]

/** Manage › Settings › Text messages: off, GretLab's account, or the organization's own Twilio. */
export function OrgMessagingCard({ slug }: { slug: string }) {
  const key = ["org", slug, "messaging"]
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api<Data>(`/orgs/${slug}/messaging`),
    throwOnError: false,
    retry: false,
  })
  if (!data) return null
  return <Form slug={slug} data={data} queryKey={key} />
}

function Form({
  slug,
  data,
  queryKey,
}: {
  slug: string
  data: Data
  queryKey: unknown[]
}) {
  const client = useQueryClient()
  const [mode, setMode] = useState<Mode>(data.mode)
  const [own, setOwn] = useState({
    sid: data.own?.sid ?? "",
    authToken: "",
    smsFrom: data.own?.smsFrom ?? "",
    whatsappFrom: data.own?.whatsappFrom ?? "",
  })
  const [wording, setWording] = useState<Wording>(data.templates)
  const save = useMutation({
    mutationFn: () =>
      api<Data>(`/orgs/${slug}/messaging`, {
        method: "PUT",
        body: {
          mode,
          own: own.sid ? own : null,
          templates: wording,
        },
      }),
    onSuccess: (next) => {
      client.setQueryData(queryKey, next)
      setOwn({ ...own, authToken: "" })
    },
    meta: { success: "Text message settings saved.", quiet: true },
  })
  const test = useMutation({
    mutationFn: (channel: "sms" | "whatsapp") =>
      api<{ sent: boolean }>(`/orgs/${slug}/messaging/test`, {
        body: { channel },
      }),
    meta: { success: "Test sent to your number.", quiet: true },
  })
  const u = data.usage
  return (
    <Card>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
        data-testid="org-messaging"
      >
        <div>
          <h2 className="text-title-sm text-ink">Text messages</h2>
          <p className="max-w-[65ch] text-body-sm text-body">
            Students and parents who add their number and opt in can also get
            some news by SMS or WhatsApp: absences, fees, results, leave
            decisions, class notices. Which news goes by text is chosen under
            Notifications.
          </p>
        </div>
        <RadioGroup
          value={mode}
          onValueChange={(v) => setMode(v as Mode)}
          className="gap-2"
          aria-label="Send text messages"
        >
          <label className="flex items-start gap-2 text-body-sm">
            <RadioGroupItem value="off" aria-label="Off" />
            <span>
              <span className="text-ink">Off</span>
              <span className="block text-caption">
                Nothing goes by SMS or WhatsApp.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-body-sm">
            <RadioGroupItem
              value="platform"
              aria-label="GretLab's account"
              disabled={!data.platform.available || !data.platform.inPlan}
            />
            <span>
              <span className="text-ink">GretLab&apos;s account</span>
              <span className="block text-caption">
                {!data.platform.available
                  ? "Not available on this site."
                  : !data.platform.inPlan
                    ? "Not in your plan: add Text messages under Plan and billing."
                    : `Up to ${u.perStudent} a student a month (${u.allowance} for your ${u.students} students); ${u.used} sent this month.`}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-body-sm">
            <RadioGroupItem value="own" aria-label="Our own Twilio account" />
            <span>
              <span className="text-ink">Our own Twilio account</span>
              <span className="block text-caption">
                You pay Twilio and register your sender and wording (DLT for SMS
                in India, templates for WhatsApp). No monthly limit here.
              </span>
            </span>
          </label>
        </RadioGroup>
        {mode === "own" && (
          <div className="grid gap-3 rounded-md border border-hairline p-3">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Account SID">
                <TextInput
                  value={own.sid}
                  placeholder="AC…"
                  onChange={(e) =>
                    setOwn({ ...own, sid: e.target.value.trim() })
                  }
                />
              </Field>
              <Field
                label="Auth token"
                help={
                  data.own?.hasToken
                    ? "Saved. Leave empty to keep it."
                    : undefined
                }
              >
                <TextInput
                  type="password"
                  autoComplete="off"
                  value={own.authToken}
                  onChange={(e) =>
                    setOwn({ ...own, authToken: e.target.value.trim() })
                  }
                />
              </Field>
              <Field
                label="SMS sender"
                help="A number, a Messaging Service SID (MG…) or your DLT sender ID."
              >
                <TextInput
                  value={own.smsFrom}
                  onChange={(e) =>
                    setOwn({ ...own, smsFrom: e.target.value.trim() })
                  }
                />
              </Field>
              <Field
                label="WhatsApp sender (optional)"
                help="Your WhatsApp-enabled Twilio number."
              >
                <TextInput
                  value={own.whatsappFrom}
                  placeholder="+1…"
                  onChange={(e) =>
                    setOwn({ ...own, whatsappFrom: e.target.value.trim() })
                  }
                />
              </Field>
            </div>
            <div className="grid gap-1 text-caption">
              <span>
                In Twilio, set these on your sender so delivery and STOP replies
                reach GretLab:
              </span>
              <span>
                Status callback:{" "}
                <code className="break-all text-ink">
                  {data.webhooks.status}
                </code>
              </span>
              <span>
                Incoming messages:{" "}
                <code className="break-all text-ink">
                  {data.webhooks.inbound}
                </code>
              </span>
            </div>
          </div>
        )}
        {mode === "own" && (
          <Collapsible>
            <CollapsibleTrigger className="text-body-sm text-ink underline underline-offset-2">
              Message wording ({data.events.length})
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3">
              <WordingEditor
                events={data.events}
                value={wording}
                onChange={setWording}
              />
            </CollapsibleContent>
          </Collapsible>
        )}
        {save.error && (
          <FormMessage message={{ text: save.error.message, kind: "err" }} />
        )}
        {test.error && (
          <FormMessage message={{ text: test.error.message, kind: "err" }} />
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            Save
          </Button>
          {data.mode !== "off" && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={test.isPending}
                onClick={() => test.mutate("sms")}
              >
                Send me a test SMS
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={test.isPending}
                onClick={() => test.mutate("whatsapp")}
              >
                Send me a test WhatsApp
              </Button>
            </>
          )}
        </div>
      </form>
    </Card>
  )
}
