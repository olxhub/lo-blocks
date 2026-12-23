# SimpleTextSelection

Learners select words, phrases, sentences or paragraphs in a passage. The answer
key is marked in the passage itself.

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
rules, properties by ID. Only the first two are required. Put the source in
CDATA, or in a file: `<SimpleTextSelection src="verbs.textSelectionpeg" />`.

### Passage

A small subset of Markdown: `#` headings, paragraphs, `-` and `1.` lists, `>`
quotes, `*emphasis*`, `**strong**`, `[links](url)` and `![images](url)`. A line
break in the source is a line break on the page.

The answer key is in the shape of the brackets:

| Source | Meaning |
|---|---|
| `[text]` | Required |
| `{text}` | Optional: no credit, no penalty |
| `~~text~~` | Decoy: tempting and wrong |
| no brackets | Wrong if selected |

After a bar, brackets can have an ID, a category, or both. Names are letters,
digits, `_` and `-`.

| Source | Meaning |
|---|---|
| `[asks\|verb]` | The ID `verb`, for feedback, and to keep answers when the text changes |
| `[The sky is blue.\|:claim]` | Has to be selected as `claim` to count |
| `[The sky is blue.\|c1:claim]` | Both |

`§` cuts the text for `pick="between-cuts"`. It is never displayed.

Where notations meet:

- `[text](url)` is always a link. For a required phrase before a parenthesis,
  write `[text] (aside)` or `[text]\(aside)`.
- `[[text](url)]` is a required link. Otherwise, brackets cannot be nested.
- A backslash makes any punctuation literal: `\[`, `\|`, `\§`.
- `<<text>>`, the old notation for a decoy, is an error. Write `~~text~~`, or
  `\<<` to show it.

The text of a link is selected like any other. In the *Mark* view, the arrow
after it opens the link; in *Read*, the link itself does. Only web, mail and relative addresses become links.

### Scoring rules

`condition: feedback`, one per line. The first that holds is shown. If none
holds, the learner sees a count instead: "1 of 2 found, 1 incorrect".

- `all`: everything required, and no errors
- `found`, `errors`: compared with `>`, `<`, `>=`, `<=` or `=`. Combine with
  commas: `found>0, errors=0: Keep going.`
- nothing before the colon: any other selection

### Properties by ID

`id: feedback`, shown when the learner selects any part of the text with that
ID. `a & b: feedback` is shown for either.

## Attributes

- `mode`
  - `immediate` (default): feedback as the learner selects
  - `graded`: feedback on Check
  - `selfcheck`: as `graded`, with Show Answer always available
- `pick`, `categories`, `src`, `target`, `readonly`: as in TextSelectionInput
- `title`, `maxAttempts`, `showanswer`, `submitLabel`: as in CapaProblem

The score is right minus wrong, as described in TextSelectionGrader. For another
scoring, compose the problem with that block.

## Choosing what one click selects

Use words when the boundary is part of the question, and put the words you
would forgive in `{}`, as optional. Use `pick="between-cuts"` or `pick="block"` when the
question is about meaning, so that learners do not lose credit for a missed
word. Use `pick="bracketed"` to offer a few candidates.

## Generated structure

`{id}_problem` (CapaProblem), `{id}_grader` (TextSelectionGrader) and
`{id}_input` (TextSelectionInput). To use a selection elsewhere, refer to the
input: `@verb_input.selectedSegments`.

## Related blocks

- **TextSelectionInput**: the passage alone, to collect a selection
- **TextSelectionGrader**: to compose a problem by hand
- **TextSelectionCountGrader**: to check only how many were selected
