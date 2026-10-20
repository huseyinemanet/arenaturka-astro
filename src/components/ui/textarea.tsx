import * as React from "react"
import { textareaClasses } from "@/lib/control-primitives/textarea"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={textareaClasses(className)}
      {...props}
    />
  )
}

export { Textarea }
