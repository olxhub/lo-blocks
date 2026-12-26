# TextSelectionInput

A passage in which the learner selects words, phrases, sentences or
paragraphs, optionally sorting them into categories. Alone, it grades
nothing: it collects a selection that the rest of the page can use.

```olx:playground
<Vertical id="tsi_collect">
  <TextSelectionInput id="tsi_ideas" pick="between-cuts"><![CDATA[
Dewey argues that explaining something to another person changes the one who explains. Select the sentences you would like to discuss in class.
---
Try the experiment of communicating, with fullness and accuracy, some experience to another, especially if it be somewhat complicated, and you will find your own attitude toward your experience changing; otherwise you resort to expletives and ejaculations. § The experience has to be formulated in order to be communicated. § To formulate requires getting outside of it, seeing it as another would see it, considering what points of contact it has with the life of another so that it may be got into such form that he can appreciate its meaning. § Except in dealing with commonplaces and catch phrases one has to assimilate, imaginatively, something of another's experience in order to tell him intelligently of one's own experience. § All communication is like art.
]]></TextSelectionInput>
  <Markdown>
**To discuss:**

{{@tsi_ideas.selectedSegments.join(' / ')}}
  </Markdown>
</Vertical>
```

The source has a prompt, a line of `---`, and the passage. `§` cuts the
passage into the stretches that one click selects, and is not shown. The line
under the passage repeats what the learner chose.

For a task with a right answer, use SimpleTextSelection: its page explains the
terms used here (passage, choice, key, category), walks through graded tasks,
and has the full source format. This page covers what the input does without
a key, and how selecting works. Passages are from Dewey's *Democracy and
Education* (1916) and William James's *Talks to Teachers on Psychology*
(1899), as published by Project Gutenberg.

## Selecting with no right answer

"Highlight the thesis" can be a graded question or a reading task. The learner
does the same thing in both; only the first has a key. Many good prompts have
none:

- Which part do you consider most important?
- Which sentence would you most like to discuss?
- Which sentence did you not understand?

**Why it teaches.** The learner has to choose, and a choice needs a reason. A
selection is also a small, definite answer that a class can compare: who chose
which sentence, and why.

**What you decide.**

- *What one click selects.* For prompts about meaning, cut the passage into
  sentences with `§` and set `pick="between-cuts"`. Words are rarely the right
  size for an opinion.
- *How many.* The prompt can say "one" or "two". To hold the learner to it,
  wrap the input in a TextSelectionCountGrader.
- *Whether it needs a Submit button.* If any selection will do and you only
  want the learner to submit one, wrap the input in a CorrectGrader, which
  marks every submission correct. Do not use a TextSelectionGrader for a
  passage with nothing required: it has nothing to grade against.
- *What happens to the selection.* Shown back, written about, or kept for a
  later page. The next two tasks do this.

The block does not show what the rest of the class selected.

## Select, then write

A selection can be the first step of a piece of writing. The learner commits
to a sentence, here the one they found hardest, and then has something
specific to write about. This avoids
the blank page, and it ties the writing to the text.

```olx:playground
<Vertical id="tsi_then_write" title="Select, then write">
  <TextSelectionInput id="tsi_unclear" pick="between-cuts"><![CDATA[
William James argues that almost everything we do is habit. Select the one sentence you find hardest to follow.
---
Ninety-nine hundredths or, possibly, nine hundred and ninety-nine thousandths of our activity is purely automatic and habitual, from our rising in the morning to our lying down each night. § Our dressing and undressing, our eating and drinking, our greetings and partings, our hat-raisings and giving way for ladies to precede, nay, even most of the forms of our common speech, are things of a type so fixed by repetition as almost to be classed as reflex actions. § To each sort of impression we have an automatic, ready-made response. § My very words to you now are an example of what I mean; for having already lectured upon habit and printed a chapter about it in a book, and read the latter when in print, I find my tongue inevitably falling into its old phrases and repeating almost literally what I said before.
]]></TextSelectionInput>
  <Markdown>
You chose:

> {{@tsi_unclear.selectedSegments.join(' ')}}

In two or three sentences: what is unclear to you in it?
  </Markdown>
  <TextArea id="tsi_unclear_reason" rows="4" />
</Vertical>
```

