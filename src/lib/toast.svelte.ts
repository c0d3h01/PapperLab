/** App-wide toasts. Announced through a polite live region (role="status"). */
import { haptic } from "./haptics";

interface Toast {
  id: number;
  tone: "neutral" | "success" | "danger" | "warning";
  message: string;
}

let next = 1;
export const toasts = $state<Toast[]>([]);

export function toast(message: string, tone: Toast["tone"] = "neutral", ms = 5000) {
  const id = next++;
  toasts.push({ id, tone, message });
  if (tone === "danger") haptic("error");
  else if (tone === "success") haptic("success");
  if (ms > 0) setTimeout(() => dismiss(id), ms);
  return id;
}

export function dismiss(id: number) {
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}
