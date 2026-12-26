import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ImportPreview, ReportEdits } from '../../src/contracts';
import { applyStoryToReport, composeStory, loadStoryEdits, reconcileStoryEdits, saveStoryEdits, storyAsSafeHtml, toggleStoryPin } from '../../src/story';
import { samplePreview, sampleReport } from '../../src/contracts/sample';

const edits: ReportEdits = { pinnedHighlightIds: [], personalNote: '', categoryLabels: {} };

describe('evidence story', () => {
  it('uses only current event and journal evidence and limits ranked highlights to three', () => {
    const story = composeStory(samplePreview, edits);
    assert.equal(story.highlights.length, 3);
    for (const claim of [...story.highlights, ...story.patterns]) {
      assert.ok(claim.evidenceIds.length > 0);
      assert.ok(claim.evidenceIds.every((id) => samplePreview.occurrences.some((event) => event.id === id)));
    }
    assert.equal(story.wins.length, 1);
    assert.equal(story.excerpts[0]?.attribution, 'Journal note · 2025-10-18');
  });

  it('does not make up wins for sparse imports', () => {
    const sparse: ImportPreview = { ...samplePreview, datasetId: 'sparse', occurrences: [samplePreview.occurrences[0]!], notes: [] };
    const story = composeStory(sparse, edits);
    assert.equal(story.wins.length, 0);
    assert.equal(story.highlights.length, 1);
  });

  it('revalidates pins against current evidence and restores rank after unpinning', () => {
    const story = composeStory(samplePreview, edits);
    const first = story.highlights[0]!;
    const pinned = toggleStoryPin(edits, first.id, story.highlights.map((item) => item.id));
    const reordered = composeStory(samplePreview, pinned);
    assert.equal(reordered.highlights[0]?.id, first.id);
    assert.equal(reordered.highlights[0]?.pinned, true);
    const unpinned = toggleStoryPin(pinned, first.id, story.highlights.map((item) => item.id));
    assert.equal(composeStory(samplePreview, unpinned).highlights[0]?.pinned, false);

    const replacement = { ...samplePreview, occurrences: samplePreview.occurrences.filter((event) => !first.evidenceIds.includes(event.id)) };
    const cleaned = reconcileStoryEdits(replacement, pinned);
    assert.ok(!cleaned.pinnedHighlightIds.includes(first.id));
  });

  it('carries saved text into the report and escapes it for printable output', () => {
    const personalNote = '<script>alert("x")</script> & keep';
    const story = composeStory(samplePreview, { ...edits, personalNote });
    const report = applyStoryToReport(sampleReport, story);
    assert.equal(report.personalNote, personalNote);
    const html = storyAsSafeHtml(story);
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&amp; keep'));
  });

  it('round trips pins and notes in versioned per dataset storage', () => {
    const data = new Map<string, string>();
    const storage = { setItem: (key: string, value: string) => data.set(key, value), getItem: (key: string) => data.get(key) ?? null };
    const saved: ReportEdits = { pinnedHighlightIds: ['repeat:one'], personalNote: 'Remember this', categoryLabels: { travel: 'Outside' } };
    assert.equal(saveStoryEdits(storage, 'dataset-a', saved), true);
    assert.deepEqual(loadStoryEdits(storage, 'dataset-a'), saved);
    assert.equal(loadStoryEdits(storage, 'dataset-b'), undefined);
  });
});
