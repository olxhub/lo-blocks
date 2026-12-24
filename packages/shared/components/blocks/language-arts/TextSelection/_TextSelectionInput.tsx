// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// The component for TextSelectionInput. What is stored and what may be relied
// on is described in TextSelectionInput.ts; read that first.
//
// On screen, top to bottom:
//
//   the prompt
//   "Mark as"         the category for new selections; only with categories
//   the passage       _PassageView.tsx for its structure, _annotations.tsx
//                     for what is drawn in each text block
//   "N selected"
//   Your selections   a list with a way to change each (_Controls.tsx); only
//                     with categories
//   the correct answer, when the grader shows it
//
// The passage is drawn in one of two ways. While the answer can be changed,
// it is the editable rendering: each selectable span is a native checkbox
// whose label is its text, set in ordinary headings, paragraphs and lists.
// Otherwise it is the read-only rendering: plain prose with the selections
// highlighted. That is what a read-only input shows (readonly="true"), and
// what is shown with the answer. The learner has no switch between them.
//
// The answer changes in exactly one function, edit(). Two paths lead to it:
//
//   a checkbox's change event   a click, a tap, the keyboard, a screen reader
//   useGesture.ts               a drag with the mouse across several
//                               selectable spans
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
import {
  contentOf, markedOf, selectableSlicesOf, toneOf, type SelectionRenderState,
} from './_annotations';
import { Radios, SelectionList } from './_Controls';
import { PassageView } from './_PassageView';
import { NO_CATEGORY, type SelectableIndex, type Selection, type TextBlock } from './types';
import { useGesture } from './useGesture';

// One array for "nothing stored", so that the default keeps its identity.
const NO_SELECTIONS: Selection[] = [];

