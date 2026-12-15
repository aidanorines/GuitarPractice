// The policy sent with the HTML page over app://. src/renderer/index.html carries the same policy in a
// <meta> tag plus ws://localhost:* for Vite's dev server. Both apply, and the stricter wins, so a build
// served from app:// can never open a websocket.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data: blob:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')
