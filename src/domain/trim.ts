import type {
  Item,
  TrimAssignment,
  TrimBasis,
  TrimRoundOutcome,
  TrimSession,
} from '../core/types'
import { computeVolume, toProfile, type ProfilePoint } from './volume'

/** 刀具步长默认值：每刀沿直径方向扩径 2 mm。 */
export const TRIM_STEP_DEFAULT = 2
/** 目标容差默认值：烧后可用容量落在目标 ±10 mL 内即合格。 */
export const TRIM_TOLERANCE_DEFAULT = 10
/** 没有预置内径上限时，按当前内径外加的保守余量（mm）。 */
export const TRIM_CAP_HEADROOM_DEFAULT = 6
/** 复尺/上限输入的最大内径，与量点字段上限保持一致。 */
export const TRIM_DIAMETER_MAX = 1000

/**
 * V-07 各可修量点的湿坯内径上限（mm）。
 * 内底 V07-A（高度 0）与口沿 V07-F（最高量点）是锚点，不在表中、不排刀。
 */
export const trimCapPresets: Record<string, number> = {
  'V07-B': 74, // 底部上沿 68
  'V07-C': 96, // 鼓腹最大内径 90
  'V07-D': 90, // 回肩内侧 84
  'V07-E': 78, // 沿下内壁 72
}

export function defaultTrimCap(diameter: number): number {
  return Math.round((diameter + TRIM_CAP_HEADROOM_DEFAULT) * 2) / 2
}

export function clampDiameterInput(raw: string | number): number | undefined {
  const value = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(value) || value <= 0 || value > TRIM_DIAMETER_MAX) return undefined
  return Math.round(value * 100) / 100
}

export type TrimAnchorSet = {
  profile: ProfilePoint[]
  bottomId: string
  rimId: string
  candidateIds: string[]
}

/** 按高度排序后，首点为内底锚点、末点为口沿锚点，其余为可排刀量点。 */
export function trimAnchorSet(items: Item[]): TrimAnchorSet {
  const profile = toProfile(items)
  const bottomId = profile[0]?.id ?? ''
  const rimId = profile.at(-1)?.id ?? ''
  const candidateIds = profile.slice(1, -1).map(point => point.id)
  return { profile, bottomId, rimId, candidateIds }
}

export type TrimCandidateState = {
  id: string
  cap: number
  repaired: boolean
  /** 排刀前的有效湿坯内径：已复尺用实测值，否则用会话开始时的基线。 */
  diameter: number
}

export type PlanTrimInput = {
  /** 全轮廓（锚点 + 候选），候选直径取当前有效值；顺序需按高度升序。 */
  profile: ProfilePoint[]
  bottomId: string
  rimId: string
  candidates: TrimCandidateState[]
  basis: TrimBasis
  step: number
  tolerance: number
}

export type TrimPlan = {
  outcome: TrimRoundOutcome
  baselineVolume: number
  projectedVolume: number
  maxVolume: number
  targetLow: number
  targetHigh: number
  movedCount: number
  totalSteps: number
  assignments: TrimAssignment[]
  message: string
}

const EPS = 1e-7

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** 计算给定轮廓与烧成参数下的烧后留边可用容量（mL）。 */
export function trimCapacity(profile: ProfilePoint[], basis: TrimBasis): number {
  return computeVolume(profile, { shrink: basis.shrink, freeboard: basis.freeboard }).usableVolume
}

function combinations(count: number, size: number): number[][] {
  const result: number[][] = []
  const walk = (start: number, current: number[]) => {
    if (current.length === size) {
      result.push(current.slice())
      return
    }
    for (let index = start; index < count; index++) {
      current.push(index)
      walk(index + 1, current)
      current.pop()
    }
  }
  walk(0, [])
  return result
}

/**
 * 排刀求解。
 *
 * 约束：
 * - 内底、口沿锚点不动；已录入复尺的点视为修过，不再下刀；
 * - 每个候选点扩径量必须是刀具步长的整数倍，且扩径后不超过该点内径上限；
 * - 烧后留边容量须落入 [target - tolerance, target + tolerance]。
 *
 * 目标（字典序）：先最小化动点个数，动点相同再最小化总刀数（Σ 步长倍数，
 * 步长统一时即总扩径量/切泥量）；同档时取预计容量最接近目标中值的方案，
 * 再按轮廓顺序保证结果确定。
 */
