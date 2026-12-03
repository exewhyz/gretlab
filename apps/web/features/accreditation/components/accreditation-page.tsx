"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import { ConfirmButton } from "@/components/confirm"
import { Field, FormMessage, SelectInput, TextInput } from "@/components/form"
import { Loading, PageTitle, Table } from "@/features/admin/components/shell"
import { LEVEL_LABEL, LEVELS } from "@/features/accreditation/schemas"
import type {
  accreditationSettings,
  listPrograms,
} from "@/features/accreditation/server"
import { GroupPicker } from "@/features/orgs/components/group-picker"

import { NaacTab } from "./naac"
import { NirfTab } from "./nirf"
import { api } from "@/lib/api/client"
import { INDIAN_STATES } from "@workspace/judge"
import type { ApiResult } from "@/lib/api/types"

type Programs = ApiResult<typeof listPrograms>
type Settings = ApiResult<typeof accreditationSettings>
type Program = Programs["programs"][number]

/** Manage › NIRF and NAAC: the tables, and the programs they count. */
export function AccreditationPage({ slug }: { slug: string }) {
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>NIRF and NAAC</PageTitle>
      <Tabs defaultValue="nirf" className="min-w-0">
        <TabsList>
          <TabsTrigger value="nirf">NIRF</TabsTrigger>
          <TabsTrigger value="naac">NAAC</TabsTrigger>
          <TabsTrigger value="programs">Programs</TabsTrigger>
        </TabsList>
        <TabsContent value="nirf" className="min-w-0 pt-4">
          <NirfTab slug={slug} />
        </TabsContent>
        <TabsContent value="naac" className="min-w-0 pt-4">
          <NaacTab slug={slug} />
        </TabsContent>
        <TabsContent value="programs" className="min-w-0 pt-4">
          <ProgramsTab slug={slug} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function ProgramsTab({ slug }: { slug: string }) {
  const client = useQueryClient()
  const key = ["org", slug, "accreditation", "programs"]
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<Programs>(`/orgs/${slug}/accreditation/programs`),
  })
  const [yearId, setYearId] = useState("")
  const [editing, setEditing] = useState<Program | "new" | null>(null)
  const remove = useMutation({
    mutationFn: (groupId: string) =>
      api(`/orgs/${slug}/accreditation/programs/${groupId}`, {
        method: "DELETE",
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    meta: { success: "Program removed." },
  })
  if (!data) return <Loading error={error} />
  const year =
    data.years.find((y) => y.id === yearId) ??
    data.years.find((y) => y.isCurrent) ??
    data.years[0]
  return (
    <div className="grid gap-3">
      <p className="max-w-2xl text-body-sm text-body">
        The classes NIRF and NAAC count as programs (usually each department or
        program), with their level, how many years they take, and each
        year&apos;s sanctioned intake.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {data.years.length > 0 && (
          <SelectInput
            aria-label="Academic year"
            className="w-full sm:w-48"
            value={year?.id ?? ""}
            onChange={(e) => setYearId(e.target.value)}
          >
            {data.years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
              </option>
            ))}
          </SelectInput>
        )}
        {data.can.programs && (
          <Button onClick={() => setEditing("new")}>Add a program</Button>
        )}
      </div>
      <StateSetting slug={slug} disabled={!data.can.programs} />
      {data.years.length === 0 && (
        <p className="text-body-sm text-body">
          Add an academic year under Academic years first; intakes are set per
          year.
        </p>
      )}
      {data.programs.length === 0 ? (
        <p className="text-body-sm text-body">No programs yet.</p>
      ) : (
        <Table
          headers={[
            "Program",
            "Level",
            "Years",
            year ? `Sanctioned intake, ${year.name}` : "Sanctioned intake",
            "",
          ]}
        >
          {data.programs.map((p) => (
            <tr key={p.groupId} data-testid="accreditation-program">
              <td className="text-ink">{p.name}</td>
              <td>{p.levelLabel}</td>
              <td className="tabular-nums">{p.durationYears}</td>
              <td>
                {year && (
                  <IntakeInput
                    key={`${p.groupId}:${year.id}`}
                    slug={slug}
                    program={p}
                    yearId={year.id}
                    disabled={!data.can.programs}
                  />
                )}
              </td>
              <td className="text-right whitespace-nowrap">
                {data.can.programs && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Edit ${p.name}`}
                      onClick={() => setEditing(p)}
                    >
                      Edit
                    </Button>
                    <ConfirmButton
                      size="sm"
                      variant="ghost"
                      title={`Stop counting ${p.name} as a program?`}
                      description="Its sanctioned intakes are removed too. Nothing else changes."
                      confirmLabel="Remove program"
                      onConfirm={() => remove.mutate(p.groupId)}
                    >
                      Remove
                    </ConfirmButton>
                  </>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {editing && (
        <ProgramDialog
          slug={slug}
          data={data}
          program={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function IntakeInput({
  slug,
  program,
  yearId,
  disabled,
}: {
  slug: string
  program: Program
  yearId: string
  disabled: boolean
}) {
  const client = useQueryClient()
  const saved = program.intakes[yearId]
  const [value, setValue] = useState(saved === undefined ? "" : String(saved))
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/accreditation/programs/${program.groupId}/intakes`, {
        method: "PUT",
        body: {
          yearId,
          sanctioned: value.trim() === "" ? null : Number(value),
        },
      }),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: ["org", slug, "accreditation"],
      }),
    meta: { success: "Intake saved." },
  })
  return (
    <TextInput
      type="number"
      min={0}
      className="w-28"
      aria-label={`Sanctioned intake for ${program.name}`}
      value={value}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        if (value !== (saved === undefined ? "" : String(saved))) save.mutate()
      }}
    />
  )
}

