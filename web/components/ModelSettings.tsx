import { useEffect, useState } from 'react'
import { runtimeClient } from '../runtime-client.js'

export function ModelSettings({
  connectionId,
  workspaceId,
  modelId,
  readOnly,
  onSaved
}: {
  connectionId: string
  workspaceId: string
  modelId: string
  readOnly: boolean
  onSaved(): Promise<void>
}) {
  const [configurable, setConfigurable] = useState(false),
    [hasCredential, setHasCredential] = useState(false)
  const [endpoint, setEndpoint] = useState(''),
    [provider, setProvider] = useState('compatible'),
    [model, setModel] = useState(''),
    [tokens, setTokens] = useState(4096),
    [apiKey, setApiKey] = useState('')
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    setConfigurable(false)
    setHasCredential(false)
    setApiKey('')
    setMessage('')
    void runtimeClient
      .api(connectionId, { operation: 'model', workspaceId, modelId })
      .then((value) => {
        if (!active) return
        const result = value as {
          configurable: boolean
          settings: {
            endpoint: string
            provider: string
            model: string
            maxOutputTokens: number
            hasCredential: boolean
          } | null
        }
        setConfigurable(result.configurable)
        setEndpoint(result.settings?.endpoint ?? '')
        setProvider(result.settings?.provider ?? 'compatible')
        setModel(result.settings?.model ?? '')
        setTokens(result.settings?.maxOutputTokens ?? 4096)
        setHasCredential(Boolean(result.settings?.hasCredential))
      })
      .catch(() => {
        if (active) setMessage('模型设置暂不可用。')
      })
    return () => {
      active = false
    }
  }, [connectionId, workspaceId, modelId])
  return (
    <details className="runtime-probes runtime-model-settings">
      <summary>模型设置{hasCredential ? ' · 已保存凭据' : ''}</summary>
      {configurable ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setBusy(true)
            setMessage('')
            void runtimeClient
              .api(connectionId, {
                operation: 'save-model',
                workspaceId,
                modelId,
                input: {
                  endpoint,
                  provider,
                  model,
                  maxOutputTokens: tokens,
                  ...(apiKey ? { apiKey } : {})
                }
              })
              .then(() => {
                setApiKey('')
                setHasCredential(true)
                setMessage('已保存，应用于后续新对话。尚未调用模型验证。')
                return onSaved()
              })
              .catch((error) => setMessage(error.message))
              .finally(() => setBusy(false))
          }}
        >
          <p>
            兼容 Chat Completions 的服务地址。凭据保存在当前 Linux
            环境，已有对话继续使用原配置。
          </p>
          <div className="runtime-fields">
            <label>
              模型地址
              <input
                type="url"
                value={endpoint}
                required
                maxLength={2048}
                placeholder="https://example.com/v1/chat/completions"
                onChange={(event) => setEndpoint(event.target.value)}
              />
            </label>
            <label>
              服务名称
              <input
                value={provider}
                required
                maxLength={128}
                onChange={(event) => setProvider(event.target.value)}
              />
            </label>
            <label>
              模型名称
              <input
                value={model}
                required
                maxLength={128}
                onChange={(event) => setModel(event.target.value)}
              />
            </label>
            <label>
              最大输出 token
              <input
                type="number"
                min={1}
                max={8192}
                value={tokens}
                required
                onChange={(event) => setTokens(Number(event.target.value))}
              />
            </label>
            <label>
              API Key
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                minLength={16}
                maxLength={512}
                value={apiKey}
                required={!hasCredential}
                placeholder={
                  hasCredential ? '留空保留已保存凭据' : '当前服务的访问令牌'
                }
                onChange={(event) => setApiKey(event.target.value)}
              />
            </label>
          </div>
          <button type="submit" disabled={busy || readOnly}>
            {busy ? '保存中…' : '保存模型设置'}
          </button>
        </form>
      ) : (
        <p className="muted">此模型由当前服务管理员配置。</p>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
