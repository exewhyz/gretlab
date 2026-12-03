"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { Field, FormMessage, SelectInput, TextInput } from "@/components/form"
import { Loading, Pager, Table } from "@/features/admin/components/shell"
import { GroupPicker } from "@/features/orgs/components/group-picker"
import type { placementStudents } from "@/features/placements/students"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { useDebounced } from "@/lib/use-debounced"

type Data = ApiResult<typeof placementStudents>
type Student = Data["items"][number]

const FROM: Record<string, string> = {
  university: "University",
  college: "Grade cards",
  office: "Set by hand",
}

/** Manage › Placements › Students: passing-out years, CGPAs and profiles. */
export function StudentsTab({ slug }: { slug: string }) {
  const [groupId, setGroupId] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const params = new URLSearchParams({ page: String(page) })
  if (groupId) params.set("groupId", groupId)
  if (search) params.set("q", search)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "placements", "students", groupId, search, page],
    queryFn: () =>
      api<Data>(`/orgs/${slug}/placements/students?${params.toString()}`),
    placeholderData: keepPreviousData,
  })
  const [editing, setEditing] = useState<Student | null>(null)
  const [yearFor, setYearFor] = useState(false)
  if (!data) return <Loading error={error} />
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-72">
          <GroupPicker
            groups={data.groups}
            levels={data.levels}
            value={groupId}
            label="Class"
            extra={[{ value: "", label: "Every class" }]}
            onChange={(id) => {
              setGroupId(id)
              setPage(1)
            }}
          />
        </div>
        <TextInput
          className="w-full sm:w-64"
          aria-label="Search students"
          placeholder="Search by name or email"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        {data.can.edit && groupId && (
          <Button variant="outline" onClick={() => setYearFor(true)}>
            Set passing-out year
          </Button>
        )}
      </div>
      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">No students here.</p>
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
          <Table
            headers={[
              "Student",
              "Passing out",
              "CGPA",
              "Backlogs",
              "Solved",
              "Résumé",
              "",
            ]}
          >
            {data.items.map((s) => (
              <tr key={s.id} data-testid="placement-student">
                <td>
                  <span className="text-ink">{s.name}</span>
                  <span className="block text-caption">{s.className}</span>
                  {s.optedOut && (
                    <Badge variant="outline" className="mt-1">
                      Opted out
                    </Badge>
                  )}
                </td>
                <td className="tabular-nums">{s.passingYear ?? "—"}</td>
                <td className="tabular-nums">
                  {s.cgpa === null ? "—" : s.cgpa.toFixed(2)}
                  {s.cgpaFrom && (
                    <span className="block text-caption">
                      {FROM[s.cgpaFrom]}
                    </span>
                  )}
                </td>
                <td className="tabular-nums">{s.backlogs ?? "—"}</td>
                <td className="tabular-nums">
                  {s.coding.solved}
                  {s.coding.rating !== null && (
                    <span className="block text-caption">
                      Rating {s.coding.rating}
                    </span>
                  )}
                </td>
                <td>
                  {s.resumeUrl ? (
                    <a
                      href={s.resumeUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      Open
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="text-right">
                  {data.can.edit && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Edit ${s.name}`}
                      onClick={() => setEditing(s)}
                    >
                      Edit
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      <Pager
        page={data.page}
        pages={data.pages}
        total={data.total}
        perPage={data.perPage}
        onPage={setPage}
      />
      {editing && (
        <StudentDialog
          slug={slug}
          student={editing}
          onDone={() => setEditing(null)}
        />
      )}
      {yearFor && groupId && (
        <ClassYearDialog
          slug={slug}
          groupId={groupId}
          onDone={() => setYearFor(false)}
        />
      )}
    </div>
  )
}

const num = (v: string) => (v.trim() === "" ? null : Number(v))

function StudentDialog({
  slug,
  student,
  onDone,
}: {
  slug: string
  student: Student
  onDone: () => void
}) {
  const client = useQueryClient()
  const [year, setYear] = useState(String(student.passingYear ?? ""))
  const [cgpa, setCgpa] = useState(String(student.cgpaOverride ?? ""))
  const [progression, setProgression] = useState(student.progression)
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/placements/students/${student.id}`, {
        method: "PUT",
        body: { passingYear: num(year), cgpaOverride: num(cgpa), progression },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "placements"] })
      onDone()
    },
    meta: { success: "Saved.", quiet: true },
  })
  const fromResults =
    student.cgpaFrom === "university" || student.cgpaFrom === "college"
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{student.name}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Field label="Passing-out year">
            <TextInput
              type="number"
              min={2000}
              max={2100}
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
          </Field>
          <Field
            label="CGPA set by hand (optional)"
            help={
              fromResults
                ? "Their results give a CGPA, which is used instead."
                : "Used only while their results give none (a lateral entry, results kept elsewhere)."
            }
          >
            <TextInput
              type="number"
              min={0}
              max={10}
              step="0.01"
              value={cgpa}
              onChange={(e) => setCgpa(e.target.value)}
            />
          </Field>
          <Field label="After graduating">
            <SelectInput
              value={progression}
              onChange={(e) =>
                setProgression(e.target.value as typeof progression)
              }
            >
              <option value="">A job, or not known</option>
              <option value="higher_studies">Higher studies</option>
              <option value="self_employed">Self-employed or a startup</option>
            </SelectInput>
          </Field>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ClassYearDialog({
  slug,
  groupId,
  onDone,
}: {
  slug: string
  groupId: string
  onDone: () => void
}) {
  const client = useQueryClient()
  const [year, setYear] = useState(String(new Date().getFullYear() + 1))
  const save = useMutation({
    mutationFn: () =>
      api<{ students: number }>(
        `/orgs/${slug}/placements/students/passing-year`,
        {
          body: { groupId, passingYear: Number(year) },
        }
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "placements"] })
      onDone()
    },
    meta: { success: "Passing-out year set.", quiet: true },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Passing-out year for the class</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <p className="text-body-sm text-body">
            Every student of the class, and of the classes inside it, gets this
            year. Drives for a passing-out year look at it.
          </p>
          <Field label="Passing-out year">
            <TextInput
              type="number"
              min={2000}
              max={2100}
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
          </Field>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !year}>
              Set for everyone
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
