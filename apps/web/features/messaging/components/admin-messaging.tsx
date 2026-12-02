"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@workspace/ui/components/button"

import { Figure, Figures } from "@/components/figures"
import { Check, Field, FormMessage, TextInput } from "@/components/form"
import {
  Card,
  Loading,
  PageTitle,
  Table,
} from "@/features/admin/components/shell"
import type { adminMessaging } from "@/features/messaging/settings"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

import { WordingEditor, type Wording } from "./wording"

type Data = ApiResult<typeof adminMessaging>
const KEY = ["admin", "messaging"]

/** Dashboard › Messaging: GretLab's Twilio account, its wording and allowance, and this month's use. */
export function AdminMessaging() {
  const { data, error } = useQuery({
    queryKey: KEY,
    queryFn: () => api<Data>("/admin/messaging"),
  })
  if (!data) return <Loading error={error} />
  return <Page data={data} />
}

function Page({ data }: { data: Data }) {
  const client = useQueryClient()
  const [enabled, setEnabled] = useState(data.enabled)
  const [perStudent, setPerStudent] = useState(String(data.perStudent))
  const [wording, setWording] = useState<Wording>(data.templates)
  const save = useMutation({
    mutationFn: () =>
      api<Data>("/admin/messaging", {
        method: "PUT",
        body: { enabled, perStudent: Number(perStudent), templates: wording },
      }),
    onSuccess: (next) => client.setQueryData(KEY, next),
    meta: { success: "Saved.", quiet: true },
  })
  const total = data.usage.reduce((n, u) => n + u.units, 0)
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Messaging</PageTitle>
      <p className="max-w-[70ch] text-body-sm text-body">
        SMS and WhatsApp from GretLab&apos;s Twilio account, for organizations
        that choose it. Each may send its students × the allowance a month;
        organizations with their own Twilio account aren&apos;t counted here.
      </p>
      <Figures>
        <Figure
          label="Sent this month"
          value={total}
          hint="SMS parts and WhatsApp messages"
        />
        <Figure label="Organizations sending" value={data.usage.length} />
      </Figures>
      <Card>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          {data.account ? (
            <p
              className="text-body-sm text-body"
              data-testid="platform-account"
            >
              Twilio account{" "}
              <span className="font-mono text-ink">{data.account.sid}</span>,
              SMS from{" "}
              <span className="font-mono text-ink">{data.account.smsFrom}</span>
              {data.account.whatsapp ? ", with WhatsApp" : ", without WhatsApp"}
              .
            </p>
          ) : (
            <p
              className="text-body-sm text-body"
              data-testid="platform-account"
            >
              GretLab&apos;s Twilio account isn&apos;t set: add
              TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_SMS_FROM (and
              TWILIO_WHATSAPP_FROM) to the server&apos;s environment.
            </p>
          )}
          <Check
            label="Organizations may send text messages from GretLab's account"
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={!data.account}
          />
          <div className="max-w-xs">
            <Field
              label="Messages per student a month"
              help="Past it, messages are skipped; the bell and email still go."
            >
              <TextInput
                type="number"
                min={0}
                max={100}
                value={perStudent}
                onChange={(e) => setPerStudent(e.target.value)}
              />
            </Field>
          </div>
          <div className="grid gap-1 text-caption">
            <span>
              In Twilio, set these on GretLab&apos;s senders so delivery and
              STOP replies come back:
            </span>
            <span>
              Status callback:{" "}
              <code className="break-all text-ink">{data.webhooks.status}</code>
            </span>
            <span>
              Incoming messages:{" "}
              <code className="break-all text-ink">
                {data.webhooks.inbound}
              </code>
            </span>
          </div>
          <h2 className="text-title-sm text-ink">Message wording</h2>
          <WordingEditor
            events={data.events}
            value={wording}
            onChange={setWording}
          />
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <div>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </div>
        </form>
      </Card>
      <Card>
        <h2 className="mb-3 text-title-sm text-ink">
          This month, by organization
        </h2>
        {data.usage.length === 0 ? (
          <p className="text-body-sm text-body">
            Nothing sent from GretLab&apos;s account this month.
          </p>
        ) : (
          <Table
            headers={[
              "Organization",
              "SMS",
              "WhatsApp",
              "Counted",
              "Failed",
              "Skipped",
            ]}
          >
            {data.usage.map((u) => (
              <tr key={u.orgId ?? u.slug} data-testid="messaging-usage">
                <td className="text-ink">{u.name}</td>
                <td className="tabular-nums">{u.sms}</td>
                <td className="tabular-nums">{u.whatsapp}</td>
                <td className="tabular-nums">{u.units}</td>
                <td className="tabular-nums">{u.failed}</td>
                <td className="tabular-nums">{u.skipped}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}
