import { contextBridge, ipcRenderer } from 'electron'

export interface PickedFile {
  name: string
  data: Uint8Array<ArrayBuffer>
}

export interface SpikeApi {
  openFile(kind: 'gp' | 'audio'): Promise<PickedFile | null>
}

const api: SpikeApi = {
  openFile: (kind) => ipcRenderer.invoke('file:open', kind)
}

contextBridge.exposeInMainWorld('spike', api)
