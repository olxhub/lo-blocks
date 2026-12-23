// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// A passage to select from, in two views. Mark: each choice is a native
// checkbox inside ordinary headings, paragraphs and lists. Read: plain prose
// with the selections shown; also used when read-only and with the answer.
// What is drawn in the passage is in _annotations.tsx.
//
// The change event of a checkbox is the path for a click, a tap, the keyboard and
// assistive technology; useGesture.ts is the path for a drag. Both end in `edit`.
//
// TODO(later): test with screen readers. None has been tried.

'use client';

import React, {
  useCallback, useId, useLayoutEffect, useMemo, useRef, type MouseEvent,
} from 'react';
import RenderMarkdown from '@/components/common/RenderMarkdown';
import { useBlockTranslation } from '@/lib/i18n/blockI18n';
import { useInputReadOnly } from '@/lib/player/inputInteraction';
import { useGraderAnswer } from '@/lib/player/useGraderAnswer';
import { updateField, useFieldState, useValue } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { DisplayError } from '@/lib/util/debug';
import { addressOf } from './address';
import { activityOf, fingerprintOf, parsedOf } from './authoring';
import { answerRanges } from './grading';
import { countSelected, decode, encode, isSelected, setRange } from './marks';
import { contentOf, markedOf, markParts, toneOf, type Annotations } from './_annotations';
import { Radios, SelectionList } from './_Controls';
import { PassageView } from './_PassageView';
import { NO_CATEGORY, type Block, type ChoiceIndex, type Selection } from './types';
import { useGesture } from './useGesture';

const NO_SELECTIONS: Selection[] = [];

