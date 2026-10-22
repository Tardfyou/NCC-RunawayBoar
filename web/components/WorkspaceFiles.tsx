import { useEffect, useRef, useState } from 'react'
import { runtimeClient } from '../runtime-client.js'
import type {
  MaterialBatch,
  MaterialSnapshot
} from '../../src/service/files-schema.js'
import type { TaskView } from '../../src/service/protocol.js'

function textPreview(encoded: string) {
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return /[\u0000-\u0008]/u.test(text)
      ? '二进制内容，不作文本预览。'
      : text.slice(0, 16_384) + (text.length > 16_384 ? '\n…预览已截断' : '')
  } catch {
    return '二进制内容，不作文本预览。'
  }
}
export function WorkspaceFiles({
  connectionId,
  workspaceId,
  modelId,
  task,
  selected,
  onSelect,
  readOnly
}: {
  connectionId: string
  workspaceId: string
  modelId: string
  task: TaskView | null
  selected: string[]
  onSelect(value: string[]): void
  readOnly: boolean
}) {
  const [batches, setBatches] = useState<MaterialBatch[]>([]),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  const [diff, setDiff] = useState<{
    batch: MaterialBatch
    snapshot: MaterialSnapshot
    originals: { name: string; base64: string }[]
  } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const visibleIds = task?.materialIds ?? selected
  const reload = async () => {
    const value = (await runtimeClient.api(connectionId, {
      operation: 'materials',
      workspaceId,
      modelId
    })) as { batches: MaterialBatch[] }
    setBatches(value.batches)
  }
  useEffect(() => {
    let active = true
    setDiff(null)
    setMessage('')
    setBatches([])
    void runtimeClient
      .api(connectionId, { operation: 'materials', workspaceId, modelId })
      .then((result) => {
        if (active) setBatches((result as { batches: MaterialBatch[] }).batches)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [connectionId, workspaceId, modelId])
  useEffect(() => {
    setDiff(null)
  }, [task?.id, task?.state])
  const act = async (operation: () => Promise<void>) => {
    setBusy(true)
    setMessage('')
    try {
      await operation()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '文件操作未完成。')
    } finally {
      setBusy(false)
      void reload().catch(() => {})
    }
  }
  const uploaded = async (batch: MaterialBatch | null) => {
    if (batch) {
      await reload()
      onSelect(
        [...selected.filter((id) => id !== batch.id), batch.id].slice(-8)
      )
      setMessage('材料已传入当前 Linux 工作区，可随新对话选用。')
    }
  }
  return (
    <details className="runtime-probes runtime-files">
      <summary>
        工作区材料{visibleIds.length ? ` · ${visibleIds.length} 批已关联` : ''}
      </summary>
      <p>
        选定文件传入当前 Linux 环境，任务结束后查看差异并逐个导出。每个文件最多
        1 MiB，每批最多 32 个、合计 4 MiB。
      </p>
      {!task && (
        <>
          <button
            type="button"
            disabled={busy || readOnly}
            onClick={() =>
              void act(async () => {
                if (runtimeClient.importFiles)
                  await uploaded(
                    await runtimeClient.importFiles({
                      connectionId,
                      workspaceId,
                      modelId,
                      requestId: crypto.randomUUID()
                    })
                  )
                else input.current?.click()
              })
            }
          >
            选择文件并导入
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const chosen = Array.from(event.target.files ?? [])
              event.target.value = ''
              void act(async () => {
                if (
                  !chosen.length ||
                  chosen.length > 32 ||
                  chosen.some((file) => file.size > 1_048_576) ||
                  chosen.reduce((n, file) => n + file.size, 0) > 4_194_304
                )
                  throw new Error('文件数量或大小超过限制。')
                const files = await Promise.all(
                  chosen.map(async (file) => {
                    const bytes = new Uint8Array(await file.arrayBuffer()),
                      sha256 = Array.from(
                        new Uint8Array(
                          await crypto.subtle.digest('SHA-256', bytes)
                        ),
                        (n) => n.toString(16).padStart(2, '0')
                      ).join('')
                    let raw = ''
                    for (let at = 0; at < bytes.length; at += 8192)
                      raw += String.fromCharCode(
                        ...bytes.subarray(at, at + 8192)
                      )
                    return { name: file.name, sha256, base64: btoa(raw) }
                  })
                )
                await uploaded(
                  (await runtimeClient.api(connectionId, {
                    operation: 'upload-materials',
                    input: {
                      requestId: crypto.randomUUID(),
                      workspaceId,
                      modelId,
                      files
                    }
                  })) as MaterialBatch
                )
              })
            }}
          />
        </>
      )}
      {batches
        .filter((batch) => !task || visibleIds.includes(batch.id))
        .map((batch) => (
          <div className="runtime-file-batch" key={batch.id}>
            {!task && (
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(batch.id)}
                  disabled={
                    readOnly ||
                    batch.state === 'unconfirmed' ||
                    (!selected.includes(batch.id) && selected.length >= 8)
                  }
                  onChange={(event) =>
                    onSelect(
                      event.target.checked
                        ? [...selected, batch.id]
                        : selected.filter((id) => id !== batch.id)
                    )
                  }
                />{' '}
                随新对话使用
              </label>
            )}
            <p>
              <code>{batch.directory}</code>
            </p>
            {batch.state === 'unconfirmed' && (
              <p role="status">
                导入尚未确认完成，不能选作任务材料。目录可能已部分创建；请核验原操作，不会自动重放导入。
              </p>
            )}
            <ul>
              {batch.files.map((file) => (
                <li key={file.name}>
                  {file.name} · {file.bytes} 字节
                </li>
              ))}
            </ul>
            {task &&
              !['queued', 'running', 'stopping'].includes(task.state) && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      setDiff(
                        (await runtimeClient.api(connectionId, {
                          operation: 'material-diff',
                          taskId: task.id,
                          batchId: batch.id
                        })) as typeof diff
                      )
                    })
                  }
                >
                  查看此批文件差异
                </button>
              )}
          </div>
        ))}
      {diff && (
        <div className="runtime-file-diff">
          {diff.snapshot.missing.map((name) => (
            <p key={name}>客体中已移除：{name}（本机文件保留）</p>
          ))}
          {diff.snapshot.files.map((file) => (
            <article key={file.name}>
              <h4>
                {file.name} ·{' '}
                {
                  { unchanged: '未改变', modified: '已修改', created: '新增' }[
                    file.state
                  ]
                }
              </h4>
              <p className="muted">
                {file.bytes} 字节 · SHA-256 <code>{file.sha256}</code>
              </p>
              <details>
                <summary>内容与基础版本</summary>
                <div className="runtime-diff-columns">
                  <div>
                    <strong>导入时</strong>
                    <pre>
                      {diff.originals.find((item) => item.name === file.name)
                        ? textPreview(
                            diff.originals.find(
                              (item) => item.name === file.name
                            )!.base64
                          )
                        : '新增文件'}
                    </pre>
                  </div>
                  <div>
                    <strong>当前工作区</strong>
                    <pre>{textPreview(file.base64)}</pre>
                  </div>
                </div>
              </details>
              {file.state !== 'unchanged' && (
                <div className="row">
                  {[false, true].map((saveAs) => (
                    <button
                      key={String(saveAs)}
                      disabled={busy || readOnly || !runtimeClient.exportFile}
                      onClick={() =>
                        void act(async () => {
                          const result = await runtimeClient.exportFile!({
                            connectionId,
                            taskId: task!.id,
                            batchId: diff.batch.id,
                            name: file.name,
                            sha256: file.sha256,
                            saveAs
                          })
                          setMessage(
                            result.status === 'written'
                              ? '文件已导出。'
                              : result.status === 'unknown'
                                ? '导出结果待核验，请检查本机文件；不会自动重试。'
                                : '已取消导出。'
                          )
                        })
                      }
                    >
                      {saveAs ? '另存文件' : '导出文件'}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
          {!runtimeClient.exportFile && (
            <p className="muted">受保护宿主导出请使用桌面应用。</p>
          )}
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