`@tsi_unclear.selectedSegments` is the selected text, as a list. Any block that
reads values can use it: a Markdown block as here, or the prompt of an LLM
that responds to the learner's reason.

To show the same passage again on a later page, with the selection in place
and no way to change it, write `<Use ref="tsi_unclear" readonly="true" />`.
The *TextSelectionInputExplain* example on this page does that: the learner
selects on the first page and, on the second, explains the selection with the
marked passage in front of them.

The block has no field for a typed reason attached to each selection. A
TextArea beside it, as here, serves for one reason about the whole answer.

## Selecting from the learner's own writing

With `target`, the passage is the text of another block, usually a TextArea
the learner has just written in. The learner rereads the draft and marks its
parts: the claim, the evidence, the sentence a reader would want more about.

```olx:playground
<Vertical id="tsi_own_text">
  <Markdown>Should homework be graded? Answer in three or four sentences, **one sentence per line**.</Markdown>
  <TextArea id="tsi_draft" rows="5" />
  <Markdown>Now read what you wrote. Mark the sentence that states your claim, and each sentence that gives evidence for it.</Markdown>
  <TextSelectionInput id="tsi_review" target="tsi_draft" categories="claim, evidence" pick="between-cuts" />
</Vertical>
```

**Why it teaches.** A writer who cannot find the claim in their own paragraph
has learned something about the paragraph. Marking makes the learner read the
draft as a reader would.

**What you decide, and what to know.**

- *The unit.* The block does not detect sentences, and the learner's text has
  no `§`: there, `§` is an ordinary character. With `pick="between-cuts"` each
  line is a choice, so ask for one sentence per line. `pick="block"` selects
  paragraphs separated by blank lines. `pick="piece"` selects words.
- *No key, no grade.* The text is not known in advance, so nothing can be
  marked right or wrong, and `pick="bracketed"` is not available. A
  TextSelectionCountGrader can still check that something was marked.
- *No prompt.* With `target` the input has no source of its own. Put the
  instructions in a Markdown block.
- *Editing can disturb the selection.* A selection is remembered by its first
  and last words. If the learner changes the draft, a marked sentence stays
  marked as long as those two words are still there. It is lost if one of them
  is changed, and it can move if the same word is added earlier in the draft.
  Tell learners to finish writing first.

## A formatted passage

A passage can be an article, with headings, lists, quotations, links and
images. Open the *TextSelectionInputArticle* example on this page to see one.
With `pick="between-cuts"`, each heading, list item and line is a choice
without any `§`; cuts are needed only inside a paragraph.

## How selecting works

- **Mouse**: click to select or deselect. Drag to do so for a range: the
  range is selected if the drag began on unselected text, and otherwise
  deselected.
- **Touch or pen**: tap. Dragging does not select.
- **Keyboard and screen reader**: each choice is a checkbox, named by its
  text. Tab moves and Space toggles. A link before the passage skips it. In a
  long passage with `pick="piece"`, every word is a tab stop, so prefer larger
  choices where the task allows.
- **Categories**: choose one above the passage, then select. "Your
  selections", below it, lists what is selected, to change its category or
  remove it.

