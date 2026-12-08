import { defaultUnit, findUnit, macroSplit, scaleNutrients, sumNutrients, toBaseQuantity, unitOptionsForFood, validateFoodNutrients, caloriesMismatch, divideNutrients } from '@/lib/nutrition';

// Values from the project brief: 100 g chicken breast = 165 kcal, 31 g protein, 0 g carbs, 3.6 g fat.
const chicken = {
  base_amount: 100, base_unit: 'g' as const, servings: [{ label: '1 breast', amount: 172 }],
  calories: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6, fiber_g: 0, sugar_g: 0, sat_fat_g: 1, sodium_mg: 74,
};

describe('portion scaling', () => {
  it('matches the brief: 200 g chicken', () => {
    const n = scaleNutrients(chicken, 200);
    expect(n).toMatchObject({ calories: 330, protein_g: 62, carbs_g: 0, fat_g: 7.2 });
  });
  it('150 g chicken (testing journey)', () => {
    expect(scaleNutrients(chicken, 150)).toMatchObject({ calories: 247.5, protein_g: 46.5, fat_g: 5.4 });
  });
  it('serving units convert through their gram weight', () => {
    const unit = findUnit(chicken, 'srv:1 breast');
    expect(toBaseQuantity(2, unit)).toBe(344);
    expect(scaleNutrients(chicken, toBaseQuantity(1, unit)).calories).toBeCloseTo(283.8);
  });
  it('ounces', () => {
    expect(toBaseQuantity(1, findUnit(chicken, 'oz'))).toBeCloseTo(28.35, 2);
  });
  it('keeps unknown optional nutrients unknown', () => {
    const n = scaleNutrients({ ...chicken, fiber_g: null }, 50);
    expect(n.fiber_g).toBeNull();
  });
  it('volume foods offer ml/tsp/tbsp/cup; gram foods never guess volume', () => {
    expect(unitOptionsForFood({ base_unit: 'ml', servings: [] }).map((u) => u.key)).toEqual(['ml', 'tsp', 'tbsp', 'cup', 'fl_oz']);
    expect(unitOptionsForFood({ base_unit: 'g', servings: [] }).map((u) => u.key)).toEqual(['g', 'oz']);
  });
  it('default unit prefers a labelled serving', () => {
    expect(defaultUnit(chicken)).toMatchObject({ quantity: 1, unit: { key: 'srv:1 breast' } });
    expect(defaultUnit({ base_unit: 'g', servings: [] })).toMatchObject({ quantity: 100, unit: { key: 'g' } });
  });
});

describe('totals and macro split', () => {
  it('sums entries', () => {
    const t = sumNutrients([scaleNutrients(chicken, 100), scaleNutrients(chicken, 50)]);
    expect(t.calories).toBe(247.5);
    expect(t.protein_g).toBe(46.5);
  });
  it('per-serving division for recipes', () => {
    const total = sumNutrients([scaleNutrients(chicken, 400)]);
    expect(divideNutrients(total, 4).calories).toBe(165);
  });
  it('macro percentages add to 100', () => {
    const s = macroSplit({ protein_g: 150, carbs_g: 200, fat_g: 60 });
    expect(s.totalKcal).toBe(1940);
    expect(s.proteinPct + s.carbsPct + s.fatPct).toBeCloseTo(100);
  });
});

describe('label validation', () => {
  it('flags impossible labels', () => {
    expect(validateFoodNutrients({ calories: 100, protein_g: 1, carbs_g: 5, fat_g: 1, sugar_g: 10, fiber_g: null, sat_fat_g: 2, sodium_mg: 0 }))
      .toEqual(expect.arrayContaining(['errors.sugarExceedsCarbs', 'errors.satFatExceedsFat']));
  });
  it('detects calorie/macro mismatch', () => {
    expect(caloriesMismatch({ calories: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6 })).toBe(false);
    expect(caloriesMismatch({ calories: 1650, protein_g: 31, carbs_g: 0, fat_g: 3.6 })).toBe(true);
  });
});
