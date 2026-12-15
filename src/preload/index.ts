import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/api'

const api: Api = {
  getLibraryRoot: () => ipcRenderer.invoke('library:getRoot'),
  chooseLibraryRoot: () => ipcRenderer.invoke('library:chooseRoot'),
  scanLibrary: () => ipcRenderer.invoke('library:scan'),
  readSong: (gpPath) => ipcRenderer.invoke('song:read', gpPath),
  saveSidecar: (gpPath, s) => ipcRenderer.invoke('song:saveSidecar', gpPath, s),
  chooseAudio: (gpPath) => ipcRenderer.invoke('song:chooseAudio', gpPath)
}

contextBridge.exposeInMainWorld('api', api)
