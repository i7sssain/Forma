import { bestsFromSets, estimateOneRepMax, isPersonalRecord, summarizeSets, warmupRamp } from '@/lib/training';
import { dailyMeans, rollingAverage, slopePerDay, summarizeWeight } from '@/lib/stats';
import { addDays, ageFromBirthDate, daysBetween, isValidDateKey, startOfWeek } from '@/lib/dates';
import { parseNumber, displayToKg, kgToDisplay } from '@/lib/units';
import { idFromName } from '@/lib/ids';

const set = (weight_kg: number, reps: number, extra: object = {}) => ({ weight_kg, reps, completed: true, set_type: 'working' as const, deleted_at: null, ...extra });

describe('training maths', () => {
  it('Epley 1RM', () => {
    expect(estimateOneRepMax(100, 1)).toBe(100);
    expect(estimateOneRepMax(100, 10)).toBeCloseTo(133.33, 2);
    expect(estimateOneRepMax(0, 5)).toBe(0);
  });
  it('session totals for the bench press example (40×12, 45×10, 50×8)', () => {
    const s = summarizeSets([set(40, 12), set(45, 10), set(50, 8)]);
    expect(s).toEqual({ volume: 1330, sets: 3, reps: 30 });
  });
  it('ignores incomplete sets', () => {
    expect(summarizeSets([set(40, 12, { completed: false })]).sets).toBe(0);
  });
  it('PR detection: 45×11 beats previous 45×10', () => {
    const prior = bestsFromSets([set(45, 10)]);
    expect(isPersonalRecord(set(45, 11), prior, 'weight_reps', true)).toBe(true);
    expect(isPersonalRecord(set(45, 9), prior, 'weight_reps', true)).toBe(false);
    expect(isPersonalRecord(set(45, 11), prior, 'weight_reps', false)).toBe(false);
    expect(isPersonalRecord(set(45, 11, { set_type: 'warmup' }), prior, 'weight_reps', true)).toBe(false);
  });
  it('warm-up ramp', () => {
    expect(warmupRamp(100)).toEqual([{ weight_kg: 40, reps: 8 }, { weight_kg: 60, reps: 5 }, { weight_kg: 80, reps: 3 }]);
  });
});

describe('weight statistics', () => {
  it('averages same-day readings', () => {
    expect(dailyMeans([{ date: '2026-01-01', value: 80 }, { date: '2026-01-01', value: 81 }])).toEqual([{ date: '2026-01-01', value: 80.5 }]);
  });
  it('rolling 7-day average only uses the trailing window', () => {
    const pts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ date: addDays('2026-01-01', i), value: 80 + i }));
    const r = rollingAverage(pts, 7);
    expect(r[0].value).toBe(80);
    expect(r[6].value).toBe(83); // mean of 80..86
    expect(r[7].value).toBe(84); // mean of 81..87
  });
  it('slope per day', () => {
    expect(slopePerDay([{ date: '2026-01-01', value: 80 }, { date: '2026-01-11', value: 79 }])).toBeCloseTo(-0.1);
  });
  it('rate only reported with enough data', () => {
    const few = summarizeWeight([{ date: '2026-01-01', value: 80 }, { date: '2026-01-03', value: 79 }], '2026-01-03');
    expect(few.ratePerWeek).toBeNull();
    const pts = Array.from({ length: 28 }, (_, i) => ({ date: addDays('2026-01-01', i), value: 90 - i * (0.5 / 7) }));
    const s = summarizeWeight(pts, addDays('2026-01-01', 27));
    expect(s.ratePerWeek).toBeCloseTo(-0.5, 1);
    expect(s.weeklyAvg).not.toBeNull();
  });
});

describe('dates, units, ids', () => {
  it('date helpers', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(daysBetween('2026-01-01', '2026-12-31')).toBe(364);
    expect(startOfWeek('2026-12-10')).toBe('2026-12-07');
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(ageFromBirthDate('1990-12-09', '2026-12-08')).toBe(35);
  });
  it('parses Arabic-Indic digits and comma decimals', () => {
    expect(parseNumber('١٥٠')).toBe(150);
    expect(parseNumber('82,5')).toBe(82.5);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });
  it('kg/lb round trip', () => {
    expect(kgToDisplay(100, 'lb')).toBeCloseTo(220.46, 2);
    expect(displayToKg(kgToDisplay(82.4, 'lb'), 'lb')).toBeCloseTo(82.4, 6);
  });
  it('deterministic ids are valid v5 UUIDs and stable', () => {
    const a = idFromName('user:2026-12-08');
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(idFromName('user:2026-12-08')).toBe(a);
    expect(idFromName('user:2026-12-09')).not.toBe(a);
  });
  it('sha1-based uuid matches RFC 4122 reference (python uuid5 DNS "python.org")', () => {
    expect(idFromName('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });
});
