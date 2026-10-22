import { useRef, useState } from 'react'
import type { DesktopState } from '../../src/desktop/contracts.js'
import { runtimeClient } from '../runtime-client.js'

type MaintenanceOperation = 'backup' | 'backup-remove' | 'restore'
type LocalState = DesktopState['local'] & {
  maintenance?: { operation: string; phase: string; detail: string }
  lastBackup?: { directory: string; recordedAt: string }
}

export function LocalMaintenance({
  local,
  disabled,
  onBusyChange,
  onComplete
}: {
  local: LocalState
  disabled: boolean
  onBusyChange(busy: boolean): void
  onComplete(): Promise<void>
}) {
  const [passphrase, setPassphrase] = useState(''),
    [confirmation, setConfirmation] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const running = useRef(false)
  const blocked = disabled || busy || Boolean(local.maintenance)
  const passwordReady = passphrase.length >= 12
  const backupReady = passwordReady && confirmation === passphrase
  const maintain = async (operation: MaintenanceOperation) => {
    if (
      running.current ||
      blocked ||
      !passwordReady ||
      (operation !== 'restore' && !backupReady) ||
      (operation === 'restore'
        ? local.state !== 'uninstalled'
        : local.state !== 'available')
    )
      return
    running.current = true
    setBusy(true)
    onBusyChange(true)
    setError('')
    try {
      await runtimeClient.localMaintenance({ operation, passphrase })
      await onComplete()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '本机维护未完成。')
    } finally {
      setPassphrase('')
      setConfirmation('')
      running.current = false
      setBusy(false)
      onBusyChange(false)
    }
  }
  return (
    <details
      className="runtime-probes"
      onToggle={(event) => {
        if (!event.currentTarget.open) {
          setPassphrase('')
          setConfirmation('')
        }
      }}
    >
      <summary>备份、恢复与移除</summary>
      <p>
        备份会停止本机任务，包含环境中的证据和密钥。请妥善保存密码，恢复时需要输入。
        保存位置或完整备份目录由系统窗口选择。
      </p>
      <p className="note">
        移除前会再次确认，SSH
        环境不受影响。恢复仅支持原平台、架构和安装位置，且该位置尚未准备本机环境；已有环境请先备份并移除。
        恢复不会重新执行任务与审批；连接后仍需核验材料和执行保护。
      </p>
      <div className="runtime-fields">
        <label>
          备份密码（至少 12 个字符）
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            minLength={12}
            maxLength={1024}
            disabled={blocked}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
        </label>
        {local.state === 'available' && (
          <label>
            再次输入备份密码
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              minLength={12}
              maxLength={1024}
              disabled={blocked}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
        )}
      </div>
      {local.state === 'available' &&
        confirmation &&
        confirmation !== passphrase && (
          <p className="note">两次输入的密码不一致。</p>
        )}
      <div className="row">
        <button
          type="button"
          disabled={blocked || !backupReady || local.state !== 'available'}
          onClick={() => void maintain('backup')}
        >
          加密备份
        </button>
        <button
          type="button"
          disabled={blocked || !backupReady || local.state !== 'available'}
          onClick={() => void maintain('backup-remove')}
        >
          备份后移除本机环境
        </button>
        <button
          type="button"
          disabled={blocked || !passwordReady || local.state !== 'uninstalled'}
          onClick={() => void maintain('restore')}
        >
          从备份恢复
        </button>
      </div>
      {(busy || local.maintenance) && (
        <p role="status" aria-live="polite">
          {local.maintenance?.detail ?? '正在处理本机维护，请稍候…'}
        </p>
      )}
      {local.lastBackup && (
        <p role="status">
          上次备份：{local.lastBackup.directory}
          <br />
          保存时间：{local.lastBackup.recordedAt}
        </p>
      )}
      {error && (
        <p role="alert" className="runtime-error">
          {error}
        </p>
      )}
    </details>
  )
}
