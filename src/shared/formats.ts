// File formats the app opens. Shared so the library scan and the file dialogs cannot drift apart.
// Extensions are lower-case and include the leading dot.

export const GP_EXTENSIONS: readonly string[] = ['.gp', '.gp3', '.gp4', '.gp5', '.gpx']

// Order is the preference when several same-name audio files exist.
export const AUDIO_EXTENSIONS: readonly string[] = ['.mp3', '.m4a', '.wav', '.flac', '.ogg']
