import type { IncomingMessage } from 'node:http'
import { PassThrough, Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { readBoundedBody } from '../src/main/security/safe-url'

function responseFrom(chunks: Array<string | Buffer>, headers: IncomingMessage['headers'] = {}): IncomingMessage {
  const response = Readable.from(chunks) as IncomingMessage
  response.headers = headers
  return response
}

describe('safe web response limits', () => {
  it('rejects a declared content length over the configured limit', async () => {
    const response = responseFrom([], { 'content-length': '11' })

    await expect(readBoundedBody(response, 10, Date.now() + 1_000)).rejects.toMatchObject({
      code: 'RESPONSE_TOO_LARGE'
    })
  })

  it('rejects a streamed body that exceeds the configured limit', async () => {
    const response = responseFrom(['12345', '678901'])

    await expect(readBoundedBody(response, 10, Date.now() + 1_000)).rejects.toMatchObject({
      code: 'RESPONSE_TOO_LARGE'
    })
  })

  it('aborts a response that does not finish before the deadline', async () => {
    const response = new PassThrough() as unknown as IncomingMessage
    response.headers = {}

    await expect(readBoundedBody(response, 10, Date.now() + 20)).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT'
    })
  })
})
