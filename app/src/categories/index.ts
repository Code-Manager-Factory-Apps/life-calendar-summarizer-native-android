export type CategoryId =
  | 'work'
  | 'family'
  | 'travel'
  | 'health'
  | 'social'
  | 'volunteering'
  | 'learning'
  | 'errands'
  | 'rest'
  | 'uncategorized';

export interface CategoryDefinition {
  readonly id: CategoryId;
  readonly label: string;
  readonly color: string;
}

export interface CategoryInput {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly categoryId?: string;
}

export interface CategoryRule {
  /** Stable across app restarts and imports of the same normalized title. */
  readonly id: string;
  readonly normalizedTitle: string;
  readonly categoryId: CategoryId;
}

export interface CategoryMatch {
  readonly categoryId: CategoryId;
  readonly reason: string;
  readonly source: 'correction' | 'title-rule' | 'title-keyword' | 'description-keyword' | 'fallback';
}

export interface CategoryPreferences {
  readonly rules: readonly CategoryRule[];
  readonly corrections: Readonly<Record<string, CategoryId>>;
  readonly labels: Readonly<Partial<Record<CategoryId, string>>>;
}

export interface PreferencesStorage {
  load(): CategoryPreferences;
  save(preferences: CategoryPreferences): void;
}

export const CATEGORIES: readonly CategoryDefinition[] = [
  { id: 'work', label: 'Work', color: '#336d67' },
  { id: 'family', label: 'Family', color: '#d59b37' },
  { id: 'travel', label: 'Travel', color: '#5d72a8' },
  { id: 'health', label: 'Health & exercise', color: '#b95236' },
  { id: 'social', label: 'Social', color: '#9a5d84' },
  { id: 'volunteering', label: 'Volunteering', color: '#56844e' },
  { id: 'learning', label: 'Learning', color: '#8261a8' },
  { id: 'errands', label: 'Errands & admin', color: '#77786f' },
  { id: 'rest', label: 'Rest', color: '#5592a0' },
  { id: 'uncategorized', label: 'Uncategorized', color: '#8b8b85' },
];

const categoryIds = new Set<string>(CATEGORIES.map(({ id }) => id));

/*
 * Keyword sets are evaluated in this fixed order when a single field contains
 * conflicting terms. A title match always wins over a description match.
 */
const KEYWORDS: readonly { categoryId: CategoryId; terms: readonly string[] }[] = [
  { categoryId: 'work', terms: ['work', 'meeting', 'office', 'studio', 'client', 'project', 'deadline', 'shift'] },
  { categoryId: 'family', terms: ['family', 'parent', 'mother', 'father', 'child', 'kids', 'school pickup', 'relative'] },
  { categoryId: 'travel', terms: ['travel', 'trip', 'flight', 'airport', 'hotel', 'holiday', 'vacation', 'road trip', 'commute'] },
  { categoryId: 'health', terms: ['gym', 'run', 'running', 'walk', 'yoga', 'health', 'exercise', 'doctor', 'dentist', 'workout', 'therapy'] },
  { categoryId: 'social', terms: ['friend', 'friends', 'dinner', 'party', 'social', 'brunch', 'date night', 'gathering'] },
  { categoryId: 'volunteering', terms: ['volunteer', 'volunteering', 'community service', 'food bank', 'fundraiser', 'charity'] },
  { categoryId: 'learning', terms: ['class', 'course', 'lesson', 'study', 'learning', 'lecture', 'workshop', 'exam', 'language'] },
  { categoryId: 'errands', terms: ['errand', 'groceries', 'grocery', 'shopping', 'paperwork', 'admin', 'appointment', 'bank', 'repair'] },
  { categoryId: 'rest', terms: ['rest', ' nap', 'sleep', 'reading', 'quiet time', 'meditation', 'downtime', 'relax'] },
];

export function isCategoryId(value: string): value is CategoryId {
  return categoryIds.has(value);
}

export function categoryDefinition(id: string): CategoryDefinition | undefined {
  return CATEGORIES.find((category) => category.id === id);
}

