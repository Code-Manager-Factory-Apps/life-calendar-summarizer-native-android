import {
  applyOccurrenceCorrection,
  CategoryRuleBook,
  classify,
  classifyOccurrences,
  correctOccurrence,
  EMPTY_PREFERENCES,
  normalizeTitle,
  renameCategory,
  ruleIdForTitle,
  type CategoryPreferences,
  type PreferencesStorage,
} from '../../src/categories/index.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
}
function truthy(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const cases = [
  ['work', 'Client meeting', ''], ['family', 'School pickup', ''], ['travel', 'Flight to Oslo', ''],
  ['health', 'Morning yoga', ''], ['social', 'Dinner with friends', ''], ['volunteering', 'Food bank volunteer shift', ''],
  ['learning', 'Language class', ''], ['errands', 'Grocery shopping', ''], ['rest', 'Quiet time', ''],
] as const;
for (const [expected, title, description] of cases) {
  const result = classify({ id: title, title, description });
  equal(result.categoryId, expected, `category for ${title}`);
  truthy(result.reason.length > 0, `match reason for ${title}`);
}

const conflict = classify({ id: 'conflict-1', title: 'Work meeting before gym', description: 'Family dinner afterward' });
equal(conflict.categoryId, 'work', 'fixed keyword order resolves title conflict');
equal(conflict.source, 'title-keyword', 'title beats description conflict');
equal(classify({ id: 'conflict-2', title: 'Gym', description: 'Urgent work meeting' }).categoryId, 'health', 'title match beats description match');
const unmatched = classify({ id: 'unknown', title: 'Blue sky catching up', description: 'Nothing specific' });
equal(unmatched.categoryId, 'uncategorized', 'unknown event uses explicit fallback');
equal(unmatched.source, 'fallback', 'fallback reason source');

const events = [
  { id: 'a', title: 'Team meeting', categoryId: 'work', minutes: 60 },
  { id: 'b', title: 'Team meeting', categoryId: 'work', minutes: 45 },
  { id: 'c', title: 'Yoga', categoryId: 'health', minutes: 30 },
] as const;
const corrected = applyOccurrenceCorrection(events, 'a', 'family');
equal(corrected[0]?.categoryId, 'family', 'selected occurrence changes category');
equal(corrected[1]?.categoryId, 'work', 'other repeated title is unchanged');
equal(corrected[2]?.categoryId, 'health', 'unrelated occurrence is unchanged');
const totals = corrected.reduce<Record<string, number>>((sum, event) => {
  sum[event.categoryId] = (sum[event.categoryId] ?? 0) + event.minutes;
  return sum;
}, {});
equal(totals.family, 60, 'only corrected event minutes move');
equal(totals.work, 45, 'remaining work minutes are preserved');
equal(totals.health, 30, 'unrelated minutes are preserved');

class MemoryStorage implements PreferencesStorage {
  value: CategoryPreferences = EMPTY_PREFERENCES;
  load(): CategoryPreferences { return this.value; }
  save(preferences: CategoryPreferences): void { this.value = preferences; }
}
const storage = new MemoryStorage();
const firstRun = new CategoryRuleBook(storage);
firstRun.correct('event-1', 'learning', true, 'Weekly planning');
equal(firstRun.classify({ id: 'event-1', title: 'Weekly planning' }).categoryId, 'learning', 'individual correction wins');
const restarted = new CategoryRuleBook(storage);
const reimported = classifyOccurrences([{ id: 'new-import-99', title: 'Weekly planning' }], restarted.snapshot())[0]!;
equal(reimported.categoryId, 'learning', 'remembered title rule survives reimport and reconstructed rule book');
truthy(reimported.categoryReason.includes('Remembered title rule'), 'remembered rule explains match');
equal(normalizeTitle('  WEEKLY---Planning  '), normalizeTitle('Weekly Planning'), 'title rules normalize case and punctuation');
equal(ruleIdForTitle('Weekly planning'), ruleIdForTitle(' WEEKLY PLANNING '), 'rule ID is stable');

const beforeRename = correctOccurrence(EMPTY_PREFERENCES, 'event-2', 'health');
const afterRename = renameCategory(beforeRename, 'health', 'Movement');
const renamedMatch = classify({ id: 'event-2', title: 'Anything' }, afterRename);
equal(renamedMatch.categoryId, 'health', 'renaming preserves stable category ID and correction');
truthy(renamedMatch.reason.includes('Movement'), 'renamed label appears in explanation');
equal(afterRename.corrections['event-2'], beforeRename.corrections['event-2'], 'rename does not alter category identity');

console.log('category rules: all assertions passed');
