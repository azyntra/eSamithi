// Every browser the website supports plays recordings. (The native check looks
// for a module that never exists in a browser.)
export function hasAudioPlayback(): boolean {
  return true
}
