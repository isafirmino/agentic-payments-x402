const HASH_VALIDO = /^0x[0-9a-f]{64}$/i;

export function buildLinkBasescan(hash: string | undefined): string | null {
  if (hash === undefined || !HASH_VALIDO.test(hash)) {
    return null;
  }
  return `https://sepolia.basescan.org/tx/${hash}`;
}
