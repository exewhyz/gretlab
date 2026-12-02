"use client"

import { MESSAGE_PLACEHOLDERS, type MessageTemplate } from "@workspace/judge"

import { Field, TextArea, TextInput } from "@/components/form"

export type Wording = Record<string, MessageTemplate>

/**
 * The wording of each message that can go by text: the SMS (it must match what the sender
 * registered for DLT) and the WhatsApp template's Content SID (approved in Twilio).
 */
export function WordingEditor({
  events,
  value,
  onChange,
  disabled,
}: {
  events: { key: string; label: string; description: string }[]
  value: Wording
  onChange: (next: Wording) => void
  disabled?: boolean
}) {
  return (
    <div className="grid gap-4">
      <p className="text-caption">
        Use {MESSAGE_PLACEHOLDERS.map((p) => `{{${p}}}`).join(", ")}. An SMS is
        cut to two parts (306 characters, 134 in Indian scripts). A WhatsApp
        message needs a template approved in Twilio; its variables are 1 the
        organization, 2 the title, 3 the details, 4 the link.
      </p>
      {events.map((e) => {
        const t = value[e.key] ?? { sms: "", contentSid: "" }
        return (
          <div
            key={e.key}
            className="grid gap-2 border-t border-hairline pt-3"
            data-testid="wording"
          >
            <div>
              <p className="text-body-sm text-ink">{e.label}</p>
              <p className="text-caption">{e.description}</p>
            </div>
            <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
              <Field label={`SMS for ${e.label}`}>
                <TextArea
                  rows={2}
                  disabled={disabled}
                  value={t.sms}
                  onChange={(ev) =>
                    onChange({
                      ...value,
                      [e.key]: { ...t, sms: ev.target.value },
                    })
                  }
                />
              </Field>
              <Field
                label={`WhatsApp template for ${e.label}`}
                help="Content SID, HX…"
              >
                <TextInput
                  disabled={disabled}
                  value={t.contentSid}
                  placeholder="HX…"
                  onChange={(ev) =>
                    onChange({
                      ...value,
                      [e.key]: { ...t, contentSid: ev.target.value.trim() },
                    })
                  }
                />
              </Field>
            </div>
          </div>
        )
      })}
    </div>
  )
}
