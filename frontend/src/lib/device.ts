export type OcrDeviceKind = "cpu" | "gpu" | "auto";

export function deviceKind(device: string | null | undefined): OcrDeviceKind {
  const value = (device ?? "").trim().toLowerCase();
  if (value.startsWith("gpu") || value.startsWith("cuda")) return "gpu";
  if (value === "auto") return "auto";
  return "cpu";
}

export function deviceLabel(device: string | null | undefined): string {
  const kind = deviceKind(device);
  if (kind === "gpu") return "GPU";
  if (kind === "auto") return "Auto";
  return "CPU";
}

export function estimateOcrTime(
  pageCount: number,
  device: string | null | undefined,
): string | null {
  const kind = deviceKind(device);
  if (kind === "auto") return null;

  const [lowSecondsPerPage, highSecondsPerPage] = kind === "gpu" ? [1.2, 1.8] : [9, 13];
  const lowSeconds = Math.max(1, pageCount) * lowSecondsPerPage;
  const highSeconds = Math.max(1, pageCount) * highSecondsPerPage;

  if (highSeconds < 60) return "under a minute";
  if (lowSeconds < 60) return "about a minute";

  if (highSeconds < 3_600) {
    const lowMinutes = Math.max(1, Math.round(lowSeconds / 60));
    const highMinutes = Math.max(lowMinutes, Math.round(highSeconds / 60));
    return lowMinutes === highMinutes ? `~${lowMinutes} min` : `~${lowMinutes}–${highMinutes} min`;
  }

  const lowHours = Math.round((lowSeconds / 3_600) * 10) / 10;
  const highHours = Math.max(lowHours, Math.round((highSeconds / 3_600) * 10) / 10);
  return lowHours === highHours ? `~${lowHours} h` : `~${lowHours}–${highHours} h`;
}
