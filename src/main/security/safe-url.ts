import { lookup as dnsLookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import type { IncomingMessage, RequestOptions } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'

export const DEFAULT_WEB_TIMEOUT_MS = 10_000
export const DEFAULT_WEB_MAX_BYTES = 2 * 1024 * 1024
export const DEFAULT_WEB_MAX_REDIRECTS = 5

export type SafeUrlErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_PROTOCOL'
  | 'CREDENTIALS_NOT_ALLOWED'
  | 'BLOCKED_HOST'
  | 'DNS_FAILED'
  | 'BLOCKED_ADDRESS'
  | 'DNS_TIMEOUT'
  | 'REQUEST_TIMEOUT'
  | 'TOO_MANY_REDIRECTS'
  | 'INVALID_REDIRECT'
  | 'HTTP_ERROR'
  | 'UNSUPPORTED_CONTENT_TYPE'
  | 'RESPONSE_TOO_LARGE'
  | 'NETWORK_ERROR'

export class SafeUrlError extends Error {
  readonly code: SafeUrlErrorCode

  constructor(code: SafeUrlErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SafeUrlError'
    this.code = code
  }
}

export interface ResolvedAddress {
  address: string
  family: 4 | 6
}

export type DnsResolver = (hostname: string) => Promise<ResolvedAddress[]>

export interface ValidatedPublicUrl {
  url: URL
  addresses: ResolvedAddress[]
}

export interface SafeFetchOptions {
  timeoutMs?: number
  maxBytes?: number
  maxRedirects?: number
  resolver?: DnsResolver
  userAgent?: string
}

export interface SafeFetchResult {
  body: string
  bytes: number
  contentType: string
  finalUrl: string
}

const blockedIpv4Addresses = new BlockList()
const blockedIpv6Addresses = new BlockList()

for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4]
] as const) {
  blockedIpv4Addresses.addSubnet(network, prefix, 'ipv4')
}

for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['::ffff:0:0', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8]
] as const) {
  blockedIpv6Addresses.addSubnet(network, prefix, 'ipv6')
}

const defaultResolver: DnsResolver = async (hostname) => {
  const results = await dnsLookup(hostname, { all: true, verbatim: true })
  return results.map((result) => ({ address: result.address, family: result.family === 6 ? 6 : 4 }))
}

function normalizeHostname(hostname: string): string {
  const withoutBrackets = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
  return withoutBrackets.replace(/\.$/, '').toLowerCase()
}

export function isBlockedIpAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) {
    return blockedIpv4Addresses.check(address, 'ipv4')
  }

  if (family === 6) {
    return blockedIpv6Addresses.check(address, 'ipv6')
  }

  return true
}

function isBlockedHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === 'local' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'home.arpa' ||
    hostname.endsWith('.home.arpa')
  )
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      rejectPromise(new SafeUrlError('DNS_TIMEOUT', '域名解析超时'))
    }, timeoutMs)

    promise.then(
      (value) => {
        clearTimeout(timer)
        resolvePromise(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        rejectPromise(error)
      }
    )
  })
}

export async function validatePublicHttpUrl(
  input: string | URL,
  options: Pick<SafeFetchOptions, 'resolver' | 'timeoutMs'> = {}
): Promise<ValidatedPublicUrl> {
  let url: URL
  try {
    url = input instanceof URL ? new URL(input.href) : new URL(input)
  } catch (error) {
    throw new SafeUrlError('INVALID_URL', '网页地址无效', { cause: error })
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SafeUrlError('UNSUPPORTED_PROTOCOL', '仅允许访问 http/https 网页')
  }

  if (url.username || url.password) {
    throw new SafeUrlError('CREDENTIALS_NOT_ALLOWED', '网页地址不能包含用户名或密码')
  }

  const hostname = normalizeHostname(url.hostname)
  if (!hostname || isBlockedHostname(hostname)) {
    throw new SafeUrlError('BLOCKED_HOST', '不允许访问本机或内部网络地址')
  }

  let addresses: ResolvedAddress[]
  const literalFamily = isIP(hostname)

  if (literalFamily === 4 || literalFamily === 6) {
    addresses = [{ address: hostname, family: literalFamily }]
  } else {
    try {
      addresses = await withTimeout(
        (options.resolver ?? defaultResolver)(hostname),
        Math.max(1, options.timeoutMs ?? DEFAULT_WEB_TIMEOUT_MS)
      )
    } catch (error) {
      if (error instanceof SafeUrlError) {
        throw error
      }
      throw new SafeUrlError('DNS_FAILED', '无法解析网页域名', { cause: error })
    }
  }

  if (addresses.length === 0) {
    throw new SafeUrlError('DNS_FAILED', '网页域名没有可用地址')
  }

  for (const result of addresses) {
    if (isIP(result.address) !== result.family || isBlockedIpAddress(result.address)) {
      throw new SafeUrlError('BLOCKED_ADDRESS', '网页域名解析到了本机、私网或保留地址')
    }
  }

  return { url, addresses }
}

