"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@workspace/ui/components/button"
import { Switch } from "@workspace/ui/components/switch"

import { ConfirmButton } from "@/components/confirm"
import { Field, FormMessage, TextInput } from "@/components/form"
import type { myMessaging } from "@/features/messaging/numbers"
import { api } from "@/lib/api/client"
import { formatDate } from "@/lib/format"
import type { ApiResult } from "@/lib/api/types"

type Data = ApiResult<typeof myMessaging>
const KEY = ["me", "messaging"]

/** Notification settings › Text messages: your number, confirmed by a code, and SMS/WhatsApp. */
export function MyNumber() {
  const client = useQueryClient()
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => api<Data>("/me/messaging"),
  })
  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [changing, setChanging] = useState(false)
  const set = (next: Data) => client.setQueryData(KEY, next)
  const send = useMutation({
    mutationFn: () =>
      api<{ sentTo: string }>("/me/messaging/number", { body: { phone } }),
    onSuccess: () => {
      setCode("")
      void client.invalidateQueries({ queryKey: KEY })
    },
    meta: { quiet: true },
  })
  const confirm = useMutation({
    mutationFn: () => api<Data>("/me/messaging/verify", { body: { code } }),
    onSuccess: (next) => {
      set(next)
      setChanging(false)
      setPhone("")
    },
    meta: { success: "Number confirmed.", quiet: true },
  })
  const channels = useMutation({
    mutationFn: (body: { sms: boolean; whatsapp: boolean }) =>
      api<Data>("/me/messaging", { method: "PUT", body }),
    onSuccess: set,
    meta: { success: "Saved." },
  })
  const remove = useMutation({
    mutationFn: () => api("/me/messaging", { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
    meta: { success: "Number removed." },
  })
  if (!data) return null
  const asking = !data.phone || changing
  return (
    <section
      className="grid gap-4 rounded-lg border border-hairline bg-card p-4"
      data-testid="text-messages"
    >
      <div>
        <h2 className="text-title-sm text-ink">Text messages</h2>
        <p className="text-body-sm text-body">
          Some news can also reach you by SMS or WhatsApp, where your school or
          college sends it: an absence, fees, results, a leave decision, a class
          notice. Only you add your number, and you can turn either off here or
          by replying STOP.
        </p>
      </div>
      {!data.canVerify ? (
        <p className="text-body-sm text-body">
          Text messages aren&apos;t set up on this site yet.
        </p>
      ) : asking ? (
        <div className="grid gap-3">
          {data.pending ? (
            <form
              className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
              onSubmit={(e) => {
                e.preventDefault()
                confirm.mutate()
              }}
            >
              <Field
                label="Code"
                help={`We texted a 6-digit code to ${data.pending}.`}
              >
                <TextInput
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                  }
                />
              </Field>
              <Button
                type="submit"
                disabled={code.length !== 6 || confirm.isPending}
              >
                Confirm
              </Button>
            </form>
          ) : (
            <form
              className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
              onSubmit={(e) => {
                e.preventDefault()
                send.mutate()
              }}
            >
              <Field
                label="Mobile number"
                help="Indian numbers can be written as 10 digits."
              >
                <TextInput
                  type="tel"
                  autoComplete="tel"
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </Field>
              <Button type="submit" disabled={!phone.trim() || send.isPending}>
                Text me a code
              </Button>
            </form>
          )}
          {data.pending && (
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-start"
              disabled={send.isPending}
              onClick={() =>
                client.setQueryData(KEY, { ...data, pending: null })
              }
            >
              Use another number
            </Button>
          )}
          {(send.error || confirm.error) && (
            <FormMessage
              message={{
                text: (send.error ?? confirm.error)!.message,
                kind: "err",
              }}
            />
          )}
          {changing && (
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => setChanging(false)}
            >
              Keep {data.phone}
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-body-sm">
              Your number:{" "}
              <span className="font-mono text-ink" data-testid="my-number">
                {data.phone}
              </span>
            </p>
            <span className="flex gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setChanging(true)}
              >
                Change
              </Button>
              <ConfirmButton
                size="sm"
                variant="ghost"
                title="Remove your number?"
                description="Nothing will reach you by SMS or WhatsApp until you add one again."
                confirmLabel="Remove number"
                onConfirm={() => remove.mutate()}
              >
                Remove
              </ConfirmButton>
            </span>
          </div>
          {(
            [
              ["sms", "SMS", "Text messages to this number."],
              ["whatsapp", "WhatsApp", "Messages on WhatsApp at this number."],
            ] as const
          ).map(([key, label, help]) => (
            <label key={key} className="flex items-start justify-between gap-4">
              <span>
                <span className="block text-body-sm text-ink">{label}</span>
                <span className="block text-caption">{help}</span>
              </span>
              <Switch
                aria-label={label}
                checked={data[key]}
                disabled={channels.isPending}
                onCheckedChange={(on) =>
                  channels.mutate({
                    sms: data.sms,
                    whatsapp: data.whatsapp,
                    [key]: on,
                  })
                }
              />
            </label>
          ))}
          {(data.sms || data.whatsapp) && data.consentedAt && (
            <p className="text-caption">
              You agreed to these messages on {formatDate(data.consentedAt)}.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
