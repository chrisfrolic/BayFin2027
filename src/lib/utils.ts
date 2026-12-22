import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (/contact the Admin/i.test(error.message)) return error.message;
    if (/permission/i.test(error.message)) return "You don't have permission to do that.";
    if (/failed to fetch|network/i.test(error.message)) return "Could not reach Firebase. Start the emulators if you are running locally.";
    return error.message;
  }
  return "Something went wrong.";
}

export const controlClass =
  "h-10 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#12141A] outline-none transition focus:border-[#6D28D9] focus:ring-2 focus:ring-[#6D28D9]/15";

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}
