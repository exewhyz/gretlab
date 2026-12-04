"use client"

import { ArrowRightIcon } from "@phosphor-icons/react"
import Link from "next/link"

import { Badge } from "@workspace/ui/components/badge"
import { Card } from "@workspace/ui/components/card"

import { useViewer } from "@/features/account/use-viewer"
import {
  Greeting,
  greeting,
  type Home,
} from "@/features/home/components/home-parts"
import { orgPages } from "@/lib/paths"

/** An alumnus's home: where their profile stands, and the network. */
export function AlumniHome({
  slug,
  data,
}: {
  slug: string
  data: NonNullable<Home["alumni"]>
}) {
  const { data: viewer } = useViewer()
  const first = (viewer?.user?.name ?? "").split(" ")[0]
  const base = orgPages(slug).alumni
  const now = [data.role, data.company].filter(Boolean).join(", ")
  return (
    <div className="grid gap-5" data-testid="alumni-home">
      <Greeting
        day={new Date().toISOString().slice(0, 10)}
        title={`${greeting()}${first ? `, ${first}` : ""}`}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="grid gap-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-title-sm text-ink">Your alumni profile</h2>
            {data.listed ? (
              <Badge variant="secondary">In the directory</Badge>
            ) : (
              <Badge variant="outline">Not in the directory</Badge>
            )}
          </div>
          <p className="text-body-sm text-body">
            {data.passingYear ? `Batch of ${data.passingYear}` : "Alumnus"}
            {data.branch ? `, ${data.branch}` : ""}
            {now ? ` · ${now}` : ""}
          </p>
          <p className="text-body-sm text-body">
            {data.updatedAt
              ? data.inTouch
                ? "Thanks for keeping it up to date."
                : "It's been a year: is it still right?"
              : "Tell the college where you are now, and choose whether others can find you."}
          </p>
          <Link
            href={`${base}?tab=profile`}
            className="inline-flex w-fit items-center gap-1 text-body-sm text-primary underline-offset-2 hover:underline"
          >
            {data.updatedAt ? "Update your profile" : "Fill in your profile"}
            <ArrowRightIcon aria-hidden className="size-4" />
          </Link>
        </Card>
        <Card className="grid gap-3 p-5">
          <h2 className="text-title-sm text-ink">The alumni network</h2>
          <p className="text-body-sm text-body">
            {data.directory === 1
              ? "1 alumnus is in the directory."
              : `${data.directory} alumni are in the directory.`}{" "}
            Find people by batch, branch, company or city.
          </p>
          <Link
            href={base}
            className="inline-flex w-fit items-center gap-1 text-body-sm text-primary underline-offset-2 hover:underline"
          >
            Open the directory
            <ArrowRightIcon aria-hidden className="size-4" />
          </Link>
        </Card>
      </div>
    </div>
  )
}
