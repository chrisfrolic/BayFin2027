import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

export function DropdownMenuContent({ children }: { children: ReactNode }) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        align="end"
        sideOffset={8}
        className="z-50 min-w-52 rounded-xl border border-[#E6E8EF] bg-white p-1 shadow-lg"
      >
        {children}
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({ children, onSelect }: { children: ReactNode; onSelect?: () => void }) {
  return (
    <DropdownMenuPrimitive.Item
      onSelect={onSelect}
      className="cursor-pointer rounded-lg px-3 py-2 text-sm text-[#344054] outline-none data-[highlighted]:bg-[#F5F3FF]"
    >
      {children}
    </DropdownMenuPrimitive.Item>
  );
}
