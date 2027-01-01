import { useEffect, useState } from 'react'
import { LuFile, LuGitBranch } from 'react-icons/lu'
import type { BranchInfo as BranchInfoData, DiffFile } from '../shared/api'
import { useInfoPane } from './InfoPaneContext'

const STATUS_LABEL: Record<string, string> = { M: 'M', A: 'A', D: 'D' }

export function BranchInfo(): React.ReactNode {
  const { api, folder, refresh, openFile } = useInfoPane()
  const [info, setInfo] = useState<BranchInfoData | null>(null)
  const [files, setFiles] = useState<DiffFile[]>([])
  const [hovered, setHovered] = useState<string | null>(null)

  useEffect(() => {
    if (!folder) { setInfo(null); setFiles([]); return }
    void api.branchInfo(folder).then(setInfo)
    void api.reviewDiff(folder).then(setFiles)
  }, [api, folder, refresh])

  if (!folder) return null

  return (
    <div className="branch-info">
      <div className="branch-info-row">
        <LuGitBranch size={13} className="branch-info-icon" aria-hidden />
        <span className="branch-info-name">{info?.branch ?? '—'}</span>
        {(info?.ahead ?? 0) > 0 && (
          <span className="branch-info-ahead" title="Commits ahead of upstream">
            +{info!.ahead}
          </span>
        )}
        {(info?.behind ?? 0) > 0 && (
          <span className="branch-info-behind" title="Commits behind upstream">
            -{info!.behind}
          </span>
        )}
      </div>
      {files.length > 0 && (
        <div className="branch-info-files" role="list" aria-label="Changed files">
          {files.map((f) => (
            <div
              key={f.path}
              className="branch-info-file"
              role="listitem"
              onMouseEnter={() => setHovered(f.path)}
              onMouseLeave={() => setHovered(null)}
            >
              <LuFile size={12} className="branch-info-file-icon" aria-hidden />
              <span className="branch-info-file-path" title={f.path}>
                {f.path.split('/').pop() ?? f.path}
              </span>
              <span className={`branch-info-status branch-info-status-${f.status}`} aria-label={STATUS_LABEL[f.status] ?? f.status}>
                {f.status}
              </span>
              {hovered === f.path && (
                <button
                  type="button"
                  className="branch-info-open"
                  onClick={() => openFile(f.path)}
                  aria-label={`Open ${f.path}`}
                >
                  Open
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
