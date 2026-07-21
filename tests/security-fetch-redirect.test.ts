import { EventEmitter } from 'node:events'
import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'
import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'

const requestMock = vi.hoisted(() => vi.fn())

vi.mock('node:http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:http')>()
  return { ...actual, request: requestMock }
})

vi.mock('node:https', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:https')>()
  return { ...actual, request: requestMock }
})

import { fetchPublicText, type DnsResolver } from '../src/main/security/safe-url'

function redirectResponse(location: string): IncomingMessage {
  const response = Readable.from([]) as IncomingMessage
  response.statusCode = 302
  response.headers = { location }
  return response
}

describe('safe web redirects', () => {
  it('pins the request to the validated address and rejects a redirect to a private host', async () => {
    requestMock.mockImplementation(
      (options: RequestOptions, callback: (response: IncomingMessage) => void): ClientRequest => {
        const request = new EventEmitter() as ClientRequest
        request.setTimeout = vi.fn(() => request)
        request.end = vi.fn(() => {
          callback(redirectResponse('http://127.0.0.1/private'))
          return request
        })
        return request
      }
    )
    const resolver: DnsResolver = async () => [{ address: '8.8.8.8', family: 4 }]

    await expect(fetchPublicText('http://public.test/start', { resolver })).rejects.toMatchObject({
      code: 'BLOCKED_ADDRESS'
    })

    expect(requestMock).toHaveBeenCalledTimes(1)
    expect(requestMock.mock.calls[0]?.[0]).toMatchObject({
      hostname: '8.8.8.8',
      headers: { host: 'public.test' }
    })
  })
})
