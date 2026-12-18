import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg text-sm font-medium ring-offset-background transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]",
  {
    variants: {
      saas: {
        true: "rounded-full active:scale-[0.97]"
      },
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90 hover:shadow-lg hover:shadow-destructive/25",
        outline: "border border-border bg-background hover:bg-muted hover:border-primary/30 hover:text-white",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80 hover:border-primary/20",
        ghost: "hover:bg-muted/50 hover:text-white",
        link: "text-primary underline-offset-4 hover:underline",
        // SaaS modern startup buttons
        "saas-pill": "rounded-full border border-white/[0.04] bg-white/[0.02] text-muted-foreground hover:text-white hover:bg-white/[0.06] hover:border-primary/40 hover:scale-[1.03]",
        "saas-primary": "rounded-full bg-primary text-black hover:shadow-glow-cyan hover:scale-[1.03] font-semibold",
        "saas-outline": "rounded-xl border border-white/[0.05] bg-card hover:border-primary/20 text-muted-foreground hover:text-white hover:bg-muted",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-10 w-10",
        pill: "h-8.5 px-4 text-xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