function ProgramDialog({
  slug,
  data,
  program,
  onDone,
}: {
  slug: string
  data: Programs
  program: Program | null
  onDone: () => void
}) {
  const client = useQueryClient()
  const [groupId, setGroupId] = useState(program?.groupId ?? "")
  const [level, setLevel] = useState<(typeof LEVELS)[number]>(
    program?.level ?? "ug"
  )
  const [years, setYears] = useState(String(program?.durationYears ?? 4))
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/accreditation/programs`, {
        body: { groupId, level, durationYears: Number(years) },
      }),
    onSuccess: () => {
      void client.invalidateQueries({
        queryKey: ["org", slug, "accreditation"],
      })
      onDone()
    },
    meta: { success: "Program saved.", quiet: true },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {program ? `Edit ${program.name}` : "Add a program"}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          {!program && (
            <Field
              label="Class"
              help="Its students, and those of the classes inside it, count."
            >
              <GroupPicker
                groups={data.groups}
                levels={data.levels}
                value={groupId}
                label="Class"
                onChange={setGroupId}
              />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Level">
              <SelectInput
                value={level}
                onChange={(e) =>
                  setLevel(e.target.value as (typeof LEVELS)[number])
                }
              >
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {LEVEL_LABEL[l]}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Years it takes">
              <TextInput
                type="number"
                min={1}
                max={8}
                value={years}
                onChange={(e) => setYears(e.target.value)}
              />
            </Field>
          </div>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={save.isPending || !groupId || !years}
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The institution's own state: students from it count as "within the state". */
function StateSetting({ slug, disabled }: { slug: string; disabled: boolean }) {
  const client = useQueryClient()
  const { data } = useQuery({
    queryKey: ["org", slug, "accreditation", "settings"],
    queryFn: () => api<Settings>(`/orgs/${slug}/accreditation/settings`),
  })
  const save = useMutation({
    mutationFn: (state: string) =>
      api(`/orgs/${slug}/accreditation/settings`, {
        method: "PUT",
        body: { state },
      }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["org", slug, "accreditation"] }),
    meta: { success: "State saved." },
  })
  if (!data) return null
  return (
    <div className="max-w-xs">
      <Field
        label="Your institution's state"
        help="Students from it count as from within the state."
      >
        <SelectInput
          value={data.settings.state}
          disabled={disabled || save.isPending}
          onChange={(e) => save.mutate(e.target.value)}
        >
          <option value="">Not set</option>
          {INDIAN_STATES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </SelectInput>
      </Field>
    </div>
  )
}
