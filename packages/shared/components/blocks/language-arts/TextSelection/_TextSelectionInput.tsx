// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// The React component of the TextSelectionInput block. (Terms: model.ts.)
// TextSelectionInput.ts describes what the block stores and the invariants
// that this component relies on; read that file first.
//
// The component reads the block's redux fields, obtains the Activity
// (authoring.ts), and lays out the block. On screen, top to bottom:
//
//   the prompt
//   "Mark as"         the Category for new selections; only with Categories
//   the DisplayText   with the LearnerSelection shown on it (_SelectableText.tsx)
//   "N selected"
//   Your selections   a list with a way to change each (_SelectionControls.tsx); only
//                     with Categories
//   the correct answer, when the grader shows it
//
// The DisplayText is drawn in one of two ways. While the learner can change what is
// selected, it is the editable rendering: each SelectableSpan is a native checkbox
// whose label is its text, set in ordinary headings, paragraphs and lists.
// Otherwise it is the read-only rendering: plain prose with the selections
// highlighted. That is what a read-only input shows (readonly="true"), and
// what is shown with the correct answer. The learner has no switch between them.
//
// The StoredSelection changes in exactly one function, edit(). Two paths lead to it:
//
//   a checkbox's change event   a click, a tap, the keyboard, a screen reader
//   useDragSelection.ts               a drag with the mouse across several
//                               SelectableSpans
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
import { activityOf, parsedOf } from './authoring';
import { answerRanges } from './grading';
import { idsOf } from './ids';
import { countSelected, decode, encode, isSelected, setRange, toStored } from './selection';
import { withRanges, SelectableText, selectableSlicesOf, toneOf } from './_SelectableText';
import { Radios, SelectionList } from './_SelectionControls';
import { NO_CATEGORY, type Category, type SelectableSpanIndex } from './model';
import { useDragSelection } from './useDragSelection';

export default function TextSelectionInput(props: RuntimeProps) {
  // --- Content and stored state ---
  const { fields, target, pick, categories: declared } = props;
  const parsed = parsedOf(props);
  const { value: targetText, error } = useValue(props, { target: target ?? null, fallback: '' });
  // useMemo, for a stable identity: `slices` below is built per Passage, and with
  // target= every render would otherwise build a new one. Benchmark: building a
  // 2,000-word Passage takes 1.7 ms. Replay: derived from content, attributes
  // and the target's value, all of which a replay has.
  const { prompt, passage } = useMemo(
    () => activityOf(parsed, targetText, pick, declared),
    [parsed, targetText, pick, declared],
  );
  const { displayText, categories } = passage;
  // useMemo, for a stable identity: these are the children of the memoized
  // SelectableControls. Without it every SelectableSpan renders each time a
  // drag reaches another one. Replay: derived from the Passage alone.
  const slices = useMemo(() => selectableSlicesOf(passage), [passage]);
  const { t } = useBlockTranslation(props);
  const id = useId();

  // What is read and what is written differ. The block's `selection` selector
  // gives the list of spans that are selected in this Passage, already
  // normalized: StoredSpans that this Passage cannot hold are left out. What
  // is stored is an object around such a list (selection.ts).
  const [spans, setSelection] = useFieldState(props, fields.selection);
  const [storedCategory, setActiveCategory] = useFieldState(props, fields.activeCategory, null);
  const readOnly = useInputReadOnly(props) || props.readonly;
  const { showAnswer } = useGraderAnswer(props);

  // --- Derived from the above at every render ---
  const selection = decode(passage, spans);
  // The stored Category if the Passage still declares it, otherwise the first.
  const activeCategory = categories.includes(storedCategory)
    ? storedCategory
    : categories[0] ?? NO_CATEGORY;
  // The learner may change what is selected, so the editable rendering is drawn.
  const canEdit = !readOnly && !showAnswer;

  // --- Handlers ---
  // The one way the StoredSelection changes. Takes the arguments of selection.setRange():
  // the SelectableSpans `from` through `to` become `category`, or are cleared
  // if it is null.
  //
  // It edits the LearnerSelection of this render. That LearnerSelection is
  // current: the store and React process a write in microtasks, so the next render has happened before the
  // browser delivers the next event.
  const edit = (from: SelectableSpanIndex, to: SelectableSpanIndex, category: Category | null) => {
    const next = encode(passage, setRange(passage, selection, from, to, category));
    // Writes nothing if the StoredSpans are unchanged, since the platform logs
    // every write. encode() is canonical, so an equal LearnerSelection is equal
    // as JSON.
    if (JSON.stringify(next) === JSON.stringify(spans)) return;
    setSelection(toStored(passage, next));
  };

  // What pressing a SelectableSpan will do to it. A press toggles: a
  // SelectableSpan selected in any Category is cleared (null); an unselected
  // one gets the active Category.
  const categoryOnPress = (selectableSpanIndex: SelectableSpanIndex) =>
    (isSelected(selection, selectableSpanIndex) ? null : activeCategory);
  const { gesture, containerProps } = useDragSelection({
    passage,
    enabled: canEdit,
    categoryOnPress,
    // The pressed SelectableSpan is stored by its SpanIds, like a StoredSpan, and
    // not as an index.
    setAnchor: selectableSpanIndex => {
      const ids = selectableSpanIndex === null
        ? null
        : idsOf(passage, passage.selectableSpans[selectableSpanIndex]);
      updateField(props, fields.gestureAnchor, ids);
    },
    commit: edit,
  });

  // onToggle is a prop of every memoized SelectableControl, so it must be the
  // same function at every render or every SelectableSpan re-renders. But what a toggle
  // does depends on the current LearnerSelection. So onToggle never changes, and calls
  // through a ref that holds the latest render's handler.
  //
  // Replay: the ref holds no state of its own. Its content is rebuilt from
  // props and fields at each render.
  const toggle = useRef<(selectableSpanIndex: SelectableSpanIndex) => void>(null!);
  // Set in an effect and not during render, because React may discard a render.
  useLayoutEffect(() => {
    toggle.current = selectableSpanIndex =>
      edit(selectableSpanIndex, selectableSpanIndex, categoryOnPress(selectableSpanIndex));
  });
  const onToggle = useCallback(
    (selectableSpanIndex: SelectableSpanIndex) => toggle.current(selectableSpanIndex), [],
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
  // `now` is the StoredSelection; `afterGesture` is what it would become if the
  // drag in progress were released. See SelectableTextProps in _SelectableText.tsx.
  const now = withRanges(passage, selection);
  const afterGesture = gesture
    ? withRanges(passage, setRange(passage, selection, gesture.from, gesture.to, gesture.category))
    : now;
  const answer = showAnswer ? answerRanges(passage) : [];
  // The required ranges of the correct answer, listed in words below the DisplayText.
  const correct = answer.filter(({ role }) => role === 'required');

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
        <SelectableText
          key={canEdit ? displayText : 'read'}
          passage={passage}
          slices={slices}
          now={now}
          next={afterGesture}
          answer={answer}
          editable={canEdit}
          id={id}
          t={t}
          onToggle={onToggle}
        />
      </div>
      {canEdit && <div id={`${id}-end`} tabIndex={-1} />}
      {canEdit && (
        <div role="status" className="lo-text-selection__status">
          {t('numberSelected', { number: countSelected(selection) })}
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
