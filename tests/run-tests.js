'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const data = require('../dist/recipe-data.js');
const engine = require('../dist/recipe-engine.js');
const libraryData = require('../dist/recipe-library-data.js');
const library = require('../dist/recipe-library.js');
const ai = require('../dist/recipe-ai.js');

const root = path.resolve(__dirname, '..');
let passed = 0;
let failed = 0;
const testQueue = [];

function test(name, run) {
  testQueue.push({ name, run });
}

function recipe(overrides = {}) {
  return engine.generateRecipe({
    ingredients: '雞腿肉、白飯、菜心',
    seasonings: '豉油、薑、蔥',
    cuisine: 'cantonese',
    flavor: 'ginger-scallion',
    tools: ['wok', 'rice-cooker'],
    servings: 2,
    timeLimit: 40,
    dietaryNeeds: '',
    budgetEnabled: true,
    visualEnabled: true,
    currency: 'CAD',
    budgetLimit: 15,
    ...overrides
  });
}

function matchConfig(overrides = {}) {
  return {
    ingredients: '廣東菜心 350g',
    seasonings: '蒜蓉 25g、鹽 4g、白糖 2g、花生油 20ml、清水 20ml',
    cuisine: 'cantonese',
    flavor: 'garlic-herb',
    tools: ['wok'],
    servings: 2,
    timeLimit: 20,
    dietaryNeeds: '',
    budgetEnabled: true,
    visualEnabled: true,
    currency: 'CAD',
    budgetLimit: 15,
    ...overrides
  };
}

test('generates a complete Cantonese recipe', () => {
  const result = recipe();
  assert.match(result.title, /廣東/);
  assert.equal(result.servings, 2);
  assert.equal(result.tool.id, 'wok');
  assert.equal(result.steps.length, 5);
  assert.ok(result.ingredients.length >= 3);
  assert.ok(result.seasonings.length >= 3);
  assert.equal(result.image, 'assets/dish-east-asian.png');
});

test('scales inferred ingredient grams by serving count', () => {
  const two = recipe({ ingredients: '雞腿肉', servings: 2 });
  const four = recipe({ ingredients: '雞腿肉', servings: 4 });
  assert.equal(four.ingredients[0].grams, two.ingredients[0].grams * 2);
});

test('preserves an explicit gram amount', () => {
  const result = recipe({ ingredients: '雞腿肉 315g', servings: 6 });
  assert.equal(result.ingredients[0].grams, 315);
  assert.equal(result.ingredients[0].inferred, false);
});

test('supports amount-first gram syntax', () => {
  assert.deepEqual(engine.parseExplicitAmount('250g tofu'), { name: 'tofu', grams: 250 });
  assert.deepEqual(engine.parseExplicitAmount('300 克 雞肉'), { name: '雞肉', grams: 300 });
});

test('splits English and Chinese separators', () => {
  assert.deepEqual(engine.splitList('雞肉, rice，菜心、薑;蒜；蔥\n蛋'), ['雞肉', 'rice', '菜心', '薑', '蒜', '蔥', '蛋']);
});

test('does not duplicate exact flavor seasonings', () => {
  const result = recipe({ seasonings: '豉油、薑、蔥' });
  assert.equal(result.seasonings.filter((item) => item.name === '薑').length, 1);
  assert.equal(result.seasonings.filter((item) => item.name === '蔥').length, 1);
});

test('uses the fastest selected tool when the time limit is tight', () => {
  const result = recipe({ tools: ['rice-cooker', 'wok'], timeLimit: 20 });
  assert.equal(result.tool.id, 'wok');
  assert.match(result.timeWarning, /超過 20 分鐘/);
});

test('selects a tool that fits the time limit when available', () => {
  const result = recipe({ tools: ['rice-cooker', 'wok'], timeLimit: 40 });
  assert.equal(result.tool.id, 'wok');
  assert.equal(result.timeWarning, '');
});

test('adds pre-cooking guidance for grains used with an air fryer', () => {
  const result = recipe({ ingredients: 'black beans, rice', tools: ['air-fryer'] });
  assert.ok(result.steps.some((step) => step.text.includes('先按包裝煮熟')));
});

test('shows substitutions when the rough budget is exceeded', () => {
  const result = recipe({ budgetLimit: 1 });
  assert.equal(result.budget.over, true);
  assert.ok(result.budget.substitutions.length >= 2);
});

test('converts rough budget display currency', () => {
  const cad = recipe({ currency: 'CAD' });
  const hkd = recipe({ currency: 'HKD' });
  assert.ok(hkd.budget.total > cad.budget.total);
  assert.equal(hkd.budget.symbol, 'HK$');
});

test('flags a vegan and meat conflict', () => {
  const result = recipe({ dietaryNeeds: '純素' });
  assert.ok(result.safety.warnings.some((warning) => warning.includes('動物性')));
});

test('checks allergens in seasonings as well as ingredients', () => {
  const result = recipe({ ingredients: '菜心', seasonings: '芝麻油', dietaryNeeds: '芝麻過敏' });
  assert.ok(result.safety.warnings.some((warning) => warning.includes('芝麻')));
});

