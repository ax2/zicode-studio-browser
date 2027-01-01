// The v1 file limit also bounds the resulting saved window. A preview
// already excludes unsupported entries and a snapshot includes blank tabs.
export const maxSessionTabs = 256;

export function sessionTabCapacity(open, incoming) {
  const available = Math.max(0, maxSessionTabs - open);
  return { available, excess: Math.max(0, incoming - available) };
}
