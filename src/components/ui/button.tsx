import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-[#6D28D9] text-white hover:bg-[#5B21B6]",
        secondary: "border border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F8F9FC]",
        ghost: "text-[#344054] hover:bg-[#F2F4F7]",
        danger: "bg-rose-700 text-white hover:bg-rose-800",
      },
      size: {
        sm: "h-8 px-3",
        md: "h-10 px-3.5",
        icon: "size-10",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