export default function TextSelectionInput(props: RuntimeProps) {
  // --- Content and stored state ---
  const { fields, target, pick, categories: declared } = props;
  const parsed = parsedOf(props);
  const { value: targetText, error } = useValue(props, { target: target ?? null, fallback: '' });
  // useMemo, for a stable identity: `slices` below is built per passage, and with
  // target= every render would otherwise build a new one. Benchmark: building a
  // 2,000-word passage takes 1.7 ms. Replay: derived from content, attributes
  // and the target's value, all of which a replay has.
  const { prompt, passage } = useMemo(
    () => activityOf(parsed, targetText, pick, declared),
    [parsed, targetText, pick, declared],
  );
  const { text, categories } = passage;
  // useMemo, for a stable identity: these are the children of the memoized
  // SelectableControls. Without it every selectable span renders at every
  // pointer move (700 in the test of that). Replay: derived from the passage alone.
  const slices = useMemo(() => selectableSlicesOf(passage), [passage]);
  const { t } = useBlockTranslation(props);
  const id = useId();

  // The answer, read through the block's `selections` selector. So it is
  // already normalized to this passage, and with target= it is empty unless
  // it was made on the target's current text.
  const [selections, setSelections] = useFieldState(props, fields.selections, NO_SELECTIONS);
  // With target= only: the hash of the text the stored answer was made on.
  const [answeredOn, setAnsweredOn] = useFieldState(props, fields.targetTextFingerprint, null);
  const [storedCategory, setActiveCategory] = useFieldState(props, fields.activeCategory, null);
  const readOnly = useInputReadOnly(props) || props.readonly;
  const { showAnswer } = useGraderAnswer(props);

  // --- Derived from the above at every render ---
  const marks = decode(passage, selections);
  // The stored category if the passage still declares it, otherwise the first.
  const activeCategory = categories.includes(storedCategory)
    ? storedCategory
    : categories[0] ?? NO_CATEGORY;
  // The answer may be changed, so the editable rendering is drawn.
  const canEdit = !readOnly && !showAnswer;

  // --- Handlers ---
  // The one way the answer changes. Takes the arguments of marks.setRange():
  // the selectable spans `from` through `to` become `category`, or are cleared
  // if it is null.
  //
  // It edits the marks of this render. Those are current: the store and React
  // process a write in microtasks, so the next render has happened before the
  // browser delivers the next event.
  const edit = (from: SelectableIndex, to: SelectableIndex, category: string | null) => {
    const next = encode(passage, setRange(passage, marks, from, to, category));
    // Writes nothing if the answer is unchanged, since the platform logs every
    // write. encode() is canonical, so equal answers are equal as JSON.
    if (JSON.stringify(next) === JSON.stringify(selections)) return;
    setSelections(next);
    // With target=: record which text this answer was made on, unless that is
    // already recorded (TextSelectionInput.ts, invariant 6). The answer is
    // written first, so that the state between the two writes reads as no
    // selections and never as an answer on the wrong text.
    const answeringOn = fingerprintOf(targetText);
    if (target && answeredOn !== answeringOn) setAnsweredOn(answeringOn);
  };

  // What pressing a selectable span will do to it. A press toggles: a
  // selectable span selected in any category is cleared (null); an unselected
  // one gets the active category.
  const categoryOnPress = (selectableIndex: SelectableIndex) =>
    (isSelected(marks, selectableIndex) ? null : activeCategory);
  const { gesture, containerProps } = useGesture({
    passage,
    enabled: canEdit,
    categoryOnPress,
    // The pressed selectable span is stored as an address, like the answer,
    // not as an index.
    setAnchor: selectableIndex => {
      const address = selectableIndex === null
        ? null
        : addressOf(passage, passage.selectables[selectableIndex]);
      updateField(props, fields.gestureAnchor, address);
    },
    commit: edit,
  });

  // onToggle is a prop of every memoized SelectableControl, so it must be the
  // same function at every render or every selectable span re-renders. But what a toggle
  // does depends on the current answer. So onToggle never changes, and calls
  // through a ref that holds the latest render's handler.
  //
  // Replay: the ref holds no state of its own. Its content is rebuilt from
  // props and fields at each render.
  const toggle = useRef<(selectableIndex: SelectableIndex) => void>(null!);
  // Set in an effect and not during render, because React may discard a render.
  useLayoutEffect(() => {
    toggle.current = selectableIndex =>
      edit(selectableIndex, selectableIndex, categoryOnPress(selectableIndex));
  });
  const onToggle = useCallback(
    (selectableIndex: SelectableIndex) => toggle.current(selectableIndex), [],
  );

  // The "skip the passage" link, for keyboard users. It moves focus in script
  // and does not follow its href, because the application owns the URL's
  // fragment.
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    document.getElementById(`${id}-end`)!.focus();
  };

  if (error) return <DisplayError props={props} title="TextSelectionInput" message={error} />;

  // --- What is drawn ---
  // `now` is the stored answer; `afterGesture` is what it would become if the
  // drag in progress were released. See SelectionRenderState in _annotations.tsx.
  const now = markedOf(passage, marks);
  const afterGesture = gesture
    ? markedOf(passage, setRange(passage, marks, gesture.from, gesture.to, gesture.category))
    : now;
  const answer = showAnswer ? answerRanges(passage) : [];
  // The required answer ranges, listed in words below the passage.
  const correct = answer.filter(({ role }) => role === 'required');
  const renderState: SelectionRenderState = {
    passage, slices, now, next: afterGesture, answer, editable: canEdit, id, t, onToggle,
  };
  const renderTextBlock = (textBlock: TextBlock) => contentOf(renderState, textBlock);

  const editableClass = canEdit ? ' lo-text-selection__passage--editable' : '';
  return (
    <div className="lo-text-selection">
      {prompt && (
        <div id={`${id}-prompt`} dir="auto">
          <RenderMarkdown ns={props.runtime.ns}>{prompt}</RenderMarkdown>
        </div>
      )}
      {canEdit && categories.length > 0 && (
        <div className="lo-text-selection__controls">
          <Radios
            legend={t('markAs')}
            options={categories.map((name, tone) => ({ value: name, label: name, tone }))}
            value={activeCategory}
            onChange={setActiveCategory}
          />
        </div>
      )}
      {canEdit && (
        <a href={`#${id}-end`} onClick={skip} className="lo-text-selection__skip">
          {t('skipPassage')}
        </a>
      )}
      <div
        {...containerProps}
        role="group"
        aria-labelledby={prompt ? `${id}-prompt` : undefined}
        aria-label={prompt ? undefined : t('passage')}
        className={`lo-text-selection__passage rendered-markdown${editableClass}`}
      >
        {/*
          Keyed by the passage's text, so the editable rendering is rebuilt when a
          target's text changes: a click that began on a word that has since been replaced
          must not land on its replacement.
        */}
        <PassageView key={canEdit ? text : 'read'} passage={passage} contentOf={renderTextBlock} />
      </div>
      {canEdit && <div id={`${id}-end`} tabIndex={-1} />}
      {canEdit && (
        <div role="status" className="lo-text-selection__status">
          {t('numberSelected', { number: countSelected(marks) })}
        </div>
      )}
      {canEdit && categories.length > 0 && (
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
