import type { Item } from '../core/types'

export type ProfilePoint = {
  id: string
  name: string
  height: number
  diameter: number
}

export type VolumeBasis = {
  shrink: number
  freeboard: number
}

export type SegmentVolume = {
  id: string
  label: string
  lowName: string
  highName: string
  wetLowHeight: number
  wetHighHeight: number
  floor: number
  ceiling: number
  bottomRadius: number
  rimRadius: number
  span: number
  filled: number
  fillRadius: number
  total: number
  filledVolume: number
}

export type VolumeBreakdown = {
  scale: number
  firedHeight: number
  fillHeight: number
  fullVolume: number
  usableVolume: number
  segments: SegmentVolume[]
}

export function frustumVolume(lowerRadius: number, upperRadius: number, height: number): number {
  return Math.PI * height * (lowerRadius ** 2 + lowerRadius * upperRadius + upperRadius ** 2) / 3000
}

export function toProfile(items: Pick<Item, 'id' | 'name' | 'values'>[]): ProfilePoint[] {
  return items.map(({ id, name, values }) => ({
    id,
    name,
    height: Number(values.height),
    diameter: Number(values.diameter),
  })).sort((a, b) => a.height - b.height)
}

/**
 * 依高度连接相邻内半径，圆台分段积分；高度与半径同乘线性缩放量，
 * 烧后杯口向下的留边独立扣除，并以内径线性插值截断所在段。
 * 调用方需保证轮廓按高度升序且数据有效。
 */
export function computeVolume(profile: ProfilePoint[], basis: VolumeBasis): VolumeBreakdown {
  const scale = 1 - basis.shrink / 100
  const freeboard = basis.freeboard
  const firedHeight = (profile.at(-1)?.height ?? 0) * scale
  const fillHeight = Math.max(0, firedHeight - freeboard)
  const segments: SegmentVolume[] = []
  let fullVolume = 0
  let usableVolume = 0
  for (let index = 1; index < profile.length; index++) {
    const low = profile[index - 1]
    const high = profile[index]
    if (!low || !high) continue
    const floor = low.height * scale
    const ceiling = high.height * scale
    const bottomRadius = low.diameter / 2 * scale
    const rimRadius = high.diameter / 2 * scale
    const span = ceiling - floor
    const filled = Math.max(0, Math.min(span, fillHeight - floor))
    const fillRadius = span === 0
      ? bottomRadius
      : bottomRadius + filled / span * (rimRadius - bottomRadius)
    const total = frustumVolume(bottomRadius, rimRadius, span)
    const filledVolume = frustumVolume(bottomRadius, fillRadius, filled)
    fullVolume += total
    usableVolume += filledVolume
    segments.push({
      id: high.id,
      label: `${low.name} → ${high.name}`,
      lowName: low.name,
      highName: high.name,
      wetLowHeight: low.height,
      wetHighHeight: high.height,
      floor,
      ceiling,
      bottomRadius,
      rimRadius,
      span,
      filled,
      fillRadius,
      total,
      filledVolume,
    })
  }
  return { scale, firedHeight, fillHeight, fullVolume, usableVolume, segments }
}
