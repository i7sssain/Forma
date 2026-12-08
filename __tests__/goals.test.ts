import { bmrMifflinStJeor, calculateTargets, macrosFromPercent } from '@/lib/goals';

describe('Mifflin-St Jeor', () => {
  it('male reference case', () => {
    // 10*80 + 6.25*180 - 5*30 + 5 = 1780
    expect(bmrMifflinStJeor('male', 80, 180, 30)).toBe(1780);
  });
  it('female reference case', () => {
    // 10*60 + 6.25*165 - 5*28 - 161 = 1330.25
    expect(bmrMifflinStJeor('female', 60, 165, 28)).toBeCloseTo(1330.25);
  });
});

describe('calculateTargets', () => {
  const base = { sex: 'male' as const, age: 30, heightCm: 180, weightKg: 80, activity: 'moderate' as const };
  it('fat loss: TDEE − pace×7700/7, macros consistent with calories', () => {
    const r = calculateTargets({ ...base, goal: 'fat_loss', paceKgPerWeek: 0.5 });
    expect(r.bmr).toBe(1780);
    expect(r.tdee).toBe(2759); // 1780 × 1.55
    expect(r.adjustment).toBe(-550);
    expect(r.calories).toBe(2210); // 2209 rounded to nearest 10
    expect(r.protein_g).toBe(160); // 2.0 g/kg
    expect(Math.abs(r.macroCalories - r.calories)).toBeLessThanOrEqual(4);
    expect(r.floorApplied).toBe(false);
  });
  it('muscle gain adds a surplus', () => {
    const r = calculateTargets({ ...base, goal: 'muscle_gain', paceKgPerWeek: 0.25 });
    expect(r.adjustment).toBe(275);
    expect(r.calories).toBe(3030);
  });
  it('maintenance equals TDEE', () => {
    expect(calculateTargets({ ...base, goal: 'maintenance' }).calories).toBe(2760);
  });
  it('applies and reports the minimum calorie floor', () => {
    const r = calculateTargets({ sex: 'female', age: 60, heightCm: 150, weightKg: 48, activity: 'sedentary', goal: 'fat_loss', paceKgPerWeek: 1 });
    expect(r.calories).toBe(1200);
    expect(r.floorApplied).toBe(true);
    expect(r.carbs_g).toBeGreaterThanOrEqual(0);
  });
  it('uses target weight as protein reference when cutting', () => {
    const r = calculateTargets({ ...base, weightKg: 110, targetWeightKg: 85, goal: 'fat_loss' });
    expect(r.proteinReferenceKg).toBe(85);
    expect(r.protein_g).toBe(170);
  });
  it('percent split', () => {
    expect(macrosFromPercent(2000, 30, 40, 30)).toEqual({ protein_g: 150, carbs_g: 200, fat_g: 67 });
  });
});
