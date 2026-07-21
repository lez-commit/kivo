export class ToolApprovalService {
  private readonly pending = new Map<string, { resolve: (allowed: boolean) => void; timer: NodeJS.Timeout }>()

  wait(requestId: string, toolCallId: string, signal?: AbortSignal): Promise<boolean> {
    const key = `${requestId}:${toolCallId}`
    return new Promise<boolean>((resolve) => {
      const finish = (allowed: boolean): void => {
        const entry = this.pending.get(key)
        if (!entry) return
        clearTimeout(entry.timer)
        this.pending.delete(key)
        resolve(allowed)
      }
      const timer = setTimeout(() => finish(false), 120_000)
      this.pending.set(key, { resolve: finish, timer })
      signal?.addEventListener('abort', () => finish(false), { once: true })
    })
  }

  respond(requestId: string, toolCallId: string, allowed: boolean): void {
    this.pending.get(`${requestId}:${toolCallId}`)?.resolve(allowed)
  }

  cancelRequest(requestId: string): void {
    for (const [key, pending] of this.pending) {
      if (key.startsWith(`${requestId}:`)) pending.resolve(false)
    }
  }

  dispose(): void {
    for (const pending of this.pending.values()) pending.resolve(false)
  }
}
