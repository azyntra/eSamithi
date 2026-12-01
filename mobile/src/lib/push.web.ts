// The iPhone website, phase W1: no push yet. Web Push arrives in W2
// (docs/MEMBER-PWA-REQUIREMENTS.md §5); until then the Notices tab is the
// path, as it always is when push is unavailable.
export function getNotifications(): null {
  return null
}

export async function registerPushToken(): Promise<void> {
  // W2
}
