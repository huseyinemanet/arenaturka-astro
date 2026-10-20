import * as React from "react"
import { NUCLEO_STROKE_WIDTH } from "@/lib/nucleo-manifest.mjs"
import { nativeSelectClasses, nativeSelectWrapperClass, nativeSelectIconClass, nativeSelectOptionClasses } from "@/lib/control-primitives/native-select"
import { IconChevronDownOutline12 as ChevronDownIcon } from "nucleo-ui-outline-12/components/IconChevronDownOutline12"

function NativeSelect({
  className,
  size = "default",
  ...props
}: Omit<React.ComponentProps<"select">, "size"> & { size?: "sm" | "default" }) {
  return (
    <div
      className={nativeSelectWrapperClass}
      data-slot="native-select-wrapper"
    >
      <select
        data-slot="native-select"
        data-size={size}
        className={nativeSelectClasses(className)}
        {...props}
      />
      <ChevronDownIcon strokeWidth={NUCLEO_STROKE_WIDTH} data-nucleo="chevron-down" data-icon-family="ui-outline-12"
        className={nativeSelectIconClass}
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  )
}

function NativeSelectOption({
  className,
  ...props
}: React.ComponentProps<"option">) {
  return (
    <option
      data-slot="native-select-option"
      className={nativeSelectOptionClasses(className)}
      {...props}
    />
  )
}

function NativeSelectOptGroup({
  className,
  ...props
}: React.ComponentProps<"optgroup">) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={nativeSelectOptionClasses(className)}
      {...props}
    />
  )
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption }
