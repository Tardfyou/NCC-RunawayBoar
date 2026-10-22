import { contextBridge, ipcRenderer } from 'electron'
const invoke = (operation: string, input?: unknown) =>
  ipcRenderer.invoke('tianpeng:' + operation, input)
contextBridge.exposeInMainWorld(
  'tianpeng',
  Object.freeze({
    state: () => invoke('state'),
    importFiles: (input: unknown) => invoke('import-files', input),
    exportFile: (input: unknown) => invoke('export-file', input),
    saveConnection: (input: unknown) => invoke('save-connection', input),
    chooseKey: () => invoke('choose-key'),
    scanHost: (id: string) => invoke('scan-host', { id }),
    trustHost: (id: string, fingerprint: string) =>
      invoke('trust-host', { id, fingerprint }),
    connect: (id: string, code?: string) =>
      invoke('connect', { id, ...(code ? { code } : {}) }),
    disconnect: (id: string) => invoke('disconnect', { id }),
    preferences: (input: unknown) => invoke('preferences', input),
    local: (operation: string) => invoke('local', { operation }),
    localMaintenance: (input: unknown) => invoke('local-maintenance', input),
    api: (connectionId: string, input: unknown) =>
      invoke('api', { connectionId, input }),
    subscribe: (connectionId: string, after: number) =>
      invoke('subscribe', { connectionId, after }),
    onEvent: (callback: (event: unknown) => void) => {
      const listener = (_event: unknown, packet: unknown) => callback(packet)
      ipcRenderer.on('tianpeng:event', listener)
      return () => ipcRenderer.removeListener('tianpeng:event', listener)
    },
    onState: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('tianpeng:state', listener)
      return () => ipcRenderer.removeListener('tianpeng:state', listener)
    }
  })
)
