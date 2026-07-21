import { createRequire } from 'node:module'
import Store from 'electron-store'
import type { PublicSettings, TestConnectionResult, ToolEnabledPreferences } from '../../shared/types'
import {
  secretSaveSchema,
  settingsSaveSchema,
  storedSettingsSchema,
  toolEnabledPreferencesSchema,
  toolSetEnabledSchema
} from '../../shared/schemas'
import {
  createChatProvider,
  testEmbeddingProviderConnection,
  type ProviderRuntimeConfig
} from './provider'

export type ProviderKind = 'chat' | 'embedding'

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export interface SettingsStorage {
  get<T>(key: string, defaultValue: T): T
  set(key: string, value: unknown): void
  delete(key: string): void
}

type EditableSettings = ReturnType<typeof storedSettingsSchema.parse>

interface StoredSettingsSchema {
  preferences: EditableSettings
  secrets: Partial<Record<ProviderKind, string>>
  toolPreferences: ToolEnabledPreferences
}

export interface SettingsServiceOptions {
  storage?: SettingsStorage
  safeStorage?: SafeStorageAdapter
  storeName?: string
}

export const DEFAULT_SETTINGS: EditableSettings = {
  chat: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini'
  },
  embedding: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'text-embedding-3-small'
  },
  temperature: 0.4,
  theme: 'light'
}

class ElectronSettingsStorage implements SettingsStorage {
  private readonly store: Store<StoredSettingsSchema>

  constructor(name: string) {
    this.store = new Store<StoredSettingsSchema>({
      name,
      defaults: {
        preferences: DEFAULT_SETTINGS,
        secrets: {},
        toolPreferences: {}
      }
    })
  }

  get<T>(key: string, defaultValue: T): T {
    return this.store.get(key, defaultValue) as T
  }

  set(key: string, value: unknown): void {
    this.store.set(key, value)
  }

  delete(key: string): void {
    this.store.delete(key as never)
  }
}

function loadElectronSafeStorage(): SafeStorageAdapter {
  const require = createRequire(import.meta.url)
  const electron = require('electron') as { safeStorage?: SafeStorageAdapter } | string
  if (typeof electron === 'string' || !electron.safeStorage) {
    throw new Error('Electron safeStorage 仅能在主进程中使用')
  }
  return electron.safeStorage
}

function mergeSettings(raw: unknown): EditableSettings {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_SETTINGS)
  }

  const value = raw as Partial<EditableSettings>
  const candidate = {
    ...DEFAULT_SETTINGS,
    ...value,
    chat: { ...DEFAULT_SETTINGS.chat, ...value.chat },
    embedding: { ...DEFAULT_SETTINGS.embedding, ...value.embedding }
  }
  const parsed = storedSettingsSchema.safeParse(candidate)
  return parsed.success ? parsed.data : structuredClone(DEFAULT_SETTINGS)
}

export class SettingsService {
  private readonly storage: SettingsStorage
  private readonly encryption: SafeStorageAdapter

  constructor(options: SettingsServiceOptions = {}) {
    this.storage = options.storage ?? new ElectronSettingsStorage(options.storeName ?? 'settings')
    this.encryption = options.safeStorage ?? loadElectronSafeStorage()
  }

  getPublicSettings(): PublicSettings {
    const settings = this.getEditableSettings()
    return {
      ...settings,
      chat: { ...settings.chat, hasApiKey: this.hasApiKey('chat') },
      embedding: { ...settings.embedding, hasApiKey: this.hasApiKey('embedding') }
    }
  }

  saveSettings(input: unknown): PublicSettings {
    const settings = {
      ...settingsSaveSchema.parse(input),
      authorizedRoot: this.getEditableSettings().authorizedRoot
    }
    this.storage.set('preferences', settings)
    return this.getPublicSettings()
  }

  setAuthorizedRoot(root?: string): PublicSettings {
    const current = this.getEditableSettings()
    const settings = storedSettingsSchema.parse({ ...current, authorizedRoot: root })
    this.storage.set('preferences', settings)
    return this.getPublicSettings()
  }

  getToolEnabledPreferences(): ToolEnabledPreferences {
    const parsed = toolEnabledPreferencesSchema.safeParse(
      this.storage.get<unknown>('toolPreferences', {})
    )
    return parsed.success ? structuredClone(parsed.data) : {}
  }

  setToolEnabled(input: unknown): ToolEnabledPreferences {
    const { name, enabled } = toolSetEnabledSchema.parse(input)
    const preferences = toolEnabledPreferencesSchema.parse({
      ...this.getToolEnabledPreferences(),
      [name]: enabled
    })
    this.storage.set('toolPreferences', preferences)
    return structuredClone(preferences)
  }

  setApiKey(input: unknown): PublicSettings {
    const { provider, apiKey } = secretSaveSchema.parse(input)
    const key = apiKey.trim()
    if (!key) {
      this.storage.delete(`secrets.${provider}`)
      return this.getPublicSettings()
    }
    if (!this.encryption.isEncryptionAvailable()) {
      throw new Error('系统安全存储当前不可用，API Key 未保存')
    }
    const encrypted = this.encryption.encryptString(key).toString('base64')
    this.storage.set(`secrets.${provider}`, encrypted)
    return this.getPublicSettings()
  }

  clearApiKey(provider: ProviderKind): PublicSettings {
    const parsed = secretSaveSchema.shape.provider.parse(provider)
    this.storage.delete(`secrets.${parsed}`)
    return this.getPublicSettings()
  }

  hasApiKey(provider: ProviderKind): boolean {
    return this.readEncryptedSecret(provider).length > 0
  }

  /** Main-process only. Never bridge this result to the renderer. */
  getApiKey(provider: ProviderKind): string {
    const encrypted = this.readEncryptedSecret(provider)
    if (!encrypted) return ''
    if (!this.encryption.isEncryptionAvailable()) {
      throw new Error('系统安全存储当前不可用，无法读取 API Key')
    }
    try {
      return this.encryption.decryptString(Buffer.from(encrypted, 'base64'))
    } catch {
      throw new Error('API Key 无法解密，请重新保存')
    }
  }

  /** Main-process only. Includes the decrypted key for provider construction. */
  getProviderRuntimeConfig(provider: ProviderKind): ProviderRuntimeConfig {
    const settings = this.getEditableSettings()
    return {
      ...settings[provider],
      apiKey: this.getApiKey(provider),
      temperature: provider === 'chat' ? settings.temperature : 0
    }
  }

  async testChatConnection(signal?: AbortSignal): Promise<TestConnectionResult> {
    const provider = createChatProvider(this.getProviderRuntimeConfig('chat'))
    return provider.testConnection(signal)
  }

  testEmbeddingConnection(signal?: AbortSignal): Promise<TestConnectionResult> {
    return testEmbeddingProviderConnection(this.getProviderRuntimeConfig('embedding'), signal)
  }

  testConnection(provider: ProviderKind, signal?: AbortSignal): Promise<TestConnectionResult> {
    const parsed = secretSaveSchema.shape.provider.parse(provider)
    return parsed === 'chat' ? this.testChatConnection(signal) : this.testEmbeddingConnection(signal)
  }

  private getEditableSettings(): EditableSettings {
    return mergeSettings(this.storage.get<unknown>('preferences', DEFAULT_SETTINGS))
  }

  private readEncryptedSecret(provider: ProviderKind): string {
    const value = this.storage.get<unknown>(`secrets.${provider}`, '')
    return typeof value === 'string' ? value : ''
  }
}
