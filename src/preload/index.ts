import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/api'

export interface PickedFile {
  name: string
  data: Uint8Array<ArrayBuffer>
}

export interface SpikeApi {
  openFile(kind: 'gp' | 'audio'): Promise<PickedFile | null>
}

const spike: SpikeApi = {
  openFile: (kind) => ipcRenderer.invoke('file:open', kind)
}

const api: Api = {
  getLibraryRoot: () => ipcRenderer.invoke('library:getRoot'),
  chooseLibraryRoot: () => ipcRenderer.invoke('library:chooseRoot'),
  scanLibrary: () => ipcRenderer.invoke('library:scan'),
  readSong: (gpPath) => ipcRenderer.invoke('song:read', gpPath),
  saveSidecar: (gpPath, s) => ipcRenderer.invoke('song:saveSidecar', gpPath, s),
  chooseAudio: (gpPath) => ipcRenderer.invoke('song:chooseAudio', gpPath)
}

contextBridge.exposeInMainWorld('spike', spike)
contextBridge.exposeInMainWorld('api', api)
