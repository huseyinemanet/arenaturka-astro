"use client"

import * as React from "react"
import { labelClasses } from "@/lib/control-primitives/label"
import { Label as LabelPrimitive } from "radix-ui"

function Label({
  className,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={labelClasses(className)}
      {...props}
    />
  )
}

export { Label }
