import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { CONTENT_SECURITY_POLICY } from '../../src/main/csp'

it('sends the same policy as the page, minus the dev-server websocket', () => {
  const html = readFileSync(path.join(import.meta.dirname, '../../src/renderer/index.html'), 'utf8')
  const meta = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1]
  expect(meta).toContain(' ws://localhost:*')
  expect(CONTENT_SECURITY_POLICY).toBe(meta?.replace(' ws://localhost:*', ''))
})
