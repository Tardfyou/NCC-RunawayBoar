// Fixed public aliases keep model-facing names independent of untrusted tool directories.
export const nativeMcpIds = ['local', 'agenda', 'registry'] as const
export type NativeMcpId = typeof nativeMcpIds[number]
export const lookupName = (id:NativeMcpId) => ('mcp_' + id + '_lookup') as `mcp_${NativeMcpId}_lookup`
export const lookupNames = nativeMcpIds.map(lookupName)
export function lookupService(name:unknown) {
  return nativeMcpIds.find(id=>lookupName(id)===name)
}
export const serviceNames = { local:'本机资料', agenda:'会议资料', registry:'参会登记' } as const
export interface NativeMcpEndpoint { readonly id: NativeMcpId; readonly endpoint:string }