A read-only passage is plain text with the selections highlighted, and its
text can be copied. So is one with its answer
shown, which also underlines the answer and names what was optional ("also
fine") and what was a decoy ("not this").

This has not been tested with screen readers yet.

## Not supported yet

Dragging by touch or with a pen, selecting a range from the keyboard,
automatic sentence detection, a free selection that ignores the choices,
pieces smaller than a word, punctuation as an answer, the same text in two
categories, a typed note per selection, a class view of what was selected,
and tables or code in a passage.

---

## Reference

### Attributes

- `pick`: what one click selects
  - `piece` (default): a word
  - `between-cuts`: a stretch between cuts. `§` is a cut, and so is the end of
    a line or block, so a passage typed one item per line needs no `§`.
  - `block`: a paragraph, heading, list item or quotation. A speaker's turn
    typed as several lines is one block.
  - `bracketed`: only what the author put in brackets; other text cannot be
    selected
- `categories`: names, separated by commas, that the learner can assign to a
  selection. The first is active at the start. A choice has one category at a
  time: selecting it in another replaces the first.
- `src`: a file with the source, in place of inline text
- `target`: ID of another block, such as a TextArea, whose text is the
  passage. It has no prompt and no key, and nothing in it is markup.
- `readonly`: show the selection, but do not let the learner change it

Use one of inline source, `src` and `target`.

### Source

The four sections described in SimpleTextSelection: prompt, passage, scoring
rules, properties by ID. Only the first two are needed here. Brackets, scoring
rules and feedback matter once the input is inside a TextSelectionGrader.

### Values

- `@id.selectedSegments`: the selected text as a list of strings. With
  `pick="piece"`, neighbouring words on a line form one string.
- `@id.value`: what is selected, as a list of spans, for example
  `[{ "first": "#sky", "last": "#blue", "category": "claim" }]`. `category` is
  present only if there are `categories`.

A span has two IDs: it runs from what `first` refers to, through what `last`
refers to. An ID is not a quotation, though it can look like one. For the
selected text itself, use `selectedSegments`.

- `#went` is the ID of the first "went" in the passage, and `#went.1` of the
  second. Such IDs are generated for every word, and the `#` marks them as
  generated.
- `verb` is the ID of what the author marked as `[…|verb]`. A selection of
  exactly that text is `{ "first": "verb", "last": "verb" }`.

So `{ "first": "#sky", "last": "#blue" }` runs from the first "sky" to the first
"blue", whatever is between them.

Give an ID to text that you will want to find in the answers. `verb` says what
was selected, and it is the same in every translation of the passage that uses
it.

### Changing a passage

When the text of a passage changes, a stored selection is read against the new
text. Each span is kept if both of its IDs still exist, and dropped otherwise.
This holds when the author corrects a typo, when the passage is shown in
another language, and, with `target`, when the learner edits the other block.

- A span stored by an ID you assigned, such as `verb`, stays on that text
  however you reword it.
- A span stored by generated IDs survives changes elsewhere in the passage. It
  is dropped if its first or last word is changed. It moves, without warning,
  if a copy of that word is added earlier in the passage, and it grows if words
  are added between its two ends.

So assign IDs to the text that matters, and avoid adding repeated words to a
passage that learners have started to answer.

A dropped span stays in storage until the learner changes the selection. If the
text returns to what it was, the span is selected again. The stored selection
also holds a fingerprint of the text it was made on (a short hash), which is
not used yet.

### Events

Each is a write of one field of the input, with the whole new value.

| Event | When |
|---|---|
| `UPDATE_SELECTION` | The answer changed. One event holds the whole answer: `{ "spans": [{ "first": "words", "last": "quickly" }], "fingerprint": "79c605b3" }` |
| `UPDATE_GESTURE_ANCHOR` | A mouse button was pressed on a choice (its IDs, as `{ "first": …, "last": … }`), and released (null) |
| `UPDATE_ACTIVE_CATEGORY` | A category was chosen for new selections |

Editing the target's text writes nothing here: whether the stored answer
still holds is worked out from these events and the target's own. The path of
a drag is not logged, only where it began and the answer it produced.

### Related blocks

- **SimpleTextSelection**: a graded problem in one tag, and the source format
- **TextSelectionGrader**: grades the selection against the key in the passage
- **TextSelectionCountGrader**: checks only how many choices were selected
- **CorrectGrader**: accepts any submission, for tasks with no right answer