export function planTrim(input: PlanTrimInput): TrimPlan {
  const { profile, bottomId, rimId, candidates, basis, step, tolerance } = input
  const targetLow = basis.target - tolerance
  const targetHigh = basis.target + tolerance
  const baselineVolume = trimCapacity(profile, basis)

  const emptyAssignments: TrimAssignment[] = []
  const base: TrimPlan = {
    outcome: 'in-band',
    baselineVolume,
    projectedVolume: baselineVolume,
    maxVolume: baselineVolume,
    targetLow,
    targetHigh,
    movedCount: 0,
    totalSteps: 0,
    assignments: emptyAssignments,
    message: '',
  }

  if (!(step > 0) || !(tolerance >= 0) || !(basis.target > 0)) {
    return { ...base, outcome: 'unreachable', message: '刀具步长、容差或目标容量无效，无法排刀。' }
  }
  if (profile.length < 2 || !bottomId || !rimId || bottomId === rimId) {
    return { ...base, outcome: 'unreachable', message: '至少需要内底与口沿两个量点才能排刀。' }
  }
  if (baselineVolume >= targetLow - EPS && baselineVolume <= targetHigh + EPS) {
    return { ...base, message: `当前烧后留边容量 ${round1(baselineVolume)} mL 已在目标容差 ${round1(targetLow)}–${round1(targetHigh)} mL 内，无需修刀。` }
  }
  if (baselineVolume > targetHigh + EPS) {
    return { ...base, outcome: 'in-band', message: `当前容量 ${round1(baselineVolume)} mL 已高于容差上限 ${round1(targetHigh)} mL，无需扩径。` }
  }

  const active = candidates.filter(candidate => !candidate.repaired && candidate.cap >= candidate.diameter - EPS)
  const byId = new Map(profile.map(point => [point.id, point]))
  const kMax = active.map(candidate => Math.max(0, Math.floor((candidate.cap - candidate.diameter + EPS) / step)))

  const evaluateSteps = (stepsByIndex: number[]): number => {
    const diameterById = new Map<string, number>()
    for (const point of profile) diameterById.set(point.id, point.diameter)
    active.forEach((candidate, index) => {
      diameterById.set(candidate.id, candidate.diameter + stepsByIndex[index] * step)
    })
    const adjusted = profile.map(point => ({ ...point, diameter: diameterById.get(point.id) ?? point.diameter }))
    return trimCapacity(adjusted, basis)
  }

  const maxVolume = evaluateSteps(kMax)

  type CandidateSolution = {
    combo: number[]
    counts: number[]
    totalSteps: number
    volume: number
    score: number
  }
  let best: CandidateSolution | undefined

  // 按动点个数从小到大枚举：第一个存在可行方案的动点数即全局最少动点。
  for (let moved = 1; moved <= active.length && !best; moved++) {
    let roundBest: CandidateSolution | undefined
    for (const combo of combinations(active.length, moved)) {
      const maxima = combo.map(index => kMax[index])
      if (maxima.some(max => max < 1)) continue
      const comboCap = maxima.reduce((sum, max) => sum + max, 0)
      // 固定动点集合后，按总刀数递增搜索，首个能落进容差的总刀数即该集合最少切泥。
      for (let total = moved; total <= comboCap; total++) {
        const compositions: number[][] = []
        const distribute = (position: number, remaining: number, current: number[]) => {
          if (position === moved - 1) {
            if (remaining >= 1 && remaining <= maxima[position]) {
              current.push(remaining)
              compositions.push(current.slice())
              current.pop()
            }
            return
          }
          const maxForPosition = maxima[position]
          const minRest = moved - position - 1
          for (let count = 1; count <= maxForPosition && count <= remaining - minRest; count++) {
            current.push(count)
            distribute(position + 1, remaining - count, current)
            current.pop()
          }
        }
        distribute(0, total, [])

        let subsetBest: CandidateSolution | undefined
        for (const counts of compositions) {
          const stepsByIndex = new Array<number>(active.length).fill(0)
          combo.forEach((activeIndex, position) => { stepsByIndex[activeIndex] = counts[position] })
          const volume = evaluateSteps(stepsByIndex)
          if (volume < targetLow - EPS || volume > targetHigh + EPS) continue
          const score = Math.abs(volume - basis.target)
          const solution: CandidateSolution = { combo, counts: counts.slice(), totalSteps: total, volume, score }
          if (!subsetBest || solution.score < subsetBest.score ||
              (Math.abs(solution.score - subsetBest.score) < EPS && counts.join(',') < subsetBest.counts.join(','))) {
            subsetBest = solution
          }
        }
        if (subsetBest) {
          if (!roundBest || subsetBest.totalSteps < roundBest.totalSteps ||
              (subsetBest.totalSteps === roundBest.totalSteps && subsetBest.score < roundBest.score)) {
            roundBest = subsetBest
          }
          break
        }
      }
    }
    if (roundBest) best = roundBest
  }

  if (!best) {
    const reason = maxVolume < targetLow - EPS
      ? `把剩余 ${active.length} 个可修点全部扩到内径上限后，烧后容量最多 ${round1(maxVolume)} mL，仍低于容差下限 ${round1(targetLow)} mL。`
      : `现有刀具步长与各点内径上限的组合无法让容量落进 ${round1(targetLow)}–${round1(targetHigh)} mL 容差带。`
    return {
      ...base,
      outcome: maxVolume < targetLow - EPS ? 'unreachable' : 'gap',
      maxVolume,
      message: '凑不到目标容差，停修。' + reason,
    }
  }

  const assignments: TrimAssignment[] = best.combo.map((activeIndex, position) => {
    const candidate = active[activeIndex]
    const point = byId.get(candidate.id)!
    const steps = best!.counts[position]
    const fromDiameter = candidate.diameter
    return {
      pointId: candidate.id,
      name: point.name,
      height: point.height,
      fromDiameter: round1(fromDiameter),
      steps,
      stepMm: step,
      toDiameter: round1(fromDiameter + steps * step),
    }
  }).sort((a, b) => a.height - b.height)

  return {
    outcome: 'planned',
    baselineVolume,
    projectedVolume: best.volume,
    maxVolume,
    targetLow,
    targetHigh,
    movedCount: assignments.length,
    totalSteps: best.totalSteps,
    assignments,
    message: `优先只动 ${assignments.length} 个量点、共 ${best.totalSteps} 刀（每刀 ${step} mm）；预计烧后留边容量 ${round1(best.volume)} mL，落入 ${round1(targetLow)}–${round1(targetHigh)} mL 目标容差。`,
  }
}

