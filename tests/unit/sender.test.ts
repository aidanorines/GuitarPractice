import { describe, expect, it } from 'vitest'
import { isTrustedRendererUrl } from '../../src/main/sender'

describe('isTrustedRendererUrl', () => {
  it('trusts pages of the packaged renderer', () => {
    expect(isTrustedRendererUrl('app://renderer/index.html', undefined)).toBe(true)
    expect(isTrustedRendererUrl('app://renderer/', undefined)).toBe(true)
  })
  it('rejects other hosts, schemes and lookalikes', () => {
    for (const url of [
      'app://other/index.html',
      'app://renderer.evil.com/index.html',
      'app://renderer@evil.com/index.html',
      'https://renderer/index.html',
      'file:///C:/index.html',
      'about:blank',
      '',
      'not a url'
    ]) {
      expect(isTrustedRendererUrl(url, undefined)).toBe(false)
    }
  })
  it('trusts the dev server origin only when one is configured', () => {
    expect(isTrustedRendererUrl('http://localhost:5173/', undefined)).toBe(false)
    expect(isTrustedRendererUrl('http://localhost:5173/index.html', 'http://localhost:5173')).toBe(true)
  })
  it('rejects a different dev origin, port or lookalike host', () => {
    const dev = 'http://localhost:5173'
    expect(isTrustedRendererUrl('http://localhost:5174/', dev)).toBe(false)
    expect(isTrustedRendererUrl('http://localhost:5173.evil.com/', dev)).toBe(false)
    expect(isTrustedRendererUrl('https://localhost:5173/', dev)).toBe(false)
  })
})
