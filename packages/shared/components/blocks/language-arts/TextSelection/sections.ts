// packages/shared/components/blocks/language-arts/TextSelection/sections.ts
//
// The four `---` sections, and the line formats of the last two.

import { linesOf } from './passage';
import type { Condition, Report, ScoringRule, Span, TargetedFeedback } from './types';

const SECTIONS = ['prompt', 'passage', 'scoring', 'feedback'] as const;

export type Sections = Record<typeof SECTIONS[number], Span | null>;

export function splitSections(source: string, report: Report): Sections {
  const spans: Span[] = [{ start: 0, end: source.length }];
  for (const line of linesOf(source, { ...spans[0] })) {
    if (source.slice(line.start, line.end) !== '---') continue;
    spans[spans.length - 1].end = line.start;
    spans.push({ start: line.end, end: source.length });
  }
  if (spans.length < 2) {
    report('error', 'no-passage', 'Expected a prompt, a line containing only "---", then the passage.', spans[0]);
  }
  if (spans.length > SECTIONS.length) {
    report('error', 'extra-section', 'At most four sections: prompt, passage, scoring rules, targeted feedback.', spans[SECTIONS.length]);
  }
  return Object.fromEntries(SECTIONS.map((name, i) => [name, spans[i] ?? null])) as Sections;
}

/** `head: feedback` lines. Feedback may itself contain colons. */
function* entries(source: string, section: Span | null, report: Report) {
  if (!section) return;
  for (const { start, end } of linesOf(source, section)) {
    const line = source.slice(start, end);
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) {
      report('error', 'bad-rule', 'Expected "condition: feedback" or "label: feedback" on one line.', { start, end });
      continue;
    }
    yield { head: line.slice(0, colon).trim(), feedback: line.slice(colon + 1).trim(), source: { start, end } };
  }
}

function parseCondition(term: string): Condition | null {
  if (term === 'all') return { type: 'all' };
  const match = term.match(/^(found|errors|incorrect)?\s*(>=|<=|>|<|=)\s*(\d+)$/);
  if (!match) return null;
  const [, variable = 'found', operator, value] = match;
  return { type: 'compare', variable, operator, value: Number(value) } as Condition;
}

export function parseScoring(source: string, section: Span | null, report: Report): ScoringRule[] {
  const rules: ScoringRule[] = [];
  for (const { head, ...rest } of entries(source, section, report)) {
    const conditions = head ? head.split(',').map(term => parseCondition(term.trim())) : [];
    if (conditions.includes(null)) {
      report('error', 'bad-condition', `Cannot read the condition "${head}". Use "all", or comparisons such as "found>=2, errors=0".`, rest.source);
      continue;
    }
    if (rules.some(rule => !rule.conditions.length)) {
      report('warning', 'unreachable-rule', 'This rule is never used: an earlier rule has no condition, so it always matches.', rest.source);
    }
    rules.push({ conditions: conditions as Condition[], ...rest });
  }
  return rules;
}

export function parseTargetedFeedback(
  source: string, section: Span | null, labels: Set<string | undefined>, report: Report,
): TargetedFeedback[] {
  const result: TargetedFeedback[] = [];
  for (const { head, ...rest } of entries(source, section, report)) {
    const names = head.split('&').map(name => name.trim());
    for (const name of names.filter(name => !labels.has(name))) {
      report('error', 'unknown-label', `No segment in the passage is labelled "${name}", so this feedback would never appear.`, rest.source);
    }
    result.push({ labels: names, ...rest });
  }
  return result;
}