test('includes Health Canada poultry guidance', () => {
  const result = recipe({ ingredients: 'chicken, broccoli' });
  assert.ok(result.safety.temperatures.some((item) => item.includes('74°C')));
  assert.match(data.healthCanadaUrl, /^https:\/\/www\.canada\.ca\//);
});

test('rejects an empty ingredient list', () => {
  assert.throws(() => recipe({ ingredients: '  ' }), /最少輸入一種食材/);
});

test('every cuisine maps to a bundled image group', () => {
  const allowed = new Set(['east-asian', 'south-asian', 'mediterranean', 'latin']);
  data.cuisines.forEach((cuisine) => assert.ok(allowed.has(cuisine.region), cuisine.id));
});

test('all core datasets have unique IDs', () => {
  [data.cuisines, data.flavors, data.tools].forEach((items) => {
    assert.equal(new Set(items.map((item) => item.id)).size, items.length);
  });
});

test('imported library contains 1,000 unique records with safe default visibility', () => {
  assert.equal(libraryData.recipes.length, 1000);
  assert.equal(new Set(libraryData.recipes.map((record) => record.id)).size, 1000);
  assert.deepEqual(libraryData.counts, {
    total: 1000,
    visibleByDefault: 100,
    cantoneseEditorial: 100,
    legacyDemo: 100,
    syntheticDemo: 800
  });
  assert.ok(libraryData.recipes.every((record) => record.test_kitchen_validated === false));
  assert.ok(libraryData.recipes.every((record) => record.ready_to_cook === false));
  assert.ok(libraryData.recipes.every((record) => record.image_url === null));
});

test('Cantonese editorial source overrides matching master IDs without duplicates', () => {
  const record = libraryData.recipes.find((item) => item.id === 'RC-0101');
  assert.equal(record.title_en, 'Crispy roast pork belly');
  assert.equal(record._codex_import.scope, 'cantonese_editorial');
  assert.equal(record._codex_import.source_file, 'gemini cantonese_100_recipes.txt');
  assert.equal(record._codex_import.production_visible, true);
  assert.equal(record.steps_zh_hant.length, 5);
  assert.equal(record.steps_en.length, 4);
});

test('legacy and synthetic demo recipes stay hidden until explicitly included', () => {
  const normal = library.search(libraryData.recipes, { query: '', cuisine: 'all', includeDemos: false });
  const all = library.search(libraryData.recipes, { query: '', cuisine: 'all', includeDemos: true });
  assert.equal(normal.length, 100);
  assert.equal(all.length, 1000);
  assert.ok(normal.every((record) => record._codex_import.scope === 'cantonese_editorial'));
  assert.equal(all.find((record) => record.id === 'RC-0001')._codex_import.scope, 'legacy_demo');
  assert.equal(all.find((record) => record.id === 'RC-0201')._codex_import.scope, 'synthetic_demo');
});

test('library search matches supplied Cantonese and English content', () => {
  assert.ok(library.search(libraryData.recipes, { query: '豉油雞' }).some((record) => record.id === 'RC-0103'));
  assert.ok(library.search(libraryData.recipes, { query: 'soy sauce chicken' }).some((record) => record.id === 'RC-0103'));
  assert.equal(library.search(libraryData.recipes, { query: 'RC-0001' }).length, 0);
  assert.equal(library.search(libraryData.recipes, { query: 'RC-0001', includeDemos: true }).length, 1);
});

test('main-form matching selects a compatible source recipe from all supplied inputs', () => {
  const config = matchConfig();
  const match = library.matchRecipe(libraryData.recipes, config);
  assert.ok(match);
  assert.equal(match.record.id, 'RC-0179');
  assert.equal(match.mainCoverage, 1);
  assert.equal(match.seasoningCoverage, 1);
  assert.deepEqual(match.missing, []);

  const opened = library.toAppRecipe(match.record, 4, { config: { ...config, servings: 4 }, match });
  assert.equal(opened.importedMeta.sourceId, 'RC-0179');
  assert.equal(opened.steps[0].text, match.record.steps_zh_hant[0]);
  assert.equal(opened.ingredients[0].quantity, match.record.ingredients[0].quantity * 2);
  assert.match(opened.importedMeta.matchNotice[1], /every required item was listed/i);
  assert.equal(opened.sourceInput.ingredients, config.ingredients);
  assert.deepEqual(opened.selectedTools, ['wok']);
});

test('a partial library match clearly reports every unlisted requirement', () => {
  const config = matchConfig({ ingredients: '菜心', seasonings: '' });
  const match = library.matchRecipe(libraryData.recipes, config);
  assert.ok(match);
  assert.equal(match.record.id, 'RC-0179');
  assert.equal(match.missingMain.length, 0);
  assert.equal(match.missingSeasonings.length, 5);

  const opened = library.toAppRecipe(match.record, 2, { config, match });
  assert.match(opened.importedMeta.matchNotice[0], /蒜蓉/);
  assert.match(opened.importedMeta.matchNotice[1], /minced garlic/);
});

test('main-form matching respects cuisine, tools and obvious dietary conflicts', () => {
  assert.equal(library.matchRecipe(libraryData.recipes, matchConfig({ cuisine: 'japanese' })), null);
  assert.equal(library.matchRecipe(libraryData.recipes, matchConfig({ tools: ['oven'] })), null);
  const porkConfig = matchConfig({
    ingredients: '梅頭豬肉',
    seasonings: '海鮮醬、生抽、老抽、玫瑰露酒、蜜糖',
    tools: ['oven'],
    timeLimit: 300,
    dietaryNeeds: '素食 vegetarian'
  });
  assert.equal(library.matchRecipe(libraryData.recipes, porkConfig), null);
});

test('main-form matching never promotes hidden demo recipes', () => {
  const match = library.matchRecipe(libraryData.recipes, matchConfig());
  assert.ok(match);
  assert.equal(match.record._codex_import.production_visible, true);
  assert.equal(match.record._codex_import.scope, 'cantonese_editorial');
});

test('opening an imported recipe scales g and ml without inventing missing data', () => {
  const source = libraryData.recipes.find((record) => record.id === 'RC-0101');
  const opened = library.toAppRecipe(source, 2, { createdAt: '2026-10-08T00:00:00.000Z' });
  assert.equal(opened.servings, 2);
  assert.equal(opened.ingredients[0].quantity, 400);
  assert.equal(opened.ingredients[0].unit, 'g');
  assert.equal(opened.seasonings.find((item) => item.nameEn === 'rose wine').quantity, 7.5);
  assert.equal(opened.budget, null);
  assert.equal(opened.image, 'assets/recipe-placeholder.svg');
  assert.equal(opened.importedMeta.testKitchenValidated, false);
  assert.equal(opened.importedMeta.readyToCook, false);
  assert.equal(opened.importedMeta.incompleteEnglishMethod, true);
  assert.equal(opened.steps[4].textEn, '');
});

test('browser document is a complete HTML page', () => {
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<html\s+lang="zh-Hant-HK">/i);
  assert.match(html, /<script src="recipe-data\.js"><\/script>/);
  assert.match(html, /<script src="recipe-engine\.js"><\/script>/);
  assert.match(html, /<script src="recipe-library-data\.js"><\/script>/);
  assert.match(html, /<script src="recipe-library\.js"><\/script>/);
  assert.match(html, /<script src="app\.js"><\/script>/);
  assert.match(fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8'), /library\.rankRecipes\(libraryData\.recipes, config\)/);
});

test('HTML IDs are unique and app selectors exist', () => {
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate HTML id');
  const selectors = [...app.matchAll(/\$\('#([^']+)'\)/g)].map((match) => match[1]);
  selectors.forEach((id) => assert.ok(ids.includes(id), `missing #${id}`));
});

test('every local static reference exists', () => {
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="((?!https?:|#)[^"]+)"/g)].map((match) => match[1]);
  references.forEach((reference) => {
    assert.ok(fs.existsSync(path.join(root, 'dist', reference)), reference);
  });
  ['east-asian', 'south-asian', 'mediterranean', 'latin'].forEach((region) => {
    assert.ok(fs.existsSync(path.join(root, 'dist', 'assets', `dish-${region}.png`)));
  });
});

test('browser scripts have valid JavaScript syntax', () => {
  ['recipe-data.js', 'recipe-engine.js', 'recipe-library-data.js', 'recipe-library.js', 'recipe-ai.js', 'app.js'].forEach((file) => {
    const source = fs.readFileSync(path.join(root, 'dist', file), 'utf8');
    assert.doesNotThrow(() => new Function(source), file);
  });
});

// Cantonese + English -----------------------------------------------------------------------------

const CJK = /[㐀-鿿]/;

test('every cuisine, flavor and tool has English text and no stray Chinese in it', () => {
  data.cuisines.forEach((cuisine) => {
    assert.ok(cuisine.shortEn && cuisine.noteEn, cuisine.id);
    assert.doesNotMatch(cuisine.shortEn + cuisine.noteEn, CJK, cuisine.id);
  });
  data.flavors.forEach((flavor) => {
    assert.ok(flavor.labelEn && flavor.descriptionEn, flavor.id);
    assert.doesNotMatch(flavor.labelEn + flavor.descriptionEn, CJK, flavor.id);
    flavor.additions.forEach(([zh, grams, en]) => {
      assert.ok(en && grams > 0, `${flavor.id}: ${zh}`);
      assert.doesNotMatch(en, CJK, `${flavor.id}: ${zh}`);
    });
  });
  data.tools.forEach((tool) => {
    assert.ok(tool.shortEn && tool.phraseEn, tool.id);
    assert.doesNotMatch(tool.shortEn + tool.phraseEn, CJK, tool.id);
  });
});

