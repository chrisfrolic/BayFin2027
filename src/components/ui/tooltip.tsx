import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 8,
  collisionPadding = { top: 96, right: 12, bottom: 12, left: 12 },
  children,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content> & { children: ReactNode }) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        side="bottom"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn("kpi-tooltip", className)}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="fill-white" width={10} height={5} />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}
