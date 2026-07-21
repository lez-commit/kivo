import { describe, expect, it } from 'vitest'
import {
  isBlockedIpAddress,
  SafeUrlError,
  validatePublicHttpUrl,
  type DnsResolver
} from '../src/main/security/safe-url'

const publicResolver: DnsResolver = async () => [{ address: '8.8.8.8', family: 4 }]

describe('safe URL validation', () => {
  it('allows only HTTP(S) URLs whose complete DNS answer is public', async () => {
    const result = await validatePublicHttpUrl('https://example.com/docs', { resolver: publicResolver })
    expect(result.url.hostname).toBe('example.com')
    expect(result.addresses).toEqual([{ address: '8.8.8.8', family: 4 }])
  })

  it.each(['file:///etc/passwd', 'ftp://example.com/file', 'javascript:alert(1)'])(
    'rejects unsupported URL %s',
    async (url) => {
      await expect(validatePublicHttpUrl(url, { resolver: publicResolver })).rejects.toMatchObject({
        code: 'UNSUPPORTED_PROTOCOL'
      })
    }
  )

  it.each([
    'http://localhost',
    'http://app.localhost',
    'http://127.0.0.1',
    'http://10.20.30.40',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]',
    'http://[fe80::1]'
  ])('blocks local, private, or link-local address %s', async (url) => {
    await expect(validatePublicHttpUrl(url, { resolver: publicResolver })).rejects.toBeInstanceOf(SafeUrlError)
  })

  it('rejects a hostname if any DNS answer points to a private address', async () => {
    const mixedResolver: DnsResolver = async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '192.168.1.5', family: 4 }
    ]

    await expect(validatePublicHttpUrl('https://example.com', { resolver: mixedResolver })).rejects.toMatchObject({
      code: 'BLOCKED_ADDRESS'
    })
  })

  it('recognizes reserved IPv4 and IPv6 ranges', () => {
    expect(isBlockedIpAddress('100.64.0.1')).toBe(true)
    expect(isBlockedIpAddress('198.51.100.10')).toBe(true)
    expect(isBlockedIpAddress('2001:db8::1')).toBe(true)
    expect(isBlockedIpAddress('fc00::1')).toBe(true)
    expect(isBlockedIpAddress('8.8.8.8')).toBe(false)
    expect(isBlockedIpAddress('2606:4700:4700::1111')).toBe(false)
  })
})
