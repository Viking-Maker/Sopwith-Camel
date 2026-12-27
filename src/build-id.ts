export function buildId(version: string, revision?: string): string {
  const sha = revision?.trim() ?? ''
  return /^([a-f0-9]{40}|[a-f0-9]{64})$/i.test(sha)
    ? `v${version} · ${sha.slice(0, 8)}`
    : `v${version} · local`
}
