import * as mobile from '../utils/nutritionRounding';
import * as web from '../../../frontend/src/utils/nutritionRounding';

// Test both clients against FDA boundaries to keep the display rules aligned.
describe.each([['mobile', mobile], ['web', web]] as const)('%s FDA display rounding', (_name, formatter) => {
  const { formatNutritionAmount: amount, formatNutritionPercent: percent } = formatter;
  const cases: Array<[string, number, string]> = [
    ...([[0, '0'], [4.99, '0'], [5, '5'], [7.5, '10'], [47.5, '50'], [50, '50'], [50.01, '50'], [55, '60'], [123, '120']] as const)
      .map(([value, expected]): [string, number, string] => ['calories', value, expected]),
    ...['total_fat_g', 'saturated_fat_g', 'trans_fat_g'].flatMap(field =>
      ([[0.49, '0'], [0.5, '0.5'], [0.75, '1'], [4.74, '4.5'], [4.75, '5'], [5, '5'], [5.5, '6']] as const)
        .map(([value, expected]): [string, number, string] => [field, value, expected])),
    ...([[1.99, '0'], [2, 'less than 5'], [4.99, 'less than 5'], [5, 'less than 5'], [5.01, '5'], [7.5, '10']] as const)
      .map(([value, expected]): [string, number, string] => ['cholesterol_mg', value, expected]),
    ...([[4.99, '0'], [5, '5'], [7.5, '10'], [137.5, '140'], [140, '140'], [140.01, '140'], [145, '150']] as const)
      .map(([value, expected]): [string, number, string] => ['sodium_mg', value, expected]),
    ...['total_carbs_g', 'fiber_g', 'total_sugar_g', 'added_sugar_g', 'protein_g'].flatMap(field =>
      ([[0.49, '0'], [0.5, 'less than 1'], [0.99, 'less than 1'], [1, '1'], [1.5, '2']] as const)
        .map(([value, expected]): [string, number, string] => [field, value, expected])),
    ['vitamin_d_mcg', 0.399, '0'], ['vitamin_d_mcg', 0.4, '0.4'], ['vitamin_d_mcg', 2.15, '2.2'], ['vitamin_d_mcg', 2, '2'],
    ['iron_mg', 0.359, '0'], ['iron_mg', 0.36, '0.4'], ['iron_mg', 1.25, '1.3'],
    ['calcium_mg', 25.99, '0'], ['calcium_mg', 26, '30'], ['calcium_mg', 305, '310'],
    ['potassium_mg', 93.99, '0'], ['potassium_mg', 94, '90'], ['potassium_mg', 235, '240'],
  ];
  it.each(cases)('formats %s %s as %s', (field, value, expected) => expect(amount(field, value)).toBe(expected));

  it.each([[0, '0%'], [1.99, '0%'], [2, '2%'], [3, '4%'], [10, '10%'], [10.1, '10%'], [12.5, '15%'], [50, '50%'], [50.1, '50%'], [55, '60%'], [105, '110%']] as const)(
    'formats micronutrient %s percent as %s', (value, expected) => {
      for (const field of ['vitamin_d_mcg', 'calcium_mg', 'iron_mg', 'potassium_mg']) {
        expect(percent(field, value, 100)).toBe(expected);
      }
    },
  );
  it('uses unrounded values and preserves the weekly DV divisor', () => {
    expect(amount('calcium_mg', 158)).toBe('160');
    expect(percent('calcium_mg', 158, 1300)).toBe('10%');
    expect(percent('calcium_mg', 158 * 7, 1300, 7)).toBe('10%');
    expect(percent('sodium_mg', 119, 2300)).toBe('5%');
    expect(percent('sodium_mg', 119 * 7, 2300, 7)).toBe('5%');
    expect(percent('trans_fat_g', 1, 0)).toBe('');
    expect(percent('total_sugar_g', 1, null)).toBe('');
  });
  it('handles missing or nonfinite amounts', () => {
    for (const value of [null, undefined, NaN, Infinity]) {
      expect(amount('calories', value)).toBe('—');
      expect(percent('calcium_mg', value, 1300)).toBe('');
    }
  });
  it('leaves serving weights and the underlying nutrition unchanged', () => {
    const nutrition = Object.freeze({ calories: 123.456, total_fat_g: 1.234 });
    expect(amount('calories', nutrition.calories)).toBe('120');
    expect(amount('total_fat_g', nutrition.total_fat_g)).toBe('1');
    expect(nutrition).toEqual({ calories: 123.456, total_fat_g: 1.234 });
    expect(amount('serving_size_metric', 28.35)).toBe('28.35');
  });
});