function requestToPinnedAddress(
  validated: ValidatedPublicUrl,
  remainingMs: number,
  userAgent: string
): Promise<IncomingMessage> {
  const { url, addresses } = validated
  const selected = addresses[0]
  if (!selected) {
    return Promise.reject(new SafeUrlError('DNS_FAILED', '网页域名没有可用地址'))
  }

  const hostname = normalizeHostname(url.hostname)
  const options: RequestOptions & { servername?: string } = {
    protocol: url.protocol,
    hostname: selected.address,
    port: url.port || undefined,
    method: 'GET',
    path: `${url.pathname}${url.search}`,
    headers: {
      accept: 'text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9',
      'accept-encoding': 'identity',
      host: url.host,
      'user-agent': userAgent
    },
    servername: hostname
  }

  return new Promise((resolvePromise, rejectPromise) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(options, resolvePromise)
    request.once('error', (error) => {
      if (error instanceof SafeUrlError) {
        rejectPromise(error)
        return
      }
      rejectPromise(new SafeUrlError('NETWORK_ERROR', '网页请求失败', { cause: error }))
    })
    request.setTimeout(remainingMs, () => {
      request.destroy(new SafeUrlError('REQUEST_TIMEOUT', '网页请求超时'))
    })
    request.end()
  })
}

function ensureSupportedContentType(contentType: string): void {
  if (!contentType) {
    return
  }

  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  const supported =
    mediaType.startsWith('text/') || mediaType === 'application/xhtml+xml' || mediaType === 'application/xml'

  if (!supported) {
    throw new SafeUrlError('UNSUPPORTED_CONTENT_TYPE', '网页响应不是可索引的文本内容')
  }
}

export async function readBoundedBody(response: IncomingMessage, maxBytes: number, deadline: number): Promise<Buffer> {
  const declaredLength = Number(response.headers['content-length'])
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    response.destroy()
    throw new SafeUrlError('RESPONSE_TOO_LARGE', `网页响应不能超过 ${maxBytes} 字节`)
  }

  const chunks: Buffer[] = []
  let received = 0
  const remainingMs = deadline - Date.now()
  if (remainingMs <= 0) {
    response.destroy()
    throw new SafeUrlError('REQUEST_TIMEOUT', '网页请求超时')
  }

  const timeout = setTimeout(() => {
    response.destroy(new SafeUrlError('REQUEST_TIMEOUT', '网页请求超时'))
  }, remainingMs)

  try {
    for await (const chunk of response) {
      if (Date.now() >= deadline) {
        throw new SafeUrlError('REQUEST_TIMEOUT', '网页请求超时')
      }

      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
      received += buffer.byteLength
      if (received > maxBytes) {
        response.destroy()
        throw new SafeUrlError('RESPONSE_TOO_LARGE', `网页响应不能超过 ${maxBytes} 字节`)
      }
      chunks.push(buffer)
    }
  } catch (error) {
    if (error instanceof SafeUrlError) {
      throw error
    }
    throw new SafeUrlError('NETWORK_ERROR', '读取网页响应失败', { cause: error })
  } finally {
    clearTimeout(timeout)
  }

  return Buffer.concat(chunks, received)
}

export async function fetchPublicText(input: string | URL, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = Math.min(DEFAULT_WEB_TIMEOUT_MS, Math.max(1, options.timeoutMs ?? DEFAULT_WEB_TIMEOUT_MS))
  const maxBytes = Math.min(DEFAULT_WEB_MAX_BYTES, Math.max(1, options.maxBytes ?? DEFAULT_WEB_MAX_BYTES))
  const maxRedirects = Math.min(
    DEFAULT_WEB_MAX_REDIRECTS,
    Math.max(0, options.maxRedirects ?? DEFAULT_WEB_MAX_REDIRECTS)
  )
  const deadline = Date.now() + timeoutMs
  let current = input instanceof URL ? new URL(input.href) : input

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      throw new SafeUrlError('REQUEST_TIMEOUT', '网页请求超时')
    }

    const validated = await validatePublicHttpUrl(current, {
      resolver: options.resolver,
      timeoutMs: remainingMs
    })
    const response = await requestToPinnedAddress(
      validated,
      remainingMs,
      options.userAgent ?? 'Kivo/0.1 local-knowledge-importer'
    )
    const status = response.statusCode ?? 0

    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = response.headers.location
      response.resume()
      if (!location) {
        throw new SafeUrlError('INVALID_REDIRECT', '网页重定向缺少目标地址')
      }
      if (redirectCount >= maxRedirects) {
        throw new SafeUrlError('TOO_MANY_REDIRECTS', '网页重定向次数过多')
      }

      try {
        current = new URL(location, validated.url)
      } catch (error) {
        throw new SafeUrlError('INVALID_REDIRECT', '网页重定向地址无效', { cause: error })
      }
      continue
    }

    if (status < 200 || status >= 300) {
      response.resume()
      throw new SafeUrlError('HTTP_ERROR', `网页请求失败（HTTP ${status || '未知'}）`)
    }

    const contentEncoding = String(response.headers['content-encoding'] ?? 'identity').toLowerCase()
    if (contentEncoding !== 'identity') {
      response.destroy()
      throw new SafeUrlError('UNSUPPORTED_CONTENT_TYPE', '网页返回了不受支持的压缩格式')
    }

    const contentType = String(response.headers['content-type'] ?? '')
    ensureSupportedContentType(contentType)
    const body = await readBoundedBody(response, maxBytes, deadline)
    return {
      body: body.toString('utf8'),
      bytes: body.byteLength,
      contentType,
      finalUrl: validated.url.href
    }
  }

  throw new SafeUrlError('TOO_MANY_REDIRECTS', '网页重定向次数过多')
}
