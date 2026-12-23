# TextSelectionInput

A passage in which learners select words, phrases, sentences or paragraphs,
optionally in categories. Alone, it collects a selection for use elsewhere. It
can be graded by a TextSelectionGrader or a TextSelectionCountGrader. The source
format is described in SimpleTextSelection.

```olx:playground
<Vertical id="collect">
  <TextSelectionInput id="ideas" pick="between-cuts"><![CDATA[
Select what you would like to discuss.
---
Dialogue is more than taking turns. § Each person has to be willing to change their mind.
]]></TextSelectionInput>
  <Markdown>You chose: {{@ideas.selectedSegments.join(' / ')}}</Markdown>
</Vertical>
```

## Attributes

- `pick`: what one click selects
  - `piece` (default): a word
  - `between-cuts`: a stretch between cuts. `§` is a cut, and so is the end of
    a line or block, so a passage typed one item per line needs no `§`.
    Sentences are not detected automatically.
  - `block`: a paragraph, heading or list item. A speaker's turn typed as
    several lines is one block.
  - `bracketed`: only what the author put in brackets; other text cannot be
    selected
- `categories`: names, separated by commas, that the learner can assign to a
  selection. The first is active at the start. A choice has one category at a
  time: selecting it in another replaces the first.
- `src`: a file with the source, in place of inline text
- `target`: ID of another block, such as a TextArea, whose text is the passage.
  It has no prompt and no answer key, and nothing in it is markup. A selection
  holds only for the text it was made on: see "Changing a passage".
- `readonly`: show the selection, but do not let the learner change it. With
  `<Use ref="ideas" readonly="true" />`, a later page can show what was chosen.

## Values

- `@id.selectedSegments`: the selected text as a list of strings. With
  `pick="piece"`, neighbouring words on a line form one string.
- `@id.value`: the selection as it is stored, for example
  `[{ "span": "sky blue", "category": "claim" }]`. `category` is present only if
  there are `categories`.

A `span` is an address, not a quotation or a range. `went` is the first "went" and
`went.1` the second; `sky blue` runs from the first "sky" to the first "blue";
`#verb` is what the author marked as `[…|verb]`.

## Changing a passage

A stored selection whose words are gone is ignored. After other changes, it may
refer to a different occurrence of the same word. Give an ID to text that has to
keep its answers: `[went|verb]` can be reworded freely. This protects a selection
of exactly that text.

That is for a passage that the author changes. With `target`, the learner
changes it, and a selection is valid only for exactly the text it was made on.
After any edit of that text, however small, nothing is selected: not in the
passage, not in `@id.value` or `@id.selectedSegments`, and not for a grader.
The learner selects again. This is intended, because the same address could
otherwise land on a different word without anyone noticing.

The old selection stays stored, with a fingerprint of the text it was made on
(a short hash). If the text becomes exactly that text again, for example by
undoing the edit, the fingerprints are equal and the selection is back. This
is intended too. A new selection replaces both.

## Events

Each is a write of one field of the input, with the whole new value.

| Event | When |
|---|---|
| `UPDATE_SELECTIONS` | The answer changed |
| `UPDATE_TARGET_TEXT_FINGERPRINT` | With `target` only, just after an `UPDATE_SELECTIONS` that is the first on this text: its fingerprint. Later answers on the same text do not repeat it |
| `UPDATE_GESTURE_ANCHOR` | A pointer was pressed on a choice (its address), and released (null) |
| `UPDATE_ACTIVE_CATEGORY` | A category was chosen for new selections |
| `UPDATE_VIEW` | *Read* or *Mark* was chosen |

Editing the target's text writes nothing here: whether the stored answer
still holds is worked out from these events and the target's own.

## Selecting

- **Mouse**: click to select or deselect. Drag to do so for a range: it is
  selected if it began on unselected text, and otherwise deselected.
- **Touch or pen**: tap. Dragging does not select.
- **Keyboard and screen reader**: each choice is a checkbox, named by its text.
  Tab moves and Space toggles. A link before the passage skips it. In a long
  passage with `pick="piece"`, every word is a tab stop, so prefer larger choices
  where the task allows.
- **Categories**: choose one above the passage, then select. "Your selections",
  below it, lists what is selected, to change its category or remove it.

*Read* shows the passage as plain text, for reading or copying, with the
selections highlighted. A read-only passage looks the same. So does one with
its answer shown, which also underlines the answer, and names what was
optional ("also fine") and what was a decoy ("not this").

This has not been tested with screen readers yet.

## Not supported yet

Dragging by touch or with a pen, selecting a range from the keyboard, automatic sentence
detection, pieces smaller than a word, punctuation as an answer, and tables or
code in a passage.
