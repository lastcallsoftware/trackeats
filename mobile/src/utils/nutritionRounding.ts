// Display-only FDA rounding; never use these strings in nutrition calculations.
// 21 CFR 101.9(c): https://www.ecfr.gov/current/title-21/section-101.9
// Vitamin/mineral increments: https://www.fda.gov/media/117402/download (p. 29).
// Keep web/mobile copies aligned; nutritionRounding.test.ts tests both implementations.
const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

const micronutrients: Record<string, { dailyValue: number; increment: number }> = {
  vitamin_d_mcg: { dailyValue: 20, increment: 0.1 },
  calcium_mg: { dailyValue: 1300, increment: 10 },
  iron_mg: { dailyValue: 18, increment: 0.1 },
  potassium_mg: { dailyValue: 4700, increment: 10 },
};

function roundTo(value: number, increment: number): number {
  // Multiplication avoids division artifacts at decimal half steps (e.g. 2.15).
  return increment < 1
    ? Math.round(value * (1 / increment)) / (1 / increment)
    : Math.round(value / increment) * increment;
}

export function formatNutritionAmount(field: string, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const micronutrient = micronutrients[field];
  if (micronutrient) {
    // FDA permits zero for amounts below 2% of the adult RDI.
    return value < micronutrient.dailyValue * 0.02
      ? '0'
      : numberFormat.format(roundTo(value, micronutrient.increment));
  }
  switch (field) {
    case 'calories':
      return value < 5 ? '0' : numberFormat.format(roundTo(value, value <= 50 ? 5 : 10));
    case 'total_fat_g':
    case 'saturated_fat_g':
    case 'trans_fat_g':
      return value < 0.5 ? '0' : numberFormat.format(roundTo(value, value < 5 ? 0.5 : 1));
    case 'cholesterol_mg':
      if (value < 2) return '0';
      if (value <= 5) return 'less than 5';
      return numberFormat.format(roundTo(value, 5));
    case 'sodium_mg':
      return value < 5 ? '0' : numberFormat.format(roundTo(value, value <= 140 ? 5 : 10));
    case 'total_carbs_g':
    case 'fiber_g':
    case 'total_sugar_g':
    case 'added_sugar_g':
    case 'protein_g':
      if (value < 0.5) return '0';
      if (value < 1) return 'less than 1';
      return numberFormat.format(Math.round(value));
    default:
      return value.toLocaleString('en-US');
  }
}

export function formatNutritionPercent(
  field: string,
  value: number | null | undefined,
  dailyValue?: number | null,
  dvDivisor = 1,
): string {
  if (value == null || !Number.isFinite(value) || !dailyValue || dailyValue <= 0) return '';
  const divisor = Number.isFinite(dvDivisor) && dvDivisor > 0 ? dvDivisor : 1;
  // Calculate from the unrounded value, preserving the weekly view's DV divisor.
  const percent = (value / (dailyValue * divisor)) * 100;
  if (micronutrients[field]) {
    if (percent < 2) return '0%';
    return roundTo(percent, percent <= 10 ? 2 : percent <= 50 ? 5 : 10) + '%';
  }
  return Math.round(percent) + '%';
}