export default function TextSelectionInput(props: RuntimeProps) {
  // --- State ---
  const { fields, target, pick, categories: declared } = props;
  const parsed = parsedOf(props);
  const { value: targetText, error } = useValue(props, { target: target ?? null, fallback: '' });
  // useMemo, for a stable identity: `parts` below is built per passage, and with
  // target= every render would otherwise build a new one. Benchmark: building a
  // 2,000-word passage takes 1.7 ms. Replay: derived from content, attributes
  // and the target's value, all of which a replay has.
  const { prompt, passage } = useMemo(
    () => activityOf(parsed, targetText, pick, declared),
    [parsed, targetText, pick, declared],
  );
  const { text, categories } = passage;
  // useMemo, for a stable identity: these are the children of the memoized
  // ChoiceControls. Without it every choice renders at every pointer move (700
  // in the test of that). Replay: derived from the passage alone.
  const parts = useMemo(() => markParts(passage), [passage]);
  const { t } = useBlockTranslation(props);
  const id = useId();

  // As the block's selector gives it: what the passage supports, and with
  // target= nothing unless it was made on this text.
  const [selections, setSelections] = useFieldState(props, fields.selections, NO_SELECTIONS);
  // With target= only: the fingerprint of the text the stored answer was made on.
  const [answeredOn, setAnsweredOn] = useFieldState(props, fields.targetTextFingerprint, null);
  const [storedCategory, setActiveCategory] = useFieldState(props, fields.activeCategory, null);
  const [view, setView] = useFieldState(props, fields.view, 'mark');
  const readOnly = useInputReadOnly(props) || props.readonly;
  const { showAnswer } = useGraderAnswer(props);

  // --- Derived ---
  const marks = decode(passage, selections);
  const activeCategory = categories.includes(storedCategory)
    ? storedCategory
    : categories[0] ?? NO_CATEGORY;
  // Can the answer be changed at all, and is it being changed now?
  const canEdit = !readOnly && !showAnswer;
  const inMarkView = canEdit && view !== 'read';

  // --- Handlers ---
  // The one way to change the answer, with the arguments of marks.setRange. It
  // starts from the marks as rendered: the store and React handle a write in
  // microtasks, so before the browser's next event.
  const edit = (from: ChoiceIndex, to: ChoiceIndex, category: string | null) => {
    const next = encode(passage, setRange(passage, marks, from, to, category));
    // The platform logs every write, changed or not. encode() is canonical, so
    // equal answers are equal as JSON.
    if (JSON.stringify(next) === JSON.stringify(selections)) return;
    setSelections(next);
    // Then which text the answer is on, if the stored answer was on another
    // (TextSelectionInput.ts, invariant 6). In this order the state between
    // the two writes reads as no selections.
    const answeringOn = fingerprintOf(targetText);
    if (target && answeredOn !== answeringOn) setAnsweredOn(answeringOn);
  };

  // A press toggles: it clears a choice that is selected in any category, and
  // otherwise selects it in the active one.
  const categoryOnPress = (choiceIndex: ChoiceIndex) =>
    (isSelected(marks, choiceIndex) ? null : activeCategory);
  const { gesture, containerProps } = useGesture({
    passage,
    enabled: inMarkView,
    categoryOnPress,
    setAnchor: choiceIndex => {
      const address = choiceIndex === null ? null : addressOf(passage, passage.choices[choiceIndex]);
      updateField(props, fields.gestureAnchor, address);
    },
    commit: edit,
  });

  // useRef and useCallback, for a stable identity: onToggle is a prop of every
  // memoized ChoiceControl, and what it does depends on this render's answer.
  // The ref holds the handler of the latest render and nothing else. Replay: it
  // is derived from props and fields at each render, so it carries no state.
  const toggle = useRef<(choiceIndex: ChoiceIndex) => void>(null!);
  // Not during render, which React may abandon.
  useLayoutEffect(() => {
    toggle.current = choiceIndex => edit(choiceIndex, choiceIndex, categoryOnPress(choiceIndex));
  });
  const onToggle = useCallback((choiceIndex: ChoiceIndex) => toggle.current(choiceIndex), []);

  // Not left to the link: the URL's fragment belongs to the application.
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    document.getElementById(`${id}-end`)!.focus();
  };

  if (error) return <DisplayError props={props} title="TextSelectionInput" message={error} />;

  // --- What is drawn ---
  const now = markedOf(passage, marks);
  const afterGesture = gesture
    ? markedOf(passage, setRange(passage, marks, gesture.from, gesture.to, gesture.category))
    : now;
  const answer = showAnswer ? answerRanges(passage) : [];
  const correct = answer.filter(({ role }) => role === 'required');
  const annotations: Annotations = {
    passage, parts, now, next: afterGesture, answer, inMarkView, id, t, onToggle,
  };
  const renderBlock = (block: Block) => contentOf(annotations, block);

  const markViewClass = inMarkView ? ' lo-text-selection__passage--mark-view' : '';
  return (
    <div className="lo-text-selection">
      {prompt && (
        <div id={`${id}-prompt`} dir="auto">
          <RenderMarkdown ns={props.runtime.ns}>{prompt}</RenderMarkdown>
        </div>
      )}
      {canEdit && (
        <div className="lo-text-selection__controls">
          <Radios
            legend={t('view')}
            options={[{ value: 'read', label: t('read') }, { value: 'mark', label: t('mark') }]}
            value={inMarkView ? 'mark' : 'read'}
            onChange={setView}
          />
          {inMarkView && categories.length > 0 && (
            <Radios
              legend={t('markAs')}
              options={categories.map((name, tone) => ({ value: name, label: name, tone }))}
              value={activeCategory}
              onChange={setActiveCategory}
            />
          )}
        </div>
      )}
      {inMarkView && (
        <a href={`#${id}-end`} onClick={skip} className="lo-text-selection__skip">
          {t('skipPassage')}
        </a>
      )}
      <div
        {...containerProps}
        role="group"
        aria-labelledby={prompt ? `${id}-prompt` : undefined}
        aria-label={prompt ? undefined : t('passage')}
        className={`lo-text-selection__passage rendered-markdown${markViewClass}`}
      >
        {/* By text: a word that is replaced under the pointer must take the click with it. */}
        <PassageView key={inMarkView ? text : 'read'} passage={passage} contentOf={renderBlock} />
      </div>
      {inMarkView && <div id={`${id}-end`} tabIndex={-1} />}
      {canEdit && (
        <div role="status" className="lo-text-selection__status">
          {t('numberSelected', { number: countSelected(marks) })}
        </div>
      )}
      {inMarkView && categories.length > 0 && (
        <SelectionList
          items={now.ranges}
          categories={categories}
          t={t}
          onChange={edit}
        />
      )}
      {correct.length > 0 && (
        <div className="lo-text-selection__answer">
          {t('correctAnswer')}
          <ul>
            {correct.map(({ start, text: words, category }) => (
              <li key={start} dir="auto">
                {words}
                {category && (
                  <>
                    {' '}
                    <span className="lo-text-selection__category" data-tone={toneOf(passage, category)} dir="auto">
                      {category}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