test('glossary entries are complete and no spelling belongs to two foods', () => {
  assert.ok(data.glossary.length >= 100);
  const owners = new Map();
  data.glossary.forEach((entry) => {
    assert.match(entry.zh, CJK, entry.en);
    assert.ok(entry.en, entry.zh);
    assert.doesNotMatch(entry.en, CJK, entry.zh);
    [entry.zh, entry.en, ...entry.aliases].forEach((spelling) => {
      const key = engine.normalize(spelling);
      if (owners.has(key)) assert.equal(owners.get(key), entry, `"${spelling}" is used by two glossary entries`);
      owners.set(key, entry);
    });
  });
});

test('glossary translates known foods in both directions and never guesses', () => {
  assert.equal(engine.nameVariants('雞腿肉').en, 'chicken thigh');
  assert.equal(engine.nameVariants('Chicken Thighs').zh, '雞腿肉');
  assert.equal(engine.nameVariants('Chicken Thighs').en, 'Chicken Thighs');
  assert.equal(engine.nameVariants('牛油果').en, 'avocado');
  assert.equal(engine.nameVariants('dragon fruit').zh, '');
  assert.equal(engine.nameVariants('龍珠果').en, '');
  assert.equal(engine.nameVariants('pepper').zh, '', 'bare "pepper" is ambiguous');
});

test('English-typed foods get Cantonese names and Cantonese-typed foods get English names', () => {
  const english = recipe({ ingredients: 'chicken thigh, rice, choy sum', seasonings: 'soy sauce, ginger, scallions' });
  assert.deepEqual(english.ingredients.map((item) => item.nameZh), ['雞腿肉', '白飯', '菜心']);
  assert.match(english.title, /雞腿肉/);
  assert.match(english.titleEn, /Chicken Thigh/);
  assert.match(english.steps[0].text, /雞腿肉、白飯、菜心/);
  const cantonese = recipe();
  assert.deepEqual(cantonese.ingredients.map((item) => item.nameEn), ['chicken thigh', 'steamed rice', 'choy sum']);
  assert.match(cantonese.steps[0].textEn, /chicken thigh, steamed rice and choy sum/);
});

test('the same seasoning typed in English is not suggested a second time', () => {
  const result = recipe({ seasonings: 'soy sauce, ginger, scallions' });
  assert.equal(result.seasonings.length, 3);
  assert.ok(result.seasonings.every((item) => !item.suggested));
});

test('suggested seasonings read naturally in English sentences', () => {
  const result = recipe({ seasonings: 'soy sauce, ginger, scallions', flavor: 'garlic-herb' });
  assert.match(result.steps[0].textEn, /scallions and garlic\)/);
  assert.equal(result.seasonings.find((item) => item.suggested).nameEn, 'Garlic');
});

