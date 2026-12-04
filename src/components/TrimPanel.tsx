import { useMemo, useState } from 'react'
import type { Parameters } from '../core/types'
import { rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import MetricsStrip from './MetricsStrip'
import {
  TRIM_STEP_DEFAULT,
  TRIM_TOLERANCE_DEFAULT,
  defaultTrimCap,
  trimAnchorSet,
  trimCapPresets,
  trimCapacity,
  trimStatusText,
} from '../domain/trim'

type Props = { parameters: Parameters }

function NumberDraft({ id, label, testId, value, onChange, min, max, step, disabled }: {
  id: string; label: string; testId: string; value: string
  onChange: (value: string) => void; min?: number; max?: number; step?: number
  disabled?: boolean
}) {
  return <label className="field trim-option"><span>{label}</span>
    <input id={id} data-testid={testId} type="number" inputMode="decimal" value={value}
      min={min} max={max} step={step ?? 'any'} disabled={disabled}
      onChange={event => onChange(event.target.value)} />
  </label>
}

function MeasureCell({ pointId, preset, disabled, onConfirm }: {
  pointId: string; preset: string; disabled: boolean
  onConfirm: (pointId: string, value: string) => string
}) {
  const [draft, setDraft] = useState(preset)
  const [error, setError] = useState('')
  return <div className="trim-measure">
    <input data-testid={'trim-measure-' + pointId} type="number" step="0.1" min={0} max={1000}
      aria-label={'复尺内径 ' + pointId} value={draft} disabled={disabled}
      onChange={event => { setDraft(event.target.value); setError('') }} />
    <Button className="small-button" primary disabled={disabled || draft.trim() === ''}
      testId={'trim-confirm-' + pointId}
      onClick={() => { const message = onConfirm(pointId, draft); setError(message) }}>保存复尺</Button>
    {error && <small className="trim-cell-error" role="alert">{error}</small>}
  </div>
}

export default function TrimPanel({ parameters }: Props) {
  const { items, role, trim: session } = useWorkspace()
  const editable = role === 'operator'
  const [error, setError] = useState('')
  const [stepDraft, setStepDraft] = useState(String(TRIM_STEP_DEFAULT))
  const [toleranceDraft, setToleranceDraft] = useState(String(TRIM_TOLERANCE_DEFAULT))
  const [capDrafts, setCapDrafts] = useState<Record<string, string>>({})
  const [confirmReset, setConfirmReset] = useState(false)

  const anchorSet = useMemo(() => trimAnchorSet(items), [items])
  const basis = useMemo(() => ({
    shrink: Number(parameters.shrink),
    freeboard: Number(parameters.freeboard),
    target: Number(parameters.target),
  }), [parameters.shrink, parameters.freeboard, parameters.target])
  const basisValid = [basis.shrink, basis.freeboard, basis.target].every(Number.isFinite)
    && basis.shrink >= 0 && basis.shrink < 100 && basis.freeboard >= 0 && basis.target > 0
  const liveVolume = useMemo(
    () => (anchorSet.profile.length >= 2 && basisValid ? trimCapacity(anchorSet.profile, basis) : undefined),
    [anchorSet, basis, basisValid],
  )

  const capForDraft = (id: string, diameter: number) =>
    capDrafts[id] ?? String(trimCapPresets[id] ?? defaultTrimCap(diameter))

  function start() {
    const step = Number(stepDraft)
    const tolerance = Number(toleranceDraft)
    const caps: Record<string, number> = {}
    for (const id of anchorSet.candidateIds) {
      const point = anchorSet.profile.find(candidate => candidate.id === id)
      caps[id] = Number(capForDraft(id, point?.diameter ?? 0))
    }
    const message = workspace.trimStart({ basis, step, tolerance, caps })
    setError(message)
  }

  function confirmPoint(pointId: string, value: string) {
    const message = workspace.trimConfirm(pointId, value)
    if (message) setError(message)
    else setError('')
    return message
  }

  function confirmNextPlanned() {
    if (!session) return
    const latest = session.rounds[session.rounds.length - 1]
    const next = latest?.assignments
      .filter(assignment => !session.measurements.some(measurement => measurement.pointId === assignment.pointId))
      .sort((a, b) => a.height - b.height)[0]
    if (!next) return
    setError(workspace.trimConfirm(next.pointId, String(next.toDiameter)))
  }

  function reset() {
    if (!confirmReset) { setConfirmReset(true); return }
    setError(workspace.trimReset())
    setConfirmReset(false)
  }

  const latestRound = session?.rounds[session.rounds.length - 1]
  const cutById = new Map(session?.cuts.map(cut => [cut.pointId, cut]) ?? [])
  const nameById = new Map(items.map(item => [item.id, item.name]))

  return <section className="panel trim-panel" data-testid="trim-panel" aria-labelledby="trim-heading">
    <div className="trim-head">
      <div>
        <h2 id="trim-heading">内壁修坯排刀</h2>
        <p>湿坯烧后留边容量不足时，按刀具步长对其余内壁量点扩径；内底与口沿锚点不动，每个量点受各自内径上限约束。方案优先少动量点，动点相同则少切泥。</p>
      </div>
      {session
        ? <StatusPill tone={session.status === 'achieved' ? 'good' : session.status === 'blocked' ? 'warn' : 'neutral'} testId="trim-status">{trimStatusText(session)}</StatusPill>
        : <StatusPill tone={liveVolume !== undefined && liveVolume < basis.target ? 'warn' : 'good'} testId="trim-live-status">
          {liveVolume === undefined ? '参数待核对' : liveVolume < basis.target ? `当前试算 ${liveVolume.toFixed(1)} mL · 低于目标` : `当前试算 ${liveVolume.toFixed(1)} mL · 达标`}
        </StatusPill>}
    </div>

    {!session && <div className="trim-start">
      <div className="trim-basis-line">
        按上方演算参数排刀：缩率 <strong>{Number.isFinite(basis.shrink) ? basis.shrink : '—'}%</strong> ·
        留边 <strong>{Number.isFinite(basis.freeboard) ? basis.freeboard : '—'} mm</strong> ·
        目标 <strong>{Number.isFinite(basis.target) ? basis.target : '—'} mL</strong>
        {liveVolume !== undefined && <> · 当前烧后可用 <strong className={liveVolume < basis.target ? 'trim-deficit' : ''}>{liveVolume.toFixed(1)} mL</strong></>}
      </div>
      <div className="form-grid compact trim-options-grid">
        <NumberDraft id="trim-step" testId="trim-step" label="刀具步长（每刀扩径）" value={stepDraft}
          min={0.1} max={50} step={0.5} onChange={setStepDraft} disabled={!editable} />
        <NumberDraft id="trim-tolerance" testId="trim-tolerance" label="目标容差（± mL）" value={toleranceDraft}
          min={0} max={10000} step={1} onChange={setToleranceDraft} disabled={!editable} />
      </div>
      <div className="table-scroll trim-cap-scroll">
        <table className="trim-table" aria-label="可修量点与内径上限">
          <thead><tr><th scope="col">量点</th><th scope="col">高度 mm</th><th scope="col">当前内径 mm</th><th scope="col">内径上限 mm</th><th scope="col">锚点规则</th></tr></thead>
          <tbody>
            {anchorSet.profile.map(point => {
              const isAnchor = point.id === anchorSet.bottomId || point.id === anchorSet.rimId
              if (isAnchor) return <tr key={point.id} className="trim-anchor-row" data-testid={'trim-row-' + point.id}>
                <th scope="row">{point.name}</th><td>{point.height}</td><td>{point.diameter}</td><td>—</td>
                <td><StatusPill tone="neutral">{point.id === anchorSet.bottomId ? '内底 · 不动' : '口沿 · 不动'}</StatusPill></td>
              </tr>
              return <tr key={point.id} data-testid={'trim-row-' + point.id}>
                <th scope="row">{point.name}</th><td>{point.height}</td><td>{point.diameter}</td>
                <td><input data-testid={'trim-cap-' + point.id} type="number" min={point.diameter} max={1000} step={0.5}
                  aria-label={point.name + ' 内径上限'} value={capForDraft(point.id, point.diameter)} disabled={!editable}
                  onChange={event => setCapDrafts(previous => ({ ...previous, [point.id]: event.target.value }))} /></td>
                <td><small>可按步长扩径</small></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      <div className="actions action-row">
        <Button primary testId="trim-start" disabled={!editable || !basisValid} onClick={start}>排修内壁刀量</Button>
        {!editable && <p className="trim-role-hint">演示身份为{role === 'reviewer' ? '复核员' : '访客'}，切换到录入员后可排刀、记刀与录入复尺。</p>}
      </div>
      {error && <p className="feedback" role="alert" data-testid="trim-error">{error}</p>}
    </div>}

    {session && latestRound && <div className="trim-session" data-testid="trim-session" data-session-id={session.id}>
      <MetricsStrip metrics={[
        { label: '排刀前可用', value: latestRound.baselineVolume.toFixed(1) + ' mL', detail: '按本轮实测/基线轮廓试算' },
        { label: '方案预计可用', value: latestRound.projectedVolume.toFixed(1) + ' mL', detail: latestRound.outcome === 'planned' ? '排刀后烧后留边容量' : '当前轮廓容量' },
        { label: '目标容差带', value: `${latestRound.targetLow.toFixed(0)}–${latestRound.targetHigh.toFixed(0)}`, detail: `目标 ${session.basis.target} mL · ±${session.tolerance} mL` },
        { label: '本轮排刀', value: latestRound.outcome === 'planned' ? `${latestRound.movedCount} 点 / ${latestRound.totalSteps} 刀` : '无需排刀', detail: `步长 ${session.step} mm · 缩率 ${session.basis.shrink}% · 留边 ${session.basis.freeboard} mm` },
      ]} />

      <div className={'trim-banner trim-banner-' + session.status} data-testid={'trim-banner-' + session.status} role={session.status === 'blocked' ? 'alert' : undefined}>
        {session.status === 'achieved' && <><strong>已落入目标容差，修坯完成。</strong><span>{latestRound.message}</span></>}
        {session.status === 'blocked' && <><strong>凑不到目标容差，停修。</strong><span>{session.stopReason ?? latestRound.message}</span></>}
        {session.status === 'active' && <><strong>按方案逐点修坯并录入复尺。</strong><span>保存某点复尺后，旧刀量即失效，系统按实测重算余下刀量；已复尺的点不再下刀。</span></>}
      </div>

      <div className="table-scroll">
        <table className="trim-table trim-plan-table" aria-label="本轮排刀与复尺" data-testid="trim-plan-table">
          <thead><tr><th scope="col">量点</th><th scope="col">高度</th><th scope="col">当前内径</th><th scope="col">内径上限</th><th scope="col">本轮刀量</th><th scope="col">复尺 / 记刀</th></tr></thead>
          <tbody>
            {anchorSet.profile.map(point => {
              const isAnchor = point.id === anchorSet.bottomId || point.id === anchorSet.rimId
              const measurement = session.measurements.find(item => item.pointId === point.id)
              const cut = cutById.get(point.id)
              const assignment = latestRound.assignments.find(item => item.pointId === point.id)
              const effectiveDiameter = measurement?.diameter ?? session.baselineDiameters[point.id] ?? point.diameter
              const rowTestId = 'trim-row-' + point.id
              if (isAnchor) return <tr key={point.id} className="trim-anchor-row" data-testid={rowTestId}>
                <th scope="row">{point.name}</th><td>{point.height}</td><td>{point.diameter}</td><td>{session.caps[point.id] ?? '—'}</td>
                <td><StatusPill tone="neutral">锚点不动</StatusPill></td><td><small>内底/口沿保持原刀</small></td>
              </tr>
              return <tr key={point.id} data-testid={rowTestId} data-repaired={measurement ? 'true' : 'false'}
                data-assigned-steps={assignment?.steps ?? 0}>
                <th scope="row">{point.name}</th>
                <td>{point.height}</td>
                <td className="trim-num">{effectiveDiameter}{measurement && <small className="trim-measured-tag"> 实测</small>}</td>
                <td className="trim-num">{session.caps[point.id] ?? defaultTrimCap(point.diameter)}</td>
                <td>
                  {assignment && assignment.steps > 0
                    ? <span className="trim-cut-plan" data-testid={'trim-plan-' + point.id}>
                      <strong>{assignment.steps} 刀</strong>
                      <small>每刀 {assignment.stepMm} mm · {assignment.fromDiameter} → {assignment.toDiameter} mm</small>
                    </span>
                    : measurement
                      ? <StatusPill tone="good">已修 {cut ? cut.steps : 0} 刀</StatusPill>
                      : <small className="trim-no-cut">本轮不排刀</small>}
                </td>
                <td>
                  {measurement ? <div className="trim-done-cell">
                    <output data-testid={'trim-measured-' + point.id}>{measurement.diameter.toFixed(1)} mm</output>
                    <small>{rowTime(measurement.at)}{cut && cut.steps > 0 ? ` · 已记 ${cut.steps} 刀` : ''}</small>
                  </div>
                    : assignment && assignment.steps > 0 && session.status === 'active' && editable
                      ? <MeasureCell key={latestRound.id + '-' + point.id} pointId={point.id} preset={String(assignment.toDiameter)}
                        disabled={!editable} onConfirm={confirmPoint} />
                      : <small>{session.status !== 'active' ? '本轮已结束' : role !== 'operator' ? '切换录入员录入' : '—'}</small>}
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>

      <div className="actions action-row trim-session-actions">
        {session.status === 'active' && latestRound.outcome === 'planned' && editable &&
          <Button primary testId="trim-auto-next" onClick={confirmNextPlanned}>按预计复尺确认下一点</Button>}
        <Button testId="trim-reset" disabled={!editable} onClick={reset}>{confirmReset ? '确认清空本次排刀？' : '重新排刀（清空记录）'}</Button>
        {!editable && <p className="trim-role-hint">{role === 'reviewer' ? '复核员可查看排刀与复尺进度，记刀需录入员身份。' : '访客仅可查看。'}</p>}
      </div>
      {error && <p className="feedback" role="alert" data-testid="trim-error">{error}</p>}

      <div className="trim-logs">
        <section className="trim-log-block">
          <h3>记刀记录（{session.cuts.length}）</h3>
          {session.cuts.length === 0 ? <p className="trim-empty-note">尚未记刀。保存某点复尺时会同时记下这一刀，失败重试不会重复记录。</p> :
            <ol className="trim-cut-log" data-testid="trim-cut-log">
              {session.cuts.map(cut => <li key={cut.id} data-testid={'trim-cut-' + cut.pointId}>
                <div><strong>{nameById.get(cut.pointId) ?? cut.pointId}</strong>
                  <small>{cut.steps > 0 ? `${cut.steps} 刀 × ${cut.stepMm} mm` : '复尺核对'} · 复尺内径 {cut.measuredDiameter.toFixed(1)} mm</small></div>
                <time>{rowTime(cut.at)}</time>
              </li>)}
            </ol>}
        </section>
        <section className="trim-log-block">
          <h3>重算轮次（{session.rounds.length}）</h3>
          <ol className="trim-round-log" data-testid="trim-round-log">
            {[...session.rounds].reverse().map(round => {
              const isLatest = round.id === session.rounds.at(-1)?.id
              const pill = !isLatest
                ? { tone: 'neutral' as const, label: '旧刀量已失效' }
                : round.outcome === 'planned'
                  ? { tone: 'warn' as const, label: '待执行' }
                  : round.outcome === 'in-band'
                    ? { tone: 'good' as const, label: '已落容差' }
                    : { tone: 'neutral' as const, label: '凑不齐' }
              return <li key={round.id} data-outcome={round.outcome} data-latest={isLatest}>
                <div><strong>{round.trigger === 'start' ? '首次排刀' : '复尺后重算'}{round.confirmedPointId ? ' · ' + (nameById.get(round.confirmedPointId) ?? round.confirmedPointId) : ''}</strong>
                  <small>{rowTime(round.at)} · {round.movedCount} 点 / {round.totalSteps} 刀 · 预计 {round.projectedVolume.toFixed(1)} mL · 容差带 {round.targetLow.toFixed(0)}–{round.targetHigh.toFixed(0)}</small>
                </div>
                <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
              </li>
            })}
          </ol>
        </section>
      </div>
      <p className="trim-engine-note">排刀依据与容量演算一致：高度与半径同乘缩率，扣口沿留边后按圆台分段积分；锚点为高度 0 的内底与最高的口沿量点。</p>
    </div>}
  </section>
}
