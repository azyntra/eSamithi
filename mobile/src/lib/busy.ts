// Work that must not be interrupted by "a new version is ready" (WEB-UPD-2):
// a recording, pages or a recording uploading.
const busy = new Set<string>()

export function setBusy(what: string, on: boolean): void {
  if (on) busy.add(what)
  else busy.delete(what)
}

export function isBusy(): boolean {
  return busy.size > 0
}
