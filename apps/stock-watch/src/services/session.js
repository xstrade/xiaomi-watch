// Vela @system.storage.get returns the *stored value* (usually a string).
// A few older runtimes/mocks wrap it as { data: string }. Accept both shapes.
export function readStoredValue (result) {
  if (typeof result === 'string') return result
  if (result && typeof result.data === 'string') return result.data
  return ''
}
