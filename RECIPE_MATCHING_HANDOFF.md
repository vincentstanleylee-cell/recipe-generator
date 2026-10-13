# Recipe Matching Update — Handoff Status

Last updated: 2026-10-08 (America/Vancouver). Matching work started by Codex, continued and finished by Claude.

This file is kept local on purpose (it is allowed by `.gitignore` but not committed) because it mentions the owner-only Sites project.

## Current status

**Finished, browser-tested, committed (`681fd10`), pushed to GitHub and auto-deployed to Render:** https://tonight-recipe-generator.onrender.com (a free Render Static Site that redeploys on every push to `main`).

- Working directory: `D:\Tech\Recipe Generator`, branch `main`, in sync with `origin/main`.
- `npm test`: **59 passed, 0 failed**.
- **Not redeployed:** the owner-only ChatGPT Sites copy (`https://cantonese-recipe-kitchen-2026.aware-coati-5038.chatgpt.site/`, project `appgprj_6ac70c8faf308191ae7a51e628bcce3d`) still runs the earlier version. Claude has no Sites credentials. To update it, use the Sites workflow from commit `681fd10` and keep the current owner-only audience unless the user asks otherwise. Any short-lived Sites write credential must never be copied or saved.

## Requested outcome (unchanged)

Use the user's ingredients, seasonings, cuisine, flavor, kitchen tools, time, servings and dietary needs to find an appropriate imported recipe, show that recipe's supplied instructions instead of generic ones, and keep the rules-based generator as the fallback.

## What the matcher does now

1. **Understands typed foods as food families** (`foodConcepts` in `dist/recipe-library.js`, 194 concepts with English and Cantonese names and parent links). `雞腿肉`/`chicken thigh` satisfies `嫩雞肉`; `豉油` covers `生抽`; `米酒` covers `紹興酒`; `oil` covers peanut/canola oil but never oyster sauce; a different cut (`雞胸肉` for `雞腿肉`) or a look-alike (`雞蛋`, `牛油果`, `蝦醬`, `魚露`) never matches. Longest name wins, so `蠔油` is never read as `蠔` or `油`. Recipe items written as a choice (`大蔥/紅蔥頭`, `lard or butter`) accept either. Amounts, leading counts (`2 eggs`) and bracketed notes are stripped from typed items. Foods the table does not know fall back to the original wording comparison.
2. **Filters** (unchanged from the Codex design): only `production_visible` records, cuisine, kitchen tool vs recipe method, obvious dietary/allergen conflicts.
3. **Ranks** compatible recipes that cover at least half of their main ingredients: main coverage, then **how many of the typed main ingredients the recipe uses** (new), seasoning coverage, flavor, cooking time. Fixed: the form's flavor ids `soy-savory` and `curry-spiced` never scored before.
4. **Shows** the best match with its supplied steps unchanged (only g/ml scaling). The notice names what the user did not list and what the recipe does not use. Only the source's own food-safety step gets a heading ("安全檢查 / Safety check").
5. **Other options** panel (`#match-options`): up to three more close library recipes plus the generic rules-based recipe, one tap to switch.
6. **Fallback explanation**: when nothing matches, the generic recipe's notice says why and what would help (`explainNoMatch`: add the steamer/oven/wok, choose Cantonese or World Fusion, relax dietary choice, or strict mode too tight).
7. **"Everything listed" switch** (`#strict-pantry`, default off), as required by `Recipe_Creator_Import_Guide.txt` strict-pantry mode: only recipes where every item, even water/oil/salt, was entered.
8. The default and "Load example" are now a complete match: `牛肉、菜心` with `蒜蓉、生抽、蠔油、紹興酒、生粉、花生油` → RC-0158.
9. README "Live site" points to the public Render site again (it had been changed to the owner-only Sites URL).

## Modified files (all committed)

`dist/recipe-library.js` (food-family matching, ranking, explanations, notices), `dist/app.js` (options list, fallback notice, strict switch, example), `dist/index.html`, `dist/recipe-data.js` (messages, 13 more glossary foods), `dist/styles.css`, `tests/run-tests.js`, `README.md`, `.gitignore`.

## Verification completed

- Automated: 59 tests, including every ingredient name in the 100 visible recipes resolving to a food family, every table name resolving to itself, realistic pantries (`蝦、雞蛋、蔥` → RC-0114, `豆腐、豬肉碎、冬菇` → RC-0184, chicken input → RC-0139), look-alike rejections, strict mode, explanations and the example.
- Browser (desktop and 375 px phone, no horizontal overflow, no console errors): exact example, option switching, generic option, strict on/off, Japanese cuisine fallback, empty-input error, save/favorite/reopen, library-browse open, old saved recipes.
- Live: text files served by Render are byte-identical to the commit.

## Known limitations and decisions to review

1. Only the 100 visible Cantonese editorial records are matched. The 900 hidden demo records are never promoted. The corrected 200-record source bundle is still absent.
2. Every imported record remains "not independently cook-tested / not ready to cook". Do not remove those warnings or rewrite the supplied instructions.
3. Imported recipes have no licensed photos (placeholder shown) and no price model (budget panel hidden for them).
4. Ingredient understanding is a hand-written table, not general language understanding. A typed food it does not know is compared by wording only. Extend `foodConcepts` and let the tests guide you.
5. Dietary detection is still the original bounded heuristic (e.g. 牛油 counts as beef for "vegetarian").
6. English source methods have fewer steps than the Cantonese ones; the incomplete-English warning stays.
7. The data file `dist/recipe-library-data.js` is 3.8 MB uncompressed but only about 154 KB over the wire (gzip, measured on Render), so download size is not a problem. Only browser parse time is affected (all 1,000 records are loaded although 100 are used by default). Splitting the 900 demos into a lazily loaded file is optional.
8. Render's CDN re-compresses images (same pixels, invisible C2PA label removed from served copies).

## Safe resume

```powershell
cd "D:\Tech\Recipe Generator"
git status --short --branch
npm test
```
