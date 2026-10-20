import * as React from "react"
import { inputClasses } from "@/lib/control-primitives/input"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={inputClasses(type, className)}
      {...props}
    />
  )
}

export { Input }