export function categoryLabel(id: string, labels: CategoryPreferences['labels'] = {}): string {
  if (!isCategoryId(id)) return CATEGORIES[CATEGORIES.length - 1]!.label;
  return labels[id]?.trim() || categoryDefinition(id)!.label;
}

export function normalizeTitle(title: string): string {
  return title.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function findKeyword(text: string): { categoryId: CategoryId; term: string } | undefined {
  const normalized = ` ${normalizeTitle(text)} `;
  let best: { categoryId: CategoryId; term: string; length: number } | undefined;
  for (const group of KEYWORDS) {
    const term = group.terms.find((candidate) => normalized.includes(` ${normalizeTitle(candidate)} `));
    if (term && (!best || normalizeTitle(term).length > best.length)) {
      best = { categoryId: group.categoryId, term, length: normalizeTitle(term).length };
    }
  }
  if (!best) return undefined;
  return { categoryId: best.categoryId, term: best.term };
}

export function classify(input: CategoryInput, preferences: CategoryPreferences = EMPTY_PREFERENCES): CategoryMatch {
  const corrected = preferences.corrections[input.id];
  if (corrected && isCategoryId(corrected)) {
    return { categoryId: corrected, source: 'correction', reason: `Manually corrected to ${categoryLabel(corrected, preferences.labels)}.` };
  }

  const titleKey = normalizeTitle(input.title);
  const remembered = preferences.rules.find((rule) => rule.normalizedTitle === titleKey);
  if (remembered) {
    return { categoryId: remembered.categoryId, source: 'title-rule', reason: `Remembered title rule: “${input.title.trim()}” → ${categoryLabel(remembered.categoryId, preferences.labels)}.` };
  }

  const titleMatch = findKeyword(input.title);
  if (titleMatch) {
    return { categoryId: titleMatch.categoryId, source: 'title-keyword', reason: `Title matched “${titleMatch.term}” → ${categoryLabel(titleMatch.categoryId, preferences.labels)}.` };
  }

  const descriptionMatch = findKeyword(input.description ?? '');
  if (descriptionMatch) {
    return { categoryId: descriptionMatch.categoryId, source: 'description-keyword', reason: `Description matched “${descriptionMatch.term}” → ${categoryLabel(descriptionMatch.categoryId, preferences.labels)}.` };
  }

  return { categoryId: 'uncategorized', source: 'fallback', reason: 'No category keywords matched the title or description.' };
}

export function classifyOccurrences<T extends CategoryInput>(occurrences: readonly T[], preferences: CategoryPreferences = EMPTY_PREFERENCES): readonly (T & { categoryId: CategoryId; categoryReason: string })[] {
  return occurrences.map((occurrence) => {
    const match = classify(occurrence, preferences);
    return { ...occurrence, categoryId: match.categoryId, categoryReason: match.reason };
  });
}

/** Applies an individual edit immutably; every other event remains byte-for-byte unchanged. */
export function applyOccurrenceCorrection<T extends CategoryInput>(occurrences: readonly T[], occurrenceId: string, categoryId: CategoryId): readonly (T & { categoryId: CategoryId })[] {
  return occurrences.map((occurrence) => occurrence.id === occurrenceId ? { ...occurrence, categoryId } : occurrence) as readonly (T & { categoryId: CategoryId })[];
}

export function ruleIdForTitle(title: string): string {
  return `title:${encodeURIComponent(normalizeTitle(title))}`;
}

export function rememberTitleRule(preferences: CategoryPreferences, title: string, categoryId: CategoryId): CategoryPreferences {
  if (categoryId === 'uncategorized') throw new Error('Choose one of the nine named categories for a remembered title rule.');
  const normalizedTitle = normalizeTitle(title);
  if (!normalizedTitle) throw new Error('A title is required to remember a category rule.');
  const rule: CategoryRule = { id: ruleIdForTitle(title), normalizedTitle, categoryId };
  return { ...preferences, rules: [...preferences.rules.filter((item) => item.normalizedTitle !== normalizedTitle), rule] };
}

export function removeTitleRule(preferences: CategoryPreferences, ruleId: string): CategoryPreferences {
  return { ...preferences, rules: preferences.rules.filter((rule) => rule.id !== ruleId) };
}

export function correctOccurrence(preferences: CategoryPreferences, occurrenceId: string, categoryId: CategoryId): CategoryPreferences {
  return { ...preferences, corrections: { ...preferences.corrections, [occurrenceId]: categoryId } };
}

export function clearOccurrenceCorrection(preferences: CategoryPreferences, occurrenceId: string): CategoryPreferences {
  const corrections = { ...preferences.corrections };
  delete corrections[occurrenceId];
  return { ...preferences, corrections };
}

export function renameCategory(preferences: CategoryPreferences, categoryId: CategoryId, label: string): CategoryPreferences {
  const trimmed = label.trim();
  if (!trimmed) throw new Error('Category names cannot be empty.');
  if (trimmed.length > 48) throw new Error('Category names must be 48 characters or fewer.');
  const labels = { ...preferences.labels };
  if (trimmed === categoryDefinition(categoryId)!.label) delete labels[categoryId];
  else labels[categoryId] = trimmed;
  return { ...preferences, labels };
}

export const EMPTY_PREFERENCES: CategoryPreferences = { rules: [], corrections: {}, labels: {} };

/** Local browser storage is guarded so importing this module in SSR is safe. */
export class LocalCategoryPreferencesStorage implements PreferencesStorage {
  private readonly key: string;

  constructor(key = 'life-calendar:category-preferences:v1') { this.key = key; }

  load(): CategoryPreferences {
    if (typeof window === 'undefined') return EMPTY_PREFERENCES;
    const raw = window.localStorage.getItem(this.key);
    if (!raw) return EMPTY_PREFERENCES;
    try {
      const parsed: unknown = JSON.parse(raw);
      return validatePreferences(parsed);
    } catch {
      return EMPTY_PREFERENCES;
    }
  }

  save(preferences: CategoryPreferences): void {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(this.key, JSON.stringify(validatePreferences(preferences)));
  }
}

export function validatePreferences(value: unknown): CategoryPreferences {
  if (!value || typeof value !== 'object') return EMPTY_PREFERENCES;
  const candidate = value as Partial<CategoryPreferences>;
  const rules = Array.isArray(candidate.rules) ? candidate.rules.filter((item): item is CategoryRule =>
    !!item && typeof item.id === 'string' && typeof item.normalizedTitle === 'string' && isCategoryId(item.categoryId),
  ) : [];
  const corrections: Record<string, CategoryId> = {};
  if (candidate.corrections && typeof candidate.corrections === 'object') {
    for (const [id, categoryId] of Object.entries(candidate.corrections)) if (isCategoryId(categoryId)) corrections[id] = categoryId;
  }
  const labels: Partial<Record<CategoryId, string>> = {};
  if (candidate.labels && typeof candidate.labels === 'object') {
    for (const [id, label] of Object.entries(candidate.labels)) {
      if (isCategoryId(id) && typeof label === 'string' && label.trim() && label.trim().length <= 48) labels[id] = label.trim();
    }
  }
  return { rules, corrections, labels };
}

export class CategoryRuleBook {
  private preferences: CategoryPreferences;
  private readonly storage: PreferencesStorage;

  constructor(storage: PreferencesStorage = new LocalCategoryPreferencesStorage()) {
    this.storage = storage;
    this.preferences = storage.load();
  }

  snapshot(): CategoryPreferences { return this.preferences; }
  classify(input: CategoryInput): CategoryMatch { return classify(input, this.preferences); }

  correct(occurrenceId: string, categoryId: CategoryId, rememberForTitle = false, title = ''): void {
    let updated = correctOccurrence(this.preferences, occurrenceId, categoryId);
    if (rememberForTitle) updated = rememberTitleRule(updated, title, categoryId);
    this.commit(updated);
  }

  clearCorrection(occurrenceId: string): void { this.commit(clearOccurrenceCorrection(this.preferences, occurrenceId)); }
  removeRule(ruleId: string): void { this.commit(removeTitleRule(this.preferences, ruleId)); }
  rename(categoryId: CategoryId, label: string): void { this.commit(renameCategory(this.preferences, categoryId, label)); }

  private commit(preferences: CategoryPreferences): void {
    this.storage.save(preferences);
    this.preferences = preferences;
  }
}