/** 依据会话与当前量点记录构造排刀输入（复尺点取实测值并锁定）。 */
export function buildPlanInput(items: Item[], session: TrimSession): PlanTrimInput {
  const anchorSet = trimAnchorSet(items)
  const measurementById = new Map(session.measurements.map(measurement => [measurement.pointId, measurement.diameter]))
  const profile: ProfilePoint[] = anchorSet.profile.map(point => {
    const measured = measurementById.get(point.id)
    if (measured !== undefined) return { ...point, diameter: measured }
    const baseline = session.baselineDiameters[point.id]
    return { ...point, diameter: baseline ?? point.diameter }
  })
  const candidates: TrimCandidateState[] = anchorSet.candidateIds.map(id => {
    const point = anchorSet.profile.find(candidate => candidate.id === id)!
    const measured = measurementById.get(id)
    const baseline = session.baselineDiameters[id] ?? point.diameter
    return {
      id,
      cap: session.caps[id] ?? defaultTrimCap(point.diameter),
      repaired: measured !== undefined,
      diameter: measured ?? baseline,
    }
  })
  return {
    profile,
    bottomId: anchorSet.bottomId,
    rimId: anchorSet.rimId,
    candidates,
    basis: session.basis,
    step: session.step,
    tolerance: session.tolerance,
  }
}

export function makeRoundId(): string {
  return crypto.randomUUID()
}

export function trimStatusText(session: TrimSession): string {
  if (session.status === 'achieved') return '已落入容差'
  if (session.status === 'blocked') return '已停修'
  return `修坯中 · 已复尺 ${session.measurements.length} 点`
}
