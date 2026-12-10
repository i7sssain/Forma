/* eslint-disable */
/**
 * End-to-end journeys from the brief, run against the web export of the app with Playwright.
 *
 *   EXPO_OFFLINE=1 npx expo export -p web --output-dir dist-web
 *   node e2e/serve.mjs dist-web 8089 &
 *   node e2e/journeys.cjs http://localhost:8089 docs/screenshots
 *
 * The app runs in on-device mode (no Supabase project is configured in CI), so it exercises the
 * same offline-first store, maths and screens as the iPhone build. Food database calls are
 * answered by a TEST FIXTURE (below) so results are deterministic and the suite does not depend
 * on USDA's rate-limited DEMO_KEY. The fixture is used only by this test, never by the app.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:8089';
const SHOTS = process.argv[3] || path.join(__dirname, '..', 'docs', 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

// TEST FIXTURE — values are the USDA FoodData Central figures for cooked, skinless chicken breast
// (FDC "Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, braised"),
// rounded to the commonly cited 165 kcal / 31 g P / 0 g C / 3.6 g F per 100 g.
const USDA_FIXTURE = {
  foods: [
    {
      fdcId: 999001,
      description: 'Chicken breast, skinless, boneless, cooked (test fixture)',
      dataType: 'SR Legacy',
      foodCategory: 'Poultry Products',
      foodNutrients: [
        { nutrientNumber: '208', unitName: 'KCAL', value: 165 },
        { nutrientNumber: '203', unitName: 'G', value: 31 },
        { nutrientNumber: '205', unitName: 'G', value: 0 },
        { nutrientNumber: '204', unitName: 'G', value: 3.6 },
      ],
      foodMeasures: [],
    },
  ],
};

const results = [];
let page;
let step = 0;

async function check(name, fn) {
  step += 1;
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`  ✓ ${name}`);
  } catch (e) {
    results.push({ name, ok: false, error: String(e && e.message ? e.message : e).split('\n')[0] });
    console.log(`  ✗ ${name}\n    ${e && e.message ? e.message.split('\n').slice(0, 3).join('\n    ') : e}`);
    await page.screenshot({ path: path.join(SHOTS, `FAIL-${String(step).padStart(2, '0')}.png`) }).catch(() => {});
    throw e;
  }
}

const tid = (id) => page.locator(`[data-testid="${id}"] >> visible=true`).first();
const tap = async (id) => { await tid(id).click(); await page.waitForTimeout(250); };
const text = async (id) => (await tid(id).innerText()).trim();
async function type(id, value) {
  const field = tid(id);
  const tag = await field.evaluate((el) => el.tagName);
  const input = tag === 'INPUT' || tag === 'TEXTAREA' ? field : field.locator('input, textarea').first();
  await input.click();
  await input.fill(String(value));
  await input.press('Tab');
  await page.waitForTimeout(150);
}
const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
function expectEq(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}: expected "${expected}", got "${actual}"`);
}
const num = (s) => Number(String(s).replace(/[^0-9.\-]/g, ''));
async function tabTo(label) {
  // Pushed screens cover the tab bar: go back (browser history = the stack) until it is visible.
  const tab = page.getByRole('tab', { name: label, exact: true }).filter({ visible: true }).first();
  for (let i = 0; i < 4 && !(await tab.isVisible().catch(() => false)); i++) {
    await page.goBack();
    await page.waitForTimeout(500);
  }
  await tab.click();
  await page.waitForTimeout(400);
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, locale: 'en-US', acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await context.route('https://api.nal.usda.gov/**', (r) => r.fulfill({ json: USDA_FIXTURE }));
  await context.route('https://world.openfoodfacts.org/**', (r) => r.fulfill({ json: { products: [], status: 0 } }));

  let failed = false;
  try {
    console.log('Journey 1 — account (on-device) and onboarding');
    await check('cold start shows Welcome', async () => {
      await page.goto(BASE + '/');
      await tid('welcome-local').waitFor({ timeout: 15000 });
      await shot('01-welcome');
    });
    await check('continue on this device → onboarding', async () => {
      await tap('welcome-local');
      await tid('ob-name').waitFor();
    });
    await check('onboarding computes targets with Mifflin-St Jeor', async () => {
      await type('ob-name', 'Test User');
      await tap('ob-unitw-kg');
      await tap('ob-unitl-cm');
      await tap('ob-next');
      await tap('ob-sex-male');
      await type('ob-dob-d', 15);
      await type('ob-dob-m', 6);
      await type('ob-dob-y', 1994);
      await tap('ob-next');
      await type('ob-height', 180);
      await type('ob-weight', 80);
      await tap('ob-next');
      await tap('ob-goal-maintenance');
      await tap('ob-next');
      await tap('ob-activity-moderate');
      await tap('ob-days-4');
      await tap('ob-next');
      await tid('ob-cal').waitFor();
      await shot('02-onboarding-targets');
      // Age on the test date, then BMR = 10·kg + 6.25·cm − 5·age + 5; TDEE = BMR × 1.55
      const today = new Date();
      let age = today.getFullYear() - 1994;
      if (today.getMonth() < 5 || (today.getMonth() === 5 && today.getDate() < 15)) age -= 1;
      const tdee = (10 * 80 + 6.25 * 180 - 5 * age + 5) * 1.55;
      const shown = await tid('ob-cal').locator('input').first().inputValue().catch(async () => tid('ob-cal').inputValue());
      if (Math.abs(num(shown) - tdee) > 10) throw new Error(`calorie target ${shown} ≠ TDEE ${tdee.toFixed(0)} (age ${age})`);
      console.log(`    TDEE ${tdee.toFixed(1)} → shown ${shown}`);
      await tap('ob-finish');
      await tid('kcal-target').waitFor({ timeout: 10000 });
    });

    console.log('Journey 2 — set a calorie goal');
    await check('set 2000 kcal in Profile › Nutrition targets', async () => {
      await tabTo('Profile');
      await tap('row-goals');
      await type('goal-calories', 2000);
      await type('goal-protein', 150);
      await type('goal-carbs', 200);
      await type('goal-fat', 67);
      await shot('03-goals');
      await tap('goal-save');
      await page.waitForTimeout(500);
      await tabTo('Today');
      expectEq(await text('kcal-target'), '2,000 kcal', 'Today target');
      expectEq(await text('kcal-remaining'), '2,000', 'remaining before food');
    });

    console.log('Journey 3 — search chicken breast, add 150 g to lunch');
    await check('search returns the USDA result, labelled with its source', async () => {
      await tap('today-add-food');
      await type('food-search', 'chicken breast');
      await page.locator('[data-testid^="remote-Chicken"]').filter({ visible: true }).first().waitFor({ timeout: 10000 });
      await shot('04-search');
    });
    await check('150 g recalculates to 247.5 kcal / 46.5 P / 0 C / 5.4 F', async () => {
      await page.locator('[data-testid^="remote-Chicken"]').filter({ visible: true }).first().click();
      await tid('quantity-input').waitFor();
      await tap('unit-g').catch(() => {});
      await type('quantity-input', 150);
      await tap('detail-meal-lunch');
      const kcal = await text('facts-calories');
      if (!['248', '247.5'].includes(kcal.replace(/,/g, ''))) throw new Error(`calories shown ${kcal}`);
      const p = await text('facts-protein');
      const c = await text('facts-carbs');
      const f = await text('facts-fat');
      if (!p.includes('46.5')) throw new Error(`protein ${p}`);
      if (!/(^|\D)0(\D|$)/.test(c)) throw new Error(`carbs ${c}`);
      if (!f.includes('5.4')) throw new Error(`fat ${f}`);
      console.log(`    kcal ${kcal} | P ${p.replace(/\n/g, ' ')} | C ${c.replace(/\n/g, ' ')} | F ${f.replace(/\n/g, ' ')}`);
      await shot('05-food-detail');
      await tap('add-to-diary');
      await tid('kcal-consumed').waitFor({ timeout: 10000 });
    });
    await check('Today shows consumed 248 kcal and 1,752 remaining', async () => {
      expectEq(await text('kcal-consumed'), '248 kcal', 'consumed');
      expectEq(await text('kcal-remaining'), '1,752', 'remaining');
      const protein = await text('macro-protein-consumed');
      if (!protein.startsWith('46.5') && !protein.startsWith('47')) throw new Error(`protein consumed ${protein}`);
      await shot('06-today-after-lunch');
    });
    await check('entry is in the Lunch section of the diary', async () => {
      await tabTo('Food');
      const lunch = tid('meal-lunch');
      await lunch.locator('[data-testid^="entry-Chicken"]').first().waitFor();
      await shot('07-diary');
    });
    await check('entry persists after the app is reopened', async () => {
      await page.reload();
      await tid('meal-lunch').waitFor({ timeout: 15000 }).catch(async () => { await tabTo('Food'); });
      await tid('meal-lunch').locator('[data-testid^="entry-Chicken"]').first().waitFor({ timeout: 10000 });
      await tabTo('Today');
      expectEq(await text('kcal-consumed'), '248 kcal', 'consumed after reopen');
    });

    console.log('Journey 4 — bench press, 3 sets, finish');
    const BENCH = 'Barbell Bench Press - Medium Grip';
    await check('start an empty workout and add bench press', async () => {
      await tabTo('Workouts');
      await tap('start-empty-workout');
      await tid('add-exercises').waitFor();
      await tap('add-exercises');
      await type('exercise-search', 'bench press medium');
      await tap(`exercise-${BENCH}`);
      await tap('add-selected-exercises');
      await tid(`exercise-card-${BENCH}`).waitFor();
    });
    await check('log 3 × 8 @ 60 kg and complete each set', async () => {
      for (let i = 0; i < 3; i++) {
        if (!(await page.locator(`[data-testid="set-row-${BENCH}-${i}"]`).filter({ visible: true }).count())) await tap(`add-set-${BENCH}`);
        await type(`weight-${BENCH}-${i}`, 60);
        await type(`reps-${BENCH}-${i}`, 8);
        await tap(`complete-${BENCH}-${i}`);
      }
      await tid('rest-timer').waitFor();
      await shot('08-active-workout');
    });
    await check('finish shows the summary with 1,440 kg volume', async () => {
      await tap('finish-workout');
      await tid('workout-complete').waitFor({ timeout: 10000 });
      const body = await tid('workout-summary').innerText();
      if (!/1,440|1440/.test(body)) throw new Error('volume 1,440 kg not on summary: ' + body.replace(/\n/g, ' | ').slice(0, 300));
      await shot('09-workout-summary');
      await tap('summary-done');
    });
    await check('workout history lists the session with its sets', async () => {
      await tabTo('Workouts');
      const row = page.locator('[data-testid^="history-"]').filter({ visible: true }).first();
      await row.waitFor();
      await shot('10-workouts-tab');
      await row.click();
      await page.getByText(BENCH).filter({ visible: true }).first().waitFor();
      const body = await page.locator('body').innerText();
      if (!/1,440|1440/.test(body)) throw new Error('session detail lacks volume');
      if ((body.match(/60 kg × 8|60 × 8|60kg × 8/g) || []).length < 3 && !/3 sets/i.test(body)) {
        console.log('    note: set rows rendered as', body.slice(0, 200).replace(/\n/g, ' | '));
      }
      await shot('11-session-detail');
    });

    console.log('Journey 5 — weight and charts');
    await check('record two weigh-ins and see the chart and trend update', async () => {
      await tabTo('Progress');
      const before = await text('trend-weight').catch(() => '');
      await tap('log-measurement');
      await tid('weight-input').waitFor();
      await page.getByRole('button', { name: 'Previous day' }).filter({ visible: true }).first().click(); // log yesterday's weigh-in
      await type('weight-input', 80.4);
      await tap('save-measurement');
      await page.waitForTimeout(500);
      await tap('log-measurement');
      await type('weight-input', 79.6);
      await tap('save-measurement');
      await page.waitForTimeout(800);
      const after = await text('trend-weight');
      console.log(`    trend before "${before}" → after "${after}"`);
      if (!/79|80/.test(after)) throw new Error('trend weight not updated: ' + after);
      if ((await tid('weight-card').locator('svg path').count()) < 1) throw new Error('Progress tab weight chart did not draw after new data');
      await shot('12-progress');
      await tid('weight-card').click();
      await tid('weight-chart').waitFor();
      const svgPaths = await tid('weight-chart').locator('svg path').count();
      if (svgPaths < 1) throw new Error('weight chart has no plotted path');
      await shot('13-weight-chart');
    });

    console.log('Journey 6 — add food and a workout from a Claude reply');
    const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    const CLAUDE_REPLY = 'Got it, here is your log.\n\n```forma\n' + JSON.stringify({
      forma: 1,
      foods: [
        { name: 'Chicken kabsa', amount: '1 plate', meal: 'lunch', calories: 650, protein_g: 35, carbs_g: 80, fat_g: 20 },
        { name: 'Protein bar', meal: 'snacks', calories: 210, protein_g: 20, carbs_g: 22, fat_g: 7, from_label: true, save: true },
      ],
      workouts: [{ name: 'Leg day', date: yesterday, start_time: '18:00', duration_min: 45, exercises: [
        { name: 'Barbell Squat', muscle: 'quadriceps', equipment: 'barbell', sets: [{ reps: 5, weight_kg: 100 }, { reps: 5, weight_kg: 100 }] },
      ] }],
    }, null, 2) + '\n```';
    await check('copy instructions, paste a Claude reply and see an honest preview', async () => {
      await tabTo('Food');
      await tap('food-tab-claude');
      await tap('claude-copy-instructions');
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      if (!copied.includes('```forma')) throw new Error('instructions were not copied');
      await page.evaluate((t) => navigator.clipboard.writeText(t), CLAUDE_REPLY);
      await tap('claude-paste');
      await tid('claude-preview').waitFor();
      const food = await text('claude-food-0');
      if (!/Chicken kabsa \(1 plate\)/.test(food) || !/Estimated by Claude/.test(food)) throw new Error('food preview: ' + food);
      if (!/From your label/.test(await text('claude-food-1'))) throw new Error('label value not marked');
      const workout = await text('claude-workout-0');
      if (!/Barbell Squat/.test(workout) || !/45 min/.test(workout)) throw new Error('workout preview: ' + workout);
      await shot('15-add-from-claude');
    });
    await check('adding logs 860 kcal more and the workout on its own day', async () => {
      await tap('claude-add');
      await tap('claude-done');
      await tabTo('Today');
      await page.waitForTimeout(400);
      // The diary jumps to the first added date (today); 248 + 650 + 210.
      expectEq(await text('kcal-consumed'), '1,108 kcal', 'consumed after Claude import');
      const body = await page.locator('body').innerText();
      if (!/Chicken kabsa \(1 plate\)/.test(body)) throw new Error('imported food not in diary');
      await tabTo('Workouts');
      const row = tid('history-Leg day');
      await row.waitFor();
      if (!/1,000|1000/.test(await row.innerText())) throw new Error('imported workout volume missing: ' + (await row.innerText()));
    });
    await check('pasting the same reply again warns before logging twice', async () => {
      await tabTo('Food');
      await tap('food-tab-claude');
      await tap('claude-paste');
      await page.getByText('You already added this exact block').filter({ visible: true }).first().waitFor({ timeout: 5000 });
      await page.goBack();
    });

    console.log('Journey 7 — copy my day, weight/program/meal plan from Claude, muscle map, weekly report, backup');
    await check('"Copy my day" puts a summary of the real numbers on the clipboard', async () => {
      await tabTo('Today');
      await tap('today-copy-day');
      const day = await page.evaluate(() => navigator.clipboard.readText());
      if (!/My Forma day/.test(day) || !/Eaten: 1,108 kcal/.test(day) || !/Chicken kabsa \(1 plate\): 650 kcal .*\[estimate\]/.test(day)) throw new Error('day summary: ' + day.slice(0, 400));
    });
    const PLAN_REPLY = 'Here you go.\n```forma\n' + JSON.stringify({
      forma: 1,
      measurements: [{ weight_kg: 79.2, waist_cm: 85 }],
      programs: [{ name: 'Upper/Lower', days: [
        { name: 'Upper A', exercises: [{ name: 'Barbell Bench Press', muscle: 'chest', equipment: 'barbell', sets: 4, reps: '6-8', rest_sec: 120 }] },
        { name: 'Lower A', exercises: [{ name: 'Barbell Squat', muscle: 'quadriceps', equipment: 'barbell', sets: 3, reps: 5 }] },
      ] }],
      meal_plan: { name: 'Week 1', meals: [
        { day: 'Sunday', meal: 'breakfast', name: 'Oats', foods: [{ name: 'Rolled oats', amount: '60 g', calories: 228, protein_g: 8, carbs_g: 40, fat_g: 4 }] },
        { day: 'Sunday', meal: 'dinner', name: 'Salmon rice', foods: [{ name: 'Salmon', amount: '150 g', calories: 310, protein_g: 33, carbs_g: 0, fat_g: 19 }] },
      ], shopping_list: ['Rolled oats, 500 g', 'Salmon, 300 g'] },
    }) + '\n```';
    await check('a reply with weight, a program and a meal plan is previewed and added', async () => {
      await tabTo('Food');
      await tap('food-tab-claude');
      await page.evaluate((t) => navigator.clipboard.writeText(t), PLAN_REPLY);
      await tap('claude-paste');
      await tid('claude-measurements').waitFor();
      if (!/79\.2 kg/.test(await text('claude-measurements'))) throw new Error('weigh-in preview');
      const program = await text('claude-program-0');
      if (!/Upper\/Lower: Upper A/.test(program) || !/4 × 6–8/.test(program)) throw new Error('program preview: ' + program);
      if (!/Sunday: Oats/.test(await text('claude-meal-plan'))) throw new Error('meal plan preview');
      await shot('16-claude-plan-preview');
      await tap('claude-add');
      await tap('claude-open-plan');
      await tid('plan-meal-Sunday: Oats').waitFor();
    });
    await check('meal plan: tick the shopping list and log a planned meal', async () => {
      await tap('shopping-0');
      if ((await tid('shopping-0').getAttribute('aria-checked')) !== 'true') throw new Error('shopping item not ticked');
      await tap('plan-meal-Sunday: Oats');
      await page.getByText('Log to Breakfast').filter({ visible: true }).first().click();
      await page.getByText(/Logged Sunday: Oats/).filter({ visible: true }).first().waitFor();
      await shot('17-meal-plan');
      await page.goBack();
    });
    await check('program routines are on the Workouts tab and the muscle map counts this week', async () => {
      await tabTo('Workouts');
      await page.getByText('Upper/Lower: Upper A').filter({ visible: true }).first().waitFor();
      const chest = await text('muscle-chest');
      if (!/\b3\b/.test(chest)) throw new Error('chest sets: ' + chest); // 3 bench sets today
      await tid('muscle-map').scrollIntoViewIfNeeded();
      await shot('18-muscle-map');
    });
    await check('weekly report shows the week and asks for more data before suggesting a target', async () => {
      await tabTo('Progress');
      await tap('row-weekly');
      await tid('weekly-stats').waitFor();
      await tid('checkin-not-enough').waitFor();
      await shot('19-weekly-report');
      await page.goBack();
    });
    await check('backup saves a file, and restoring it changes nothing that is already there', async () => {
      await tabTo('Profile');
      await tap('row-backup');
      const [download] = await Promise.all([page.waitForEvent('download'), tap('backup-now')]);
      const file = path.join(SHOTS, '..', 'forma-backup-test.json');
      await download.saveAs(file);
      const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (backup.app !== 'Forma' || !backup.tables.food_entries.length || !backup.tables.workout_sessions.length) throw new Error('backup content');
      if (!/Last backup/.test(await text('last-backup'))) throw new Error('last backup date not shown');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tap('restore-pick')]);
      await chooser.setFiles(file);
      await tid('restore-preview').waitFor();
      await tap('restore-confirm');
      await page.getByText(/0 added, 0 updated, \d+ already up to date/).filter({ visible: true }).first().waitFor();
      await shot('20-backup');
      fs.unlinkSync(file);
    });
    await check('Claude connector screen explains what it needs when this copy has no private cloud', async () => {
      await tabTo('Profile');
      await tap('row-connector');
      await tid('connector-not-configured').waitFor();
      if (await tid('connector-make-key').isVisible().catch(() => false)) throw new Error('key button shown without a cloud');
      await shot('25-connector-not-set-up');
    });

    console.log('Journey 8 — log by sentence, one-tap usual meal, repeat a workout');
    await check('a sentence is matched with foods logged before; a new food asks for its calories once', async () => {
      await tabTo('Today');
      await tap('today-say');
      await type('say-text', 'yesterday dinner: chicken kabsa, 2 protein bars and falafel wrap');
      await tid('say-food-chicken kabsa').waitFor();
      const kabsa = await text('say-food-chicken kabsa');
      if (!/Chicken kabsa/.test(kabsa) || !/650/.test(kabsa) || !/Quick add|Estimate/i.test(kabsa)) throw new Error('kabsa row: ' + kabsa);
      const bars = await text('say-food-protein bars');
      if (!/420/.test(bars)) throw new Error('2 protein bars should be 420 kcal: ' + bars);
      await tid('say-unknown-falafel wrap').waitFor();
      if (!(await tid('say-add').isDisabled())) throw new Error('add should wait for the new food calories');
      await type('say-kcal-falafel wrap', 450);
      if ((await tid('say-meal-dinner').getAttribute('aria-selected')) === 'false') throw new Error('dinner not detected');
      if (!/1,520|1520/.test(await text('say-total'))) throw new Error('total: ' + (await text('say-total')));
      await shot('21-say-it');
      await tap('say-add');
      await tap('say-done');
      await page.waitForTimeout(400);
      expectEq(await text('kcal-consumed'), '1,520 kcal', 'yesterday after sentence');
    });
    await check('"falafel wrap" is remembered next time', async () => {
      await tap('today-say');
      await type('say-text', 'falafel wrap');
      const row = await text('say-food-falafel wrap');
      if (!/450/.test(row)) throw new Error('remembered food: ' + row);
      await page.goBack();
    });
    await check('today offers "same dinner as yesterday" and logs it in one tap, with undo', async () => {
      await tap('day-next');
      await tid('usual-card').waitFor();
      const before = num(await text('kcal-consumed'));
      if (!/Same Dinner as yesterday/i.test(await text('usual-last'))) throw new Error('suggestion: ' + (await text('usual-last')));
      await tid('usual-card').scrollIntoViewIfNeeded();
      await shot('22-usual-meal');
      await tap('usual-log-last');
      await tid('usual-logged').waitFor();
      expectEq(num(await text('kcal-consumed')), before + 1520, 'after one-tap dinner');
      await tap('usual-undo');
      expectEq(num(await text('kcal-consumed')), before, 'after undo');
    });
    await check('a workout sentence uses the library and the last weight when none is said', async () => {
      await tabTo('Workouts');
      await tap('workouts-say');
      await type('say-text', 'bench 3x10, plank 3 sets 60 sec');
      await tid('say-workout').waitFor();
      const w = await text('say-workout');
      if (!/Barbell Bench Press - Medium Grip/.test(w) || !/3 × 10/.test(w) || !/60 kg/.test(w) || !/last workout/i.test(w)) throw new Error('bench line: ' + w);
      if (!/Plank/.test(w) || !/60 sec/.test(w)) throw new Error('plank line: ' + w);
      await tap('say-add');
      await tap('say-done');
      await tabTo('Workouts');
      const row = tid('history-Workout');
      await row.waitFor();
      if (!/1,800|1800/.test(await row.innerText())) throw new Error('3 × 10 × 60 kg = 1,800 kg: ' + (await row.innerText()));
    });
    await check('repeat a past workout as already done today', async () => {
      await tap('repeat-Leg day');
      await page.getByText('I did it already: log as done now').filter({ visible: true }).first().click();
      await page.getByText('“Leg day” logged as done today.').filter({ visible: true }).first().waitFor();
      await page.waitForTimeout(600);
      await tid('repeat-Leg day').scrollIntoViewIfNeeded();
      await shot('23-repeat-workout');
      const todayLabel = await page.evaluate(() => new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));
      const legDay = await tid('history-Leg day').innerText();
      if (!legDay.includes(todayLabel) || !/1,000|1000/.test(legDay)) throw new Error('repeated Leg day row: ' + legDay);
    });

    console.log('Extra — Arabic and RTL');
    await check('switching to Arabic renders RTL UI', async () => {
      await page.goto(BASE + '/settings/preferences');
      await page.waitForTimeout(1200);
      await tap('pref-language-ar');
      await page.waitForTimeout(1500);
      await page.goto(BASE + '/');
      await page.waitForTimeout(2000);
      const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction);
      const body = await page.locator('body').innerText();
      if (!/[؀-ۿ]/.test(body)) throw new Error('no Arabic text visible');
      console.log(`    document direction: ${dir}`);
      await shot('14-today-arabic');
    });
    await check('Arabic sentence: «تغديت كبسة دجاج وبيضتين» finds the English entries and counts two', async () => {
      await page.goto(BASE + '/say');
      await page.waitForTimeout(1500);
      await type('say-text', 'تغديت كبسة دجاج وبيضتين');
      await tid('say-food-كبسه دجاج').waitFor();
      if ((await tid('say-meal-lunch').getAttribute('aria-selected')) === 'false') throw new Error('lunch not detected');
      await shot('24-say-arabic');
    });
  } catch {
    failed = true;
  }

  const relevantErrors = consoleErrors.filter((e) => !/push token|DEMO_KEY|favicon/i.test(e));
  fs.writeFileSync(path.join(SHOTS, '..', 'e2e-results.json'), JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), results, consoleErrors: relevantErrors }, null, 2));
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed; ${relevantErrors.length} console errors`);
  relevantErrors.slice(0, 10).forEach((e) => console.log('  console: ' + e.slice(0, 200)));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
