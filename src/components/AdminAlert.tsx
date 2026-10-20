import type { ComponentProps } from "react"
import { IconCheckOutline12 } from "nucleo-ui-outline-12/components/IconCheckOutline12"
import { IconBoltLightningOutline12 } from "nucleo-ui-outline-12/components/IconBoltLightningOutline12"
import { NUCLEO_STROKE_WIDTH } from "@/lib/nucleo-manifest.mjs"
import { IconLoaderOutline12 } from "nucleo-ui-outline-12/components/IconLoaderOutline12"
import { Alert, AlertDescription, AlertTitle } from "./ui/alert"

type Props = Omit<ComponentProps<typeof Alert>, "children" | "title"> & {
  message?: string
  title?: string
  tone?: "success" | "info" | "error" | "loading"
}

export default function AdminAlert({ message, title, tone = "info", className, ...props }: Props) {
  return (
    <Alert variant="default"
      role={tone === "error" ? "alert" : "status"}
      aria-busy={tone === "loading" || undefined}
      data-tone={tone}
      className={["admin-alert mb-[var(--admin-notice-gap,1rem)] text-[color:var(--admin-alert-color,var(--foreground))]", className].filter(Boolean).join(" ")} {...props}>
      <IconCheckOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-alert-icon="success" data-nucleo="check" data-icon-family="ui-outline-12" />
      <IconBoltLightningOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-alert-icon="notice" data-nucleo="bolt" data-icon-family="ui-outline-12" />
      <IconLoaderOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-alert-icon="loading" data-nucleo="loader" data-icon-family="ui-outline-12" />
      {title && <AlertTitle>{title}</AlertTitle>}
      <AlertDescription className="text-inherit">{message}</AlertDescription>
    </Alert>
  )
}