test('every recipe has English beside every Cantonese text, for every tool', () => {
  ['wok', 'rice-cooker', 'steamer', 'pot', 'oven', 'air-fryer'].forEach((tool) => {
    const result = recipe({ tools: [tool], timeLimit: 10, budgetLimit: 1, dietaryNeeds: 'vegan, gluten-free' });
    const english = [
      result.titleEn, result.descriptionEn, result.imageAltEn, result.timeWarningEn,
      ...result.safety.temperaturesEn, ...result.safety.warningsEn,
      ...result.budget.substitutionsEn, result.budget.disclaimerEn
    ];
    english.forEach((text) => {
      assert.ok(text, `${tool}: empty English text`);
      assert.doesNotMatch(text, CJK, `${tool}: ${text}`);
      assert.doesNotMatch(text, /undefined|\$\{|\[object/, `${tool}: ${text}`);
    });
    result.steps.forEach((step) => {
      assert.ok(step.titleEn && step.textEn, `${tool} step ${step.number}`);
      assert.doesNotMatch(step.titleEn + step.textEn, CJK, `${tool} step ${step.number}`);
      assert.doesNotMatch(step.titleEn + step.textEn, /undefined|\$\{|\[object/, `${tool} step ${step.number}`);
    });
    assert.equal(result.safety.warningsEn.length, result.safety.warnings.length);
    assert.equal(result.safety.temperaturesEn.length, result.safety.temperatures.length);
    assert.equal(result.budget.substitutionsEn.length, result.budget.substitutions.length);
    assert.ok(result.safety.warnings.length >= 3, 'vegan + gluten-free + general warning');
  });
});

test('unknown foods are shown as typed instead of being mistranslated', () => {
  const result = recipe({ ingredients: '龍珠果, dragon fruit' });
  assert.equal(result.ingredients[0].nameEn, '');
  assert.equal(result.ingredients[1].nameZh, '');
  assert.match(result.steps[0].textEn, /龍珠果 and dragon fruit/);
});

test('the empty-input error and the gram labels are bilingual', () => {
  assert.throws(
    () => recipe({ ingredients: '  ' }),
    (error) => /最少輸入一種食材/.test(error.message) && error.messageEn === 'Please enter at least one ingredient.'
  );
  assert.equal(engine.formatGrams(260), '260 克');
  assert.equal(engine.formatGramsEn(260), '260 g');
  assert.equal(engine.formatGramsEn(1.5), '1.5 g');
});

test('every interface message is a complete Cantonese + English pair', () => {
  const keys = Object.keys(data.ui);
  assert.ok(keys.length >= 30);
  keys.forEach((key) => {
    const value = data.ui[key];
    const pair = typeof value === 'function' ? value(2, 'x', 'y') : value;
    assert.ok(Array.isArray(pair) && pair.length === 2 && pair[0] && pair[1], key);
    assert.match(pair[0], CJK, key);
    assert.doesNotMatch(pair[1], CJK, key);
  });
  assert.deepEqual(data.ui.servings(1), ['1 人份', '1 serving']);
  assert.deepEqual(data.ui.servings(3), ['3 人份', '3 servings']);
});

test('app.js only uses interface messages that exist', () => {
  const app = fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8');
  const used = new Set([...app.matchAll(/\bui\.([A-Za-z]+)/g)].map((match) => match[1]));
  assert.ok(used.size >= 20);
  used.forEach((key) => assert.ok(key in data.ui, `ui.${key} is missing from recipe-data.js`));
});

test('page text is bilingual: each English span follows a Cantonese span and is marked lang="en"', () => {
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const english = [...html.matchAll(/<span class="en[^"]*"/g)].length;
  const pairs = [...html.matchAll(/<span class="zh">[^<]*<\/span>\s*<span class="en(?: inline)?" lang="en">[^<]+<\/span>/g)].length;
  assert.ok(english >= 60, `only ${english} English spans`);
  assert.equal(pairs, english, 'every English span must directly follow a Cantonese span and carry lang="en"');
  [...html.matchAll(/<span class="en(?: inline)?" lang="en">([^<]+)<\/span>/g)].forEach((match) => {
    assert.doesNotMatch(match[1], CJK, match[1]);
  });
  assert.match(html, /<title>[^<]*What's for dinner\?/);
  assert.match(html, /name="description" content="[^"]*Enter your ingredients/);
});

// Understanding what the user typed ----------------------------------------------------------------

function requirement(zh, en, role = 'ingredient') {
  return { name: zh, name_zh_hant: zh, name_en: en, role };
}

function pantryConfig(overrides = {}) {
  return {
    ingredients: '',
    seasonings: '',
    cuisine: 'cantonese',
    flavor: 'ginger-scallion',
    tools: ['wok', 'rice-cooker'],
    servings: 2,
    timeLimit: 40,
    dietaryNeeds: '',
    ...overrides
  };
}

function ranked(overrides) {
  return library.rankRecipes(libraryData.recipes, pantryConfig(overrides));
}

const visibleRecords = libraryData.recipes.filter((record) => record._codex_import.production_visible);

test('a specific cut satisfies a generic request, but a different cut does not', () => {
  const generic = requirement('嫩雞肉', 'tender chicken pieces');
  assert.equal(library.pantryItemMatches('雞腿肉', generic), true);
  assert.equal(library.pantryItemMatches('chicken thigh', generic), true);
  assert.equal(library.pantryItemMatches('雞', requirement('無骨雞腿肉', 'boneless chicken thigh')), true);
  assert.equal(library.pantryItemMatches('雞胸肉', requirement('無骨雞腿肉', 'boneless chicken thigh')), false);
  assert.equal(library.pantryItemMatches('雞腿肉', requirement('全雞', 'whole chicken')), false);
  assert.equal(library.pantryItemMatches('雞', requirement('雞爪', 'chicken feet')), false, 'plain chicken is not chicken feet');
});

test('look-alike words are never confused', () => {
  assert.equal(library.pantryItemMatches('雞蛋', requirement('嫩雞肉', 'tender chicken pieces')), false);
  assert.equal(library.pantryItemMatches('牛油果', requirement('牛肉片', 'beef slices')), false);
  assert.equal(library.pantryItemMatches('油', requirement('蠔油', 'oyster sauce', 'seasoning')), false);
  assert.equal(library.pantryItemMatches('oil', requirement('生抽', 'light soy sauce', 'seasoning')), false);
  assert.equal(library.pantryItemMatches('sesame oil', requirement('花生油', 'peanut oil', 'seasoning')), false);
  assert.equal(library.pantryItemMatches('蝦', requirement('大澳蝦醬', 'Tai O shrimp paste', 'seasoning')), false);
  assert.equal(library.pantryItemMatches('魚', requirement('魚露', 'fish sauce', 'seasoning')), false);
  assert.equal(library.pantryItemMatches('皮蛋', requirement('雞蛋', 'egg')), false);
  assert.equal(library.pantryItemMatches('生抽', requirement('老抽', 'dark soy sauce', 'seasoning')), false);
});

test('everyday words in either language reach the library wording', () => {
  assert.equal(library.pantryItemMatches('oil', requirement('花生油', 'peanut oil', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('油', requirement('菜籽油', 'canola oil', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('豉油', requirement('生抽', 'light soy sauce', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('soy sauce', requirement('蒸魚豉油', 'seasoned soy sauce', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('米酒', requirement('紹興酒', 'Shaoxing wine', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('tofu', requirement('板豆腐', 'firm tofu')), true);
  assert.equal(library.pantryItemMatches('green onions', requirement('蔥花', 'chopped scallions', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('蔥', requirement('大蔥/紅蔥頭', 'scallions and shallots', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('冬菇', requirement('鮮香菇片', 'fresh shiitake sliced')), true);
  assert.equal(library.pantryItemMatches('mushrooms', requirement('鮮草菇/白蘑菇', 'fresh mushrooms sliced')), true);
  assert.equal(library.pantryItemMatches('rice', requirement('熟冷白飯', 'cold cooked rice')), true);
  assert.equal(library.pantryItemMatches('noodles', requirement('全蛋幼生麵', 'thin egg noodles')), true);
  assert.equal(library.pantryItemMatches('糖', requirement('冰糖', 'rock sugar', 'seasoning')), true);
  assert.equal(library.pantryItemMatches('choy sum', requirement('鮮菜心/豆苗', 'choy sum or pea shoots')), true);
});

test('typed amounts, counts and notes are ignored when matching', () => {
  assert.deepEqual(library.splitInput('雞腿肉 300g, 2 eggs、蒜(切片)、  3 cloves garlic ; 100 ml water'), ['雞腿肉', 'eggs', '蒜', 'garlic', 'water']);
});

test('every ingredient name in the visible recipes is understood by the food table', () => {
  visibleRecords.forEach((record) => record.ingredients.forEach((item) => {
    const concepts = new Set();
    [item.name_zh_hant, item.name_en].forEach((text) => String(text).split(/\s*[/／]\s*|\s+or\s+|或/i).forEach((part) => {
      library.conceptsOf(part, 'requirement').forEach((id) => concepts.add(id));
    }));
    assert.ok(concepts.size, `${record.id}: ${item.name_zh_hant} | ${item.name_en}`);
  }));
});

test('every food-table name resolves to its own concept and names a known parent', () => {
  const ids = new Set(library.foodConcepts.map((row) => row.id));
  assert.equal(ids.size, library.foodConcepts.length, 'duplicate concept id');
  library.foodConcepts.forEach((row) => {
    if (row.parent) assert.ok(ids.has(row.parent), `${row.id} has unknown parent ${row.parent}`);
    [...row.zh, ...row.en].forEach((name) => {
      const pantryOnly = name.startsWith('~');
      const clean = name.replace(/^[=~]+/, '');
      assert.ok(library.conceptsOf(clean, pantryOnly ? 'pantry' : 'requirement').has(row.id), `${row.id}: "${name}"`);
    });
  });
});

test('the default Cantonese example finds a complete library recipe that uses everything typed', () => {
  const [best] = ranked({ ingredients: '牛肉、菜心', seasonings: '蒜蓉、生抽、蠔油、紹興酒、生粉、花生油', flavor: 'soy-savory' });
  assert.equal(best.record.id, 'RC-0158');
  assert.deepEqual(best.missing, []);
  assert.deepEqual(best.unusedInputs, []);
  assert.equal(best.inputUse, 1);
});

test('typed ingredients steer the choice: chicken input finds a chicken dish, not a lone vegetable', () => {
  const english = ranked({ ingredients: 'chicken thigh, rice, choy sum', seasonings: 'soy sauce, ginger, scallion' });
  assert.equal(english[0].record.id, 'RC-0139');
  assert.deepEqual(english[0].unusedMain, ['rice', 'choy sum']);
  assert.equal(ranked({ ingredients: '雞腿肉、白飯、菜心', seasonings: '豉油、薑、蔥' })[0].record.id, 'RC-0139');
  assert.equal(ranked({ ingredients: '雞腿肉 300g, choy sum 200g, 白飯', seasonings: 'soy sauce 10ml、ginger' })[0].record.id, 'RC-0139');
});

test('other realistic pantries find the matching classic dish', () => {
  assert.equal(ranked({ ingredients: '蝦、雞蛋、蔥', seasonings: '鹽、油' })[0].record.id, 'RC-0114');
  assert.equal(ranked({ ingredients: '豆腐、豬肉碎、冬菇', seasonings: '生抽、蠔油、生粉、油' })[0].record.id, 'RC-0184');
  assert.equal(ranked({ ingredients: '五花腩', seasonings: '鹽、糖、白醋', tools: ['oven'], timeLimit: 300 })[0].record.id, 'RC-0101');
});

test('a recipe that uses more of the typed ingredients outranks one that ignores them', () => {
  const results = ranked({ ingredients: '蝦、雞蛋、蔥', seasonings: '鹽、油' });
  const first = results[0];
  assert.equal(first.record.id, 'RC-0114');
  results.slice(1).forEach((other) => assert.ok(other.score < first.score, other.record.id));
  const vegetableOnly = results.find((candidate) => candidate.record.id === 'RC-0179');
  assert.ok(!vegetableOnly || vegetableOnly.unusedMain.length > first.unusedMain.length);
});

test('every flavor choice in the form contributes to ranking where the recipe text allows it', () => {
  const record = visibleRecords.find((item) => item.id === 'RC-0158');
  assert.ok(library.flavorScore(record, 'soy-savory') > 0, 'soy-savory is the form id');
  const curry = visibleRecords.find((item) => /咖喱|curry/i.test(`${item.title_zh_hant} ${item.title_en} ${item.flavor_name_en}`));
  if (curry) assert.ok(library.flavorScore(curry, 'curry-spiced') > 0, 'curry-spiced is the form id');
  data.flavors.forEach((flavor) => assert.equal(typeof library.flavorScore(record, flavor.id), 'number'));
});

test('"everything listed" mode keeps only recipes with nothing missing', () => {
  const loose = ranked({ ingredients: '蝦、雞蛋、蔥', seasonings: '鹽、油' });
  const strict = ranked({ ingredients: '蝦、雞蛋、蔥', seasonings: '鹽、油', strictPantry: true });
  assert.ok(loose.some((candidate) => candidate.missing.length > 0));
  assert.ok(strict.length >= 1);
  strict.forEach((candidate) => assert.equal(candidate.missing.length, 0, candidate.record.id));
  assert.equal(strict[0].record.id, 'RC-0114');
  assert.deepEqual(ranked({ ingredients: '雞腿肉、白飯、菜心', seasonings: '豉油、薑、蔥', strictPantry: true }), []);
});

test('when nothing matches, the page can say what to change', () => {
  const hint = (overrides) => library.explainNoMatch(libraryData.recipes, pantryConfig(overrides));
  const tools = hint({ ingredients: 'broccoli' });
  assert.match(tools[0][0], /蒸鍋/);
  assert.match(tools[0][1], /steamer/);
  assert.match(hint({ ingredients: '牛肉、菜心', cuisine: 'japanese' })[0][1], /Cantonese/);
  assert.match(hint({ ingredients: '蝦、雞蛋', dietaryNeeds: 'vegan' })[0][1], /dietary/i);
  assert.match(hint({ ingredients: 'xyzzy' })[0][1], /enough of the main ingredients/);
  const strict = hint({ ingredients: '雞腿肉、白飯、菜心', seasonings: '豉油、薑、蔥', strictPantry: true });
  assert.match(strict[0][1], /Ginger and scallion chicken claypot/);
  assert.ok(strict.length <= 2);
  hint({ ingredients: 'xyzzy' }).forEach(([zh, en]) => {
    assert.match(zh, CJK);
    assert.doesNotMatch(en, CJK);
  });
});

test('the notice for a matched recipe names unused items and keeps the source steps untouched', () => {
  const config = pantryConfig({ ingredients: 'chicken thigh, rice, choy sum', seasonings: 'soy sauce, ginger, scallion' });
  const [best] = library.rankRecipes(libraryData.recipes, config);
  const opened = library.toAppRecipe(best.record, 3, { config, match: best });
  assert.match(opened.importedMeta.matchNotice[0], /冇用到：rice、choy sum/);
  assert.match(opened.importedMeta.matchNotice[1], /Not used by this recipe: rice, choy sum/);
  assert.deepEqual(opened.importedMeta.inputMatch.unusedInputs, ['rice', 'choy sum']);
  opened.steps.forEach((step, index) => {
    assert.equal(step.text, best.record.steps_zh_hant[index]);
    assert.equal(step.textEn, best.record.steps_en[index] || '');
  });
  assert.equal(opened.sourceInput.strictPantry, false);
});

test('the source food-safety step is labeled as a safety check and nothing else is renamed', () => {
  const record = visibleRecords.find((item) => item.id === 'RC-0179');
  const opened = library.toAppRecipe(record, 2);
  assert.equal(opened.steps[4].title, '安全檢查');
  assert.equal(opened.steps[4].titleEn, 'Safety check');
  assert.equal(opened.steps[4].icon, '✓');
  assert.equal(opened.steps[0].title, '步驟 1');
  assert.equal(opened.steps[0].titleEn, 'Step 1');
});

test('the page offers the strict switch and the other-options list that app.js drives', () => {
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8');
  ['strict-pantry', 'match-options', 'match-option-list'].forEach((id) => {
    assert.match(html, new RegExp(`id="${id}"`), id);
    assert.match(app, new RegExp(`'#${id}'`), id);
  });
  assert.match(html, /<input id="strict-pantry" type="checkbox">/, 'strict mode starts switched off');
  ['optionSwitched', 'optionShowing', 'optionGenericTitle', 'optionGenericNote', 'optionUses', 'optionMissing', 'fallbackNotice', 'genericChosenNotice']
    .forEach((key) => assert.ok(key in data.ui, key));
  assert.deepEqual(data.ui.optionUses(2, 3), ['用到你 2/3 樣主要食材', 'uses 2 of your 3 main ingredients']);
  assert.deepEqual(data.ui.optionMissing(0), ['材料齊全', 'nothing missing']);
  assert.deepEqual(data.ui.optionMissing(1), ['仲欠 1 樣', '1 item missing']);
});

test('the example in the page really is a complete match', () => {
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8');
  const ingredients = html.match(/<textarea id="ingredients"[^>]*>([^<]*)<\/textarea>/)[1];
  const seasonings = html.match(/<input id="seasonings"[^>]*value="([^"]*)"/)[1];
  assert.ok(app.includes(`elements.ingredients.value = '${ingredients}'`), 'Load example matches the page default');
  assert.ok(app.includes(`elements.seasonings.value = '${seasonings}'`), 'Load example matches the page default');
  const [best] = ranked({ ingredients, seasonings, flavor: 'soy-savory' });
  assert.deepEqual(best.missing, []);
  assert.deepEqual(best.unusedInputs, []);
});

// AI Integration (Cloud AI Chef + Claude + ChatGPT + Gemini + Grok) -----------------------------

test('RecipeAI loads with working out-of-the-box Cloud AI Chef defaults and multi-provider presets', () => {
  assert.equal(ai.DEFAULT_CONFIG.provider, 'cloudflare');
  assert.equal(ai.DEFAULT_CONFIG.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  assert.match(ai.DEFAULT_CONFIG.endpoint, /^https:\/\/tonight-recipe-ai\./);
  assert.equal(ai.isConfigured(ai.DEFAULT_CONFIG), true);
  assert.ok(ai.PRESET_MODELS.cloudflare.some((m) => m.id === '@cf/meta/llama-3.3-70b-instruct-fp8-fast'));
  assert.ok(ai.PRESET_MODELS.claude.some((m) => m.id === 'claude-sonnet-4-5'));
  assert.ok(ai.PRESET_MODELS.openai.some((m) => m.id === 'gpt-4o-mini'));
  assert.ok(ai.PRESET_MODELS.gemini.some((m) => m.id === 'gemini-2.5-flash'));
  assert.ok(ai.PRESET_MODELS.grok.some((m) => m.id === 'grok-3-mini'));
});

test('RecipeAI config persistence, legacy migration, and validation works with storage', () => {
  const mockStorage = {
    _data: {},
    getItem(k) { return this._data[k] || null; },
    setItem(k, v) { this._data[k] = String(v); }
  };
  const initial = ai.loadConfig(mockStorage);
  assert.equal(initial.provider, 'cloudflare');
  assert.equal(ai.isConfigured(initial), true);

  // Legacy unconfigured claude default automatically migrates to working cloudflare default
  ai.saveConfig({ provider: 'claude', model: 'claude-sonnet-5.5-max', apiKey: '', endpoint: 'https://api.anthropic.com', enabled: true }, mockStorage);
  assert.equal(ai.loadConfig(mockStorage).provider, 'cloudflare');

  // Configured Claude key is preserved
  ai.saveConfig({ provider: 'claude', model: 'claude-sonnet-4-5', apiKey: 'sk-ant-test123', enabled: true }, mockStorage);
  const loaded = ai.loadConfig(mockStorage);
  assert.equal(loaded.provider, 'claude');
  assert.equal(loaded.apiKey, 'sk-ant-test123');
  assert.equal(ai.isConfigured(loaded), true);
});

test('RecipeAI cleans markdown code fences from JSON output', () => {
  const fenced = '```json\n{\n  "status": "ok",\n  "count": 5\n}\n```';
  assert.deepEqual(ai.cleanJsonText(fenced), { status: 'ok', count: 5 });
  const raw = '{"status":"ok"}';
  assert.deepEqual(ai.cleanJsonText(raw), { status: 'ok' });
  const surrounding = 'Here is the JSON you requested:\n{"choice":"library"}\nHope this helps!';
  assert.deepEqual(ai.cleanJsonText(surrounding), { choice: 'library' });
});

test('RecipeAI prompt builder formats candidate recipes and user inputs', () => {
  const form = matchConfig({ ingredients: '雞腿肉', seasonings: '豉油、薑' });
  const candidates = [{ record: { id: 'RC-0139', title_zh_hant: '薑蔥蒸雞', title_en: 'Steamed chicken' } }];
  const saved = [];
  const { systemPrompt, userPrompt } = ai.buildPrompts(form, candidates, saved);
  assert.match(systemPrompt, /今晚食乜？/);
  assert.match(systemPrompt, /allOptions/);
  assert.match(userPrompt, /雞腿肉/);
  assert.match(userPrompt, /RC-0139/);
});

test('RecipeAI callClaude sends Anthropic browser headers and handles responses', async () => {
  let capturedHeaders = null;
  let capturedBody = null;
  const mockFetch = async (url, opts) => {
    capturedHeaders = opts.headers;
    capturedBody = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ choice: 'library', recipeId: 'RC-0158' }) }]
      })
    };
  };

  const res = await ai.callClaude({
    apiKey: 'sk-ant-api01',
    model: 'claude-sonnet-5.5-max',
    endpoint: 'https://api.anthropic.com',
    systemPrompt: 'sys',
    userPrompt: 'usr',
    fetchFn: mockFetch
  });

  assert.equal(res.choice, 'library');
  assert.equal(capturedHeaders['x-api-key'], 'sk-ant-api01');
  assert.equal(capturedHeaders['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(capturedHeaders['anthropic-version'], '2023-06-01');
  assert.equal(capturedBody.model, 'claude-sonnet-5.5-max');
});

test('RecipeAI callOpenAI sends Bearer headers and handles ChatGPT responses', async () => {
  let capturedHeaders = null;
  let capturedBody = null;
  const mockFetch = async (url, opts) => {
    capturedHeaders = opts.headers;
    capturedBody = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ choice: 'library', recipeId: 'RC-0158' }) } }]
      })
    };
  };

  const res = await ai.callOpenAI({
    apiKey: 'sk-open-test',
    model: 'gpt-4o-mini',
    endpoint: 'https://api.openai.com',
    systemPrompt: 'sys',
    userPrompt: 'usr',
    fetchFn: mockFetch
  });

  assert.equal(res.choice, 'library');
  assert.equal(capturedHeaders['authorization'], 'Bearer sk-open-test');
  assert.equal(capturedBody.model, 'gpt-4o-mini');
});

test('RecipeAI analyzeAndRank presents all possible recipes and AI rationale', async () => {
  const form = matchConfig({ ingredients: '牛肉、菜心', seasonings: '蒜蓉、生抽' });
  const candidates = library.rankRecipes(libraryData.recipes, form);

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      content: [{
        type: 'text',
        text: JSON.stringify({
          understood: { ingredients: ['牛肉', '菜心'], cuisine: 'cantonese' },
          analysisZh: '牛肉鮮嫩，配合菜心爽脆，鑊氣快炒最能鎖住肉汁同蔬菜甜味。',
          analysisEn: 'Tender beef paired with crisp choy sum, best quick stir-fried to preserve juices and sweetness.',
          choice: 'library',
          recipeId: 'RC-0158',
          reasonZh: '經典廣東家常配搭，材料全部齊全。',
          reasonEn: 'Classic Cantonese pairing, all ingredients match.',
          allOptions: [
            {
              id: 'RC-0158',
              kind: 'library',
              titleZh: '菜心炒牛肉',
              titleEn: 'Stir-fried beef with choy sum',
              badgeZh: 'AI 推薦首選',
              badgeEn: 'AI Top Pick',
              reasonZh: '用晒你嘅牛肉同菜心，15 分鐘快炒上碟。',
              reasonEn: 'Uses all your beef and choy sum, quick 15 min stir-fry.'
            },
            {
              id: 'generic',
              kind: 'generic',
              titleZh: '通用家常小菜',
              titleEn: 'Custom Home Stir-fry',
              badgeZh: 'AI 定制',
              badgeEn: 'AI Custom',
              reasonZh: '按你現有食材自由組合。',
              reasonEn: 'Freely combined from your kitchen ingredients.'
            }
          ]
        })
      }]
    })
  });

  const aiResult = await ai.analyzeAndRank({
    aiConfig: { provider: 'claude', model: 'claude-sonnet-5.5-max', apiKey: 'test', enabled: true },
    formConfig: form,
    rankedCandidates: candidates,
    savedRecipes: [],
    libraryData,
    fetchFn: mockFetch
  });

  assert.equal(aiResult.success, true);
  assert.match(aiResult.analysis.analysisZh, /牛肉/);
  assert.match(aiResult.analysis.analysisEn, /beef/i);
  assert.ok(aiResult.items.length >= 2, 'presents all possible recipes');
  assert.equal(aiResult.items[0].kind, 'library');
  assert.equal(aiResult.items[0].candidate.record.id, 'RC-0158');
  assert.equal(aiResult.items[0].aiMeta.badgeZh, 'AI 推薦首選');
  assert.ok(aiResult.items.some((item) => item.kind === 'generic'), 'includes generic option');
});

test('all 1,000 library recipes have dish families, flavor, method and protein tags', () => {
  assert.equal(libraryData.recipes.length, 1000);
  assert.ok(libraryData.recipes.every((r) => Array.isArray(r.tags) && r.tags.length > 0), 'Every recipe has tags');

  const basilRecipes = libraryData.recipes.filter((r) => r.tags.includes('basil'));
  assert.ok(basilRecipes.length >= 50, 'Has recipes tagged with basil family');
  assert.ok(basilRecipes.some((r) => r.id === 'RC-0301'));

  const cantoneseRecipes = libraryData.recipes.filter((r) => r.tags.includes('cantonese'));
  assert.equal(cantoneseRecipes.length, 100, 'All 100 editorial recipes tagged as cantonese');

  const hakkaRecipes = libraryData.recipes.filter((r) => r.tags.includes('hakka'));
  assert.ok(hakkaRecipes.length >= 4, 'Has recipes tagged as hakka');

  const chaChaanTengRecipes = libraryData.recipes.filter((r) => r.tags.includes('cha_chaan_teng'));
  assert.ok(chaChaanTengRecipes.length >= 8, 'Has recipes tagged as cha_chaan_teng');

  // Verify dimension tags presence
  assert.ok(libraryData.recipes.some((r) => r.tags.some((t) => t.startsWith('flavor:'))), 'Has flavor tags');
  assert.ok(libraryData.recipes.some((r) => r.tags.some((t) => t.startsWith('method:'))), 'Has method tags');
  assert.ok(libraryData.recipes.some((r) => r.tags.some((t) => t.startsWith('protein:'))), 'Has protein tags');
});

test('RecipeLibrary maps dish families and basil concept accurately', () => {
  const rc301 = libraryData.recipes.find((r) => r.id === 'RC-0301');
  const families301 = library.getDishFamilies(rc301);
  assert.ok(families301.some((f) => f.id === 'basil'), 'RC-0301 has basil family');

  const rc103 = libraryData.recipes.find((r) => r.id === 'RC-0103');
  const families103 = library.getDishFamilies(rc103);
  assert.ok(families103.some((f) => f.id === 'cantonese'), 'RC-0103 has cantonese family');

  // Verify foodConcepts basil mapping
  const conceptsZh = library.conceptsOf('九層塔');
  const conceptsEn = library.conceptsOf('basil');
  assert.ok(conceptsZh.has('basil'), '九層塔 maps to basil concept');
  assert.ok(conceptsEn.has('basil'), 'basil maps to basil concept');
});

test('RecipeAI prompt builder incorporates dish families, tags, and flavor dimensions', () => {
  const form = matchConfig({ ingredients: '九層塔、雞肉', seasonings: '生抽、米酒' });
  const candidates = library.rankRecipes(libraryData.recipes, form);
  const { systemPrompt, userPrompt } = ai.buildPrompts(form, candidates, []);

  assert.match(systemPrompt, /Dish Families/i);
  assert.match(systemPrompt, /Flavor Dimensions/i);
  assert.match(systemPrompt, /Basil/i);
  assert.match(userPrompt, /tags/);
});

test('dish picker interface elements exist and support selecting before showing', () => {
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8');

  ['dish-picker', 'dish-picker-title', 'dish-picker-grid', 'recipe-detail-wrap', 'dish-picker-bar', 'reopen-dish-picker'].forEach((id) => {
    assert.match(html, new RegExp(`id="${id}"`), `HTML contains #${id}`);
    assert.match(app, new RegExp(`'#${id}'`), `app.js contains selector #${id}`);
  });

  assert.ok(app.includes('renderDishPicker'), 'app.js defines renderDishPicker');
  assert.ok(app.includes('selectDishAndShowRecipe'), 'app.js defines selectDishAndShowRecipe');
  assert.ok(data.ui.dishPickerTitle, 'dishPickerTitle exists in ui');
  assert.ok(data.ui.dishPickerSelectBtn, 'dishPickerSelectBtn exists in ui');
  assert.ok(data.ui.dishPickerReopen, 'dishPickerReopen exists in ui');
});

test('shows proper recipes even when there is no user input or choices', () => {
  // 1. Completely empty config (no ingredients, seasonings, choices)
  const emptyResults = library.rankRecipes(libraryData.recipes, {});
  assert.ok(Array.isArray(emptyResults) && emptyResults.length >= 5, 'Returns 5+ proper recipes on empty config');
  emptyResults.forEach((candidate) => {
    assert.ok(candidate.record, 'Candidate contains a recipe record');
    assert.ok(candidate.record.title_zh_hant, 'Recipe has Chinese title');
    assert.ok(candidate.record.title_en, 'Recipe has English title');
    assert.ok(Array.isArray(candidate.record.ingredients) && candidate.record.ingredients.length > 0, 'Recipe has ingredients');
    assert.ok(Array.isArray(candidate.record.steps_zh_hant) && candidate.record.steps_zh_hant.length > 0, 'Recipe has Chinese steps');
    assert.ok(Array.isArray(candidate.record.steps_en) && candidate.record.steps_en.length > 0, 'Recipe has English steps');
    assert.equal(candidate.isRecommendation, true, 'Marked as recommendation');
  });

  // 2. Converted to app recipe produces full recipe view with recommendation notice
  const topPick = emptyResults[0];
  const appRecipe = library.toAppRecipe(topPick.record, 2, { match: topPick });
  assert.ok(appRecipe.title, 'App recipe has title');
  assert.ok(appRecipe.ingredients.length > 0, 'App recipe has ingredients');
  assert.ok(appRecipe.steps.length > 0, 'App recipe has steps');
  assert.ok(appRecipe.importedMeta.matchNotice, 'Has matchNotice');
  assert.match(appRecipe.importedMeta.matchNotice[0], /精選食譜推薦/);
  assert.match(appRecipe.importedMeta.matchNotice[1], /Curated recommendation/i);
  assert.doesNotMatch(appRecipe.importedMeta.matchNotice[1], CJK, 'No CJK in English matchNotice');

  // 3. User choice filtering without ingredients still works
  const gingerScallion = library.rankRecipes(libraryData.recipes, { flavor: 'ginger-scallion' });
  assert.ok(gingerScallion.length > 0);
  assert.ok(/薑|蔥|ginger|scallion/i.test(`${gingerScallion[0].record.title_zh_hant} ${gingerScallion[0].record.title_en}`));

  // 4. Form in HTML allows empty submission (no required attribute on ingredients textarea)
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<textarea id="ingredients"[^>]*required/i, 'ingredients textarea has no required attribute');

  // 5. app.js handles empty ingredients without throwing error
  const app = fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8');
  assert.ok(app.includes('library.recommendRecipes'), 'app.js references recommendRecipes fallback');
});

test('hero-protein guardrails block false meat/seafood matches on everyday pantries', () => {
  // Tomato + Egg must never suggest Scrambled Eggs with Shrimp or Beef
  const tomatoEgg = ranked({ ingredients: '番茄、雞蛋', seasonings: '鹽、糖、油' });
  assert.equal(tomatoEgg.length, 0, 'Tomato + Egg does not match missing-shrimp or missing-beef dishes');

  // Salmon + Broccoli + Rice must not ignore salmon to suggest Braised Broccoli with Dried Scallops
  const salmonPantry = ranked({ ingredients: 'salmon, broccoli, rice', seasonings: 'salt, olive oil', cuisine: 'world-fusion' });
  assert.equal(salmonPantry.length, 0, 'Salmon pantry does not drop primary protein salmon');
});

test('natural-language pantry phrases parse cleanly and produce staged cooking steps and smart advice', () => {
  assert.deepEqual(library.splitInput('我有兩隻雞蛋同埋鮮蝦配少少蔥，唔要辣'), ['雞蛋', '鮮蝦', '蔥']);
  const naturalMatch = ranked({ ingredients: '我有兩隻雞蛋同埋鮮蝦配少少蔥，唔要辣', seasonings: '鹽、油' });
  assert.equal(naturalMatch[0].record.id, 'RC-0114');

  // Matched library recipe includes structured chef advice with substitutions & extra-ingredient tips
  const partialCfg = pantryConfig({ ingredients: 'chicken thigh, rice, choy sum', seasonings: 'soy sauce, ginger, scallion' });
  const [partialBest] = library.rankRecipes(libraryData.recipes, partialCfg);
  const libRecipe = library.toAppRecipe(partialBest.record, 2, { config: partialCfg, match: partialBest });
  assert.ok(libRecipe.chefAdvice && libRecipe.chefAdvice.tips.length >= 2, 'Library recipe includes chefAdvice tips');
  assert.ok(libRecipe.chefAdvice.tips.some((t) => /Substitutions|替代/.test(`${t.categoryEn} ${t.categoryZh}`)));
  assert.ok(libRecipe.chefAdvice.tips.some((t) => /Extra Ingredients|餘下食材/.test(`${t.categoryEn} ${t.categoryZh}`)));

  // Offline engine stages Tomato + Egg and Wings + Potato appropriately with tailored chefAdvice
  const tomEggRec = recipe({ ingredients: '番茄、雞蛋', seasonings: '鹽、糖、油' });
  assert.match(tomEggRec.steps[1].textEn, /70% softly set/);
  assert.match(tomEggRec.steps[2].textEn, /stir-fry/i);
  assert.ok(tomEggRec.chefAdvice.tips.some((t) => /Egg & Tomato/i.test(t.categoryEn)));

  const wingsPotatoRec = recipe({ ingredients: 'chicken wings, potato', seasonings: 'soy sauce, garlic' });
  assert.match(wingsPotatoRec.steps[2].textEn, /fork-tender/i);
  assert.ok(wingsPotatoRec.chefAdvice.tips.some((t) => /Root Vegetables/i.test(t.categoryEn)));
});

test('RecipeAI synthesizes complete ai_custom chef recipes and advice tips for everyday pantries', async () => {
  const form = matchConfig({ ingredients: '番茄、雞蛋、蔥', seasonings: '鹽、糖、油' });
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      provider: 'cloudflare',
      model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      text: JSON.stringify({
        understood: { ingredients: ['番茄', '雞蛋', '蔥'], seasonings: ['鹽', '糖', '油'], cuisine: 'cantonese' },
        analysisZh: '番茄同雞蛋係經典家常拍檔，先滑炒雞蛋再煮出茄汁回鑊合炒最嫩滑。',
        analysisEn: 'Tomatoes and eggs are a classic home pairing; soft-scramble the eggs first before simmering a glossy tomato jus.',
        adviceTips: [
          {
            categoryZh: '火候與煮食次序',
            categoryEn: 'Heat & Cooking Order',
            textZh: '蛋液炒至七成熟先盛起，最後回鑊吸汁唔會過老。',
            textEn: 'Scramble eggs to 70% doneness and remove first so they stay silky when folded back in.'
          },
          {
            categoryZh: '調味平衡',
            categoryEn: 'Seasoning Balance',
            textZh: '半茶匙白糖可以中和番茄酸味並吊出鮮甜。',
            textEn: 'Half a teaspoon of sugar balances tomato acidity and rounds out the savoriness.'
          }
        ],
        choice: 'ai_custom',
        allOptions: [
          {
            id: 'ai-custom-1',
            kind: 'ai_custom',
            titleZh: '家常蔥花番茄炒滑蛋',
            titleEn: 'Cantonese Tomato and Silky Scrambled Eggs',
            dishFamilyZh: '家常小炒',
            dishFamilyEn: 'Home-style',
            badgeZh: '✦ AI 大廚度身食譜',
            badgeEn: 'AI Chef Custom Recipe',
            reasonZh: '完全用晒手頭嘅番茄、雞蛋同蔥，15 分鐘開飯。',
            reasonEn: 'Uses your tomatoes, eggs, and scallions completely in 15 minutes.',
            tool: 'wok',
            estimatedMinutes: 15,
            ingredients: [
              { nameZh: '番茄', nameEn: 'Tomatoes', grams: 300, unit: 'g', noteZh: '切滾刀塊', noteEn: 'cut into wedges' },
              { nameZh: '雞蛋', nameEn: 'Eggs', grams: 150, unit: 'g', noteZh: '打勻', noteEn: 'beaten' },
              { nameZh: '蔥', nameEn: 'Scallions', grams: 15, unit: 'g', noteZh: '切蔥花', noteEn: 'chopped' }
            ],
            seasonings: [
              { nameZh: '鹽', nameEn: 'Salt', grams: 3, unit: 'g' },
              { nameZh: '白糖', nameEn: 'Sugar', grams: 5, unit: 'g' },
              { nameZh: '食用油', nameEn: 'Cooking oil', grams: 15, unit: 'ml' }
            ],
            steps: [
              { titleZh: '備料打蛋', titleEn: 'Prep and beat eggs', textZh: '番茄切塊，雞蛋加少許鹽打勻。', textEn: 'Cut tomatoes into wedges and beat eggs with a pinch of salt.', minutes: 4 },
              { titleZh: '滑炒嫩蛋', titleEn: 'Soft-scramble eggs', textZh: '熱鑊落油炒蛋至七成熟盛起。', textEn: 'Heat oil in the wok and scramble eggs until 70% set; transfer to a plate.', minutes: 3 },
              { titleZh: '煮出茄汁回鑊', titleEn: 'Simmer tomato jus and combine', textZh: '炒軟番茄加糖調味，倒回滑蛋同蔥花兜勻即成。', textEn: 'Simmer tomatoes with sugar until saucy, fold eggs and scallions back in, and serve.', minutes: 8 }
            ]
          }
        ]
      })
    })
  });

  const aiResult = await ai.analyzeAndRank({
    aiConfig: ai.DEFAULT_CONFIG,
    formConfig: form,
    rankedCandidates: [],
    savedRecipes: [],
    libraryData,
    fetchFn: mockFetch
  });

  assert.equal(aiResult.success, true);
  assert.equal(aiResult.chefAdvice.tips.length, 2);
  assert.equal(aiResult.items[0].kind, 'ai_custom');

  const appRec = ai.toCustomAppRecipe(aiResult.items[0].customRecipeData, form, aiResult.chefAdvice, data, engine);
  assert.equal(appRec.title, '家常蔥花番茄炒滑蛋');
  assert.equal(appRec.titleEn, 'Cantonese Tomato and Silky Scrambled Eggs');
  assert.equal(appRec.ingredients.length, 3);
  assert.equal(appRec.steps.length, 3);
  assert.ok(appRec.safety.temperatures.some((t) => /74°C/.test(t)), 'Attaches Health Canada egg safety check');
  assert.ok(appRec.chefAdvice && appRec.chefAdvice.tips.length === 2);
});

(async () => {
  for (const item of testQueue) {
    try {
      await item.run();
      passed += 1;
      process.stdout.write(`PASS  ${item.name}\n`);
    } catch (error) {
      failed += 1;
      process.stderr.write(`FAIL  ${item.name}\n${error.stack || error}\n`);
    }
  }
  process.stdout.write(`\nRESULT: ${passed} passed, ${failed} failed\n`);
  if (failed) process.exitCode = 1;
})();

