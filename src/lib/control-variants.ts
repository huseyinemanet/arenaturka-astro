import { cva } from "class-variance-authority"
import { cn } from "./utils"

// Shared by React components, server markup and client-rendered controls.
const variants = cva(
  "box-border border-0 border-solid font-sans p-0 cursor-pointer no-underline [&[hidden]]:hidden inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // Exact interaction treatment requested from the approved reference.
        loadMore: "border-0 bg-white text-black rounded-[7px] shadow-[0_1px_1px_#0000001f,0_0_0_1px_#40445229,0_2px_5px_#40445214] hover:bg-white hover:shadow-[0_1px_1px_#0000001f,0_0_0_1px_#40445229,0_3px_9px_#00000014,0_2px_5px_#40445214] active:bg-[#fafafa] focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[#0066ff] focus-visible:outline-offset-0 transition-[background-color,box-shadow] duration-[240ms] ease-[cubic-bezier(.44,0,.56,1)]",

        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40",
        outline:
          "border border-border bg-background text-foreground shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        loadMore: "h-[38px] w-[136px] p-0",
        default: "h-[var(--control-height,2.25rem)] px-4 py-2 has-[>svg]:px-3",
        wrap: "h-auto min-h-[var(--control-height,2.25rem)] px-4 py-2 whitespace-normal has-[>svg]:px-3",
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)


export const buttonVariants = (props?: Parameters<typeof variants>[0]) => cn(variants(props))

export type ButtonVariant=NonNullable<Parameters<typeof buttonVariants>[0]>['variant'];
export type ButtonSize=NonNullable<Parameters<typeof buttonVariants>[0]>['size'];
