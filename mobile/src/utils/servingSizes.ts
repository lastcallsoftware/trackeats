import { IFood, INutritionAlternative } from '@/types/food'

function isReference100Serving(alt: INutritionAlternative): boolean {
  const unit = alt.serving_unit.trim().toLowerCase()
  return Math.abs(alt.serving_value - 100) < 0.001 && (unit === 'g' || unit === 'ml')
}

export function formatServingLabel(alt: INutritionAlternative): string {
  const desc = alt.nutrition?.serving_size_description?.trim()
  if (desc) return desc
  return `${alt.serving_value} ${alt.serving_unit}`.trim()
}

export function getDefaultServingId(food?: IFood): number | null {
  const alts = food?.nutrition_alternatives ?? []
  if (alts.length === 0) return null
  const primary = alts.find((a) => a.is_primary)
  if (primary && isReference100Serving(primary)) {
    const firstNon100 = alts.find((a) => !isReference100Serving(a))
    if (firstNon100?.id != null) return firstNon100.id
  }
  return primary?.id ?? alts[0]?.id ?? null
}
