import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import {
  buildPlanInput,
  clampDiameterInput,
  planTrim,
  trimAnchorSet,
  type TrimPlan,
} from '../domain/trim'
import type {
  Item,
  Parameters,
  Role,
  Snapshot,
  State,
  TrimBasis,
  TrimCutRecord,
  TrimMeasurement,
  TrimRound,
  TrimSession,
} from './types'

export type TrimStartInput = {
  basis: TrimBasis
  step: number
  tolerance: number
  caps: Record<string, number>
}

function roundFromPlan(plan: TrimPlan, session: TrimSession, trigger: TrimRound['trigger'], at: string, confirmedPointId?: string): TrimRound {
  return {
    id: crypto.randomUUID(),
    at,
    trigger,
    confirmedPointId,
    basis: { ...session.basis },
    step: session.step,
    tolerance: session.tolerance,
    baselineVolume: plan.baselineVolume,
    projectedVolume: plan.projectedVolume,
    targetLow: plan.targetLow,
    targetHigh: plan.targetHigh,
    movedCount: plan.movedCount,
    totalSteps: plan.totalSteps,
    assignments: plan.assignments.map(assignment => ({ ...assignment })),
    outcome: plan.outcome,
    message: plan.message,
  }
}

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator' }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    trimStart(input: TrimStartInput) {
      if (current.role !== 'operator') return '当前身份仅可查看排刀方案，请切换到录入员。'
      if (current.trim) return '本次排刀已经开始，请在排刀面板继续；需要重来时先清空本次记录。'
      const { basis, step, tolerance, caps } = input
      if (![basis.shrink, basis.freeboard, basis.target, step, tolerance].every(Number.isFinite)) {
        return '排刀参数需要填写有效数值。'
      }
      if (!(basis.shrink >= 0 && basis.shrink < 100)) return '试片线性缩率需在 0–100% 之间。'
      if (basis.freeboard < 0) return '烧成后口沿留边不能为负。'
      if (!(basis.target > 0)) return '可用容量目标需大于零。'
      if (!(step > 0 && step <= 50)) return '刀具步长需在 0–50 mm 之间。'
      if (!(tolerance >= 0 && tolerance <= 10000)) return '目标容差需在 0–10000 mL 之间。'
      const anchorSet = trimAnchorSet(current.items)
      if (anchorSet.profile.length < 2) return '至少需要内底与口沿两个内腔量点。'
      for (const id of anchorSet.candidateIds) {
        const cap = caps[id]
        const currentDiameter = anchorSet.profile.find(point => point.id === id)?.diameter
        if (!Number.isFinite(cap) || cap <= 0 || cap > 1000) return '每个可修量点都需要有效的内径上限（0–1000 mm）。'
        if (currentDiameter !== undefined && cap + 1e-7 < currentDiameter) {
          return '量点「' + (anchorSet.profile.find(point => point.id === id)?.name ?? id) + '」的内径上限不能小于当前内径。'
        }
      }
      const now = new Date().toISOString()
      const session: TrimSession = {
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
        basis: { ...basis },
        step,
        tolerance,
        caps: { ...caps },
        baselineDiameters: Object.fromEntries(anchorSet.profile.map(point => [point.id, point.diameter])),
        cuts: [],
        measurements: [],
        rounds: [],
        status: 'active',
      }
      const plan = planTrim(buildPlanInput(current.items, session))
      session.rounds = [roundFromPlan(plan, session, 'start', now)]
      session.status = plan.outcome === 'planned' ? 'active' : plan.outcome === 'in-band' ? 'achieved' : 'blocked'
      if (session.status === 'blocked') session.stopReason = plan.message
      return commit({ ...current, trim: session })
    },
    /**
     * 保存某点复尺值并记下这一刀。
     * 记录使用确定性 id：保存失败后重试不会重复记刀；提交为单次原子写入。
     */
    trimConfirm(pointId: string, diameterRaw: string | number) {
      if (current.role !== 'operator') return '当前身份仅可查看，请切换到录入员录入复尺。'
      const session = current.trim
      if (!session) return '还没有开始排修，请先排修内壁刀量。'
      if (session.status === 'achieved') return '容量已落入目标容差，本次修坯已完成，不再下刀。'
      if (session.status === 'blocked') return '已凑不到目标容差并停修，不能继续记刀。'
      const anchorSet = trimAnchorSet(current.items)
      if (!anchorSet.candidateIds.includes(pointId)) return '内底与口沿为锚点，保持不动。'
      if (session.measurements.some(measurement => measurement.pointId === pointId)) return ''
      const diameter = clampDiameterInput(diameterRaw)
      if (diameter === undefined) return '请输入有效的复尺内径（0–1000 mm）。'
      const latestRound = session.rounds[session.rounds.length - 1]
      const assignment = latestRound?.assignments.find(item => item.pointId === pointId)
      const now = new Date().toISOString()
      const measurement: TrimMeasurement = { id: session.id + ':m:' + pointId, pointId, diameter, at: now }
      const cut: TrimCutRecord = {
        id: session.id + ':cut:' + pointId,
        pointId,
        roundId: latestRound?.id ?? '',
        steps: assignment?.steps ?? 0,
        stepMm: session.step,
        measuredDiameter: diameter,
        at: now,
      }
      const nextSession: TrimSession = {
        ...session,
        updatedAt: now,
        measurements: [...session.measurements, measurement],
        cuts: [...session.cuts, cut],
      }
      const plan = planTrim(buildPlanInput(current.items, nextSession))
      const round = roundFromPlan(plan, nextSession, 'remeasure', now, pointId)
      nextSession.rounds = [...session.rounds, round]
      nextSession.status = plan.outcome === 'planned' ? 'active' : plan.outcome === 'in-band' ? 'achieved' : 'blocked'
      if (nextSession.status === 'blocked') nextSession.stopReason = plan.message
      return commit({ ...current, trim: nextSession })
    },
    trimReset() {
      if (current.role !== 'operator') return '当前身份仅可查看，请切换到录入员清空排刀记录。'
      if (!current.trim) return ''
      return commit({ ...current, trim: undefined })
    },
  }
}

export const workspace = createWorkspace()
