import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...values: ClassValue[]) { return twMerge(clsx(values)); }

export const number = (value: number | null | undefined, digits = 0) =>
  value == null ? "—" : new Intl.NumberFormat("en", { maximumFractionDigits: digits }).format(value);
export const percent = (value: number | null | undefined, digits = 1) =>
  value == null ? "—" : `${(value * 100).toFixed(digits)}%`;
export const fixed = (value: number | null | undefined, digits = 3) =>
  value == null ? "—" : value.toFixed(digits);

export function saveFile(contents: BlobPart, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
