# SimpleTextSelection

Learners select words, sentences or paragraphs in a passage. The answer key is
marked in the passage itself.

```olx:playground
<SimpleTextSelection id="verb" title="Verbs"><![CDATA[
Select the verb.
---
Learners [construct] new ideas.
---
all: Yes.
: Look for what the learners do.
]]></SimpleTextSelection>
```

## Source format

Up to four sections, separated by lines of `---`: prompt, passage, scoring
rules, targeted feedback. Only the first two are required. Put the source in
CDATA, or in a file: `<SimpleTextSelection src="verbs.textSelectionpeg" />`.

### Passage

A small subset of Markdown: `#` headings, paragraphs, `-` and `1.` lists, `>`
quotes, `*emphasis*`, `**strong**`, links and images. A line break in the source
is a line break on the page. In addition:

| Source | Meaning |
|---|---|
| `[text]` | Required: part of the answer |
| `{text}` | Optional: neither required nor wrong |
| `<<text>>` | Decoy: a wrong answer worth its own feedback |
| `[text\|label]` | A label, for targeted feedback. Works on all three. |
| `§` | Ends a sentence unit. Never displayed. |
| `\[` | A literal bracket. Any punctuation can be escaped. |

Links are shown as plain text for now.

### Scoring rules

`condition: feedback`, one per line. The first that matches is shown.

- `all`: everything required, and no errors
- `found`, `errors`: compared with `>`, `<`, `>=`, `<=` or `=`. Combine with
  commas: `found>0, errors=0: Keep going.` (`incorrect` means `errors`.)
- nothing before the colon: any other selection

### Targeted feedback

`label: feedback`, shown when the learner selects any part of a segment with
that label. `a & b: feedback` serves both labels.

## Attributes

- `unit`: what one click selects.
  - `word` (default)
  - `sentence`: up to a `§` or the end of a line or block. Sentences are not
    detected automatically.
  - `paragraph`: a whole paragraph, heading or list item
- `mode`
  - `immediate` (default): feedback as the learner selects
  - `graded`: feedback on Check
  - `selfcheck`: as `graded`, with Show Answer always available
- `src`: a file with the source, in place of inline text
- `title`, `maxAttempts`, `showanswer`, `submitLabel`: as in CapaProblem

## Scoring

Provisional, and likely to change. The score is (found − errors) / required,
between 0 and 1.

- A required segment is found when all of it is selected. Selecting part of one
  is not an error.
- Each decoy touched is one error. So is each run of adjacent wrong units: a
  wrong phrase is one mistake, however long.

A passage with nothing required is not graded.

## Choosing a unit

Use `word` when the boundary is part of the question, and mark the words you
would forgive as optional. Use `sentence` or `paragraph` when the question is
about meaning, so that learners do not lose credit for a missed word.

Editing a passage after learners have answered changes what their stored answers
refer to, since selections are stored as word positions.

## Generated structure

`{id}_problem` (CapaProblem), `{id}_grader` (TextSelectionGrader) and
`{id}_input` (TextSelectionInput). To use a selection elsewhere, refer to the
input: `@verb_input.selectedSegments`.

## Not supported yet

Dragging, automatic sentence detection, units smaller than a word, punctuation
as an answer, several categories at once, and regions that cannot be selected.

## Related blocks

- **TextSelectionInput**: the passage alone, to collect a selection
- **TextSelectionGrader**: to compose a problem by hand
