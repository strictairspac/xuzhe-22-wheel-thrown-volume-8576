export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }

export type TrimBasis = { shrink: number; freeboard: number; target: number }
export type TrimRoundOutcome = 'planned' | 'in-band' | 'unreachable' | 'gap'
export type TrimAssignment = {
  pointId: string
  name: string
  height: number
  fromDiameter: number
  steps: number
  stepMm: number
  toDiameter: number
}
export type TrimRound = {
  id: string
  at: string
  trigger: 'start' | 'remeasure'
  confirmedPointId?: string
  basis: TrimBasis
  step: number
  tolerance: number
  baselineVolume: number
  projectedVolume: number
  targetLow: number
  targetHigh: number
  movedCount: number
  totalSteps: number
  assignments: TrimAssignment[]
  outcome: TrimRoundOutcome
  message: string
}
export type TrimCutRecord = {
  id: string
  pointId: string
  roundId: string
  steps: number
  stepMm: number
  measuredDiameter: number
  at: string
}
export type TrimMeasurement = { id: string; pointId: string; diameter: number; at: string }
export type TrimSessionStatus = 'active' | 'achieved' | 'blocked'
export type TrimSession = {
  id: string
  createdAt: string
  updatedAt: string
  basis: TrimBasis
  step: number
  tolerance: number
  caps: Record<string, number>
  baselineDiameters: Record<string, number>
  cuts: TrimCutRecord[]
  measurements: TrimMeasurement[]
  rounds: TrimRound[]
  status: TrimSessionStatus
  stopReason?: string
}
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role; trim?: TrimSession }
