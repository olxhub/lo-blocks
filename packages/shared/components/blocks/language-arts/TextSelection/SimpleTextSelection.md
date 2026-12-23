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
quotes, `*emphasis*`, `**strong**`, `[links](url)` and `![images](url)`.

Passages are often transcripts and summaries typed one line per turn or
finding, so some things differ from other Markdown:

- A line break in the source is a line break on the page.
- Any line can start a list or a quote, and an unindented line ends one. An
  item indented further than the one above is nested in it.
- `*`, `+` and `•` mark list items too. A number before `.` or `)` has at most
  three digits: `1984. It began` is prose.
- There is no strikethrough: `~~` marks a decoy.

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

`§` cuts the text for `pick="between-cuts"`: `I § went § [to school|:pp]`. It is
never displayed. The end of a line is a cut too.

Where notations meet:

- `[text](url)` is always a link. For a required phrase before a parenthesis,
  write `[text] (aside)` or `[text]\(aside)`.
- `[[text](url)]` is a required link. Otherwise, brackets cannot be nested.
- Brackets close in the paragraph, heading or list item they open in.
- A backslash makes any punctuation literal: `\[`, `\|`, `\§`.

The text of a link is selected like any other. In the *Mark* view, the arrow
after it opens the link; in *Read*, the link itself does. Only web, mail and relative addresses become links.

Where an address points:

| Image address | Loaded from |
|---|---|
| `http://…`, `https://…` | That address |
| `//logo.png` | The platform's own files: `/logo.png` |
| `figures/tide.png`, `/figures/tide.png` | The content root: `/content/figures/tide.png` |

An image path is never relative to the file the passage is in, be it the OLX
file or a `.textSelectionpeg` file: write it from the content root. `../` is
not resolved, and other schemes, such as `data:`, do not work.

The address of a link is used as written. A relative one is resolved by the
browser against the address of the page that shows the passage, not against
the content root or the file, so it points to different places on different
pages. Write the full address.

### Scoring rules

`condition: feedback`, one per line. The first that holds is shown. If none
holds, the learner sees a count instead: "1 of 2 found, 1 incorrect".

- `all`: everything required, and no errors
- `found`, `errors`: compared with `>`, `<`, `>=`, `<=` or `=`. Combine with
  commas: `found>0, errors=0: Keep going.`
- nothing before the colon: any other selection

### Properties by ID

`id: feedback`, a note on the text with that ID. For required text it is shown
when all of it is selected, in its category if it has one; for a decoy or
optional text, when any part is. `a & b: feedback` is shown when either
qualifies.

## Attributes

- `mode`
  - `immediate` (default): feedback as the learner selects
  - `graded`: feedback on Check
  - `selfcheck`: as `graded`, with Show Answer always available
- `pick`, `categories`, `src`, `readonly`: as in TextSelectionInput. Not
  `target`: the text of another block has no answer key to grade against. To
  select from it, use TextSelectionInput.
- `title`, `maxAttempts`, `showAnswer`, `submitLabel`: as in CapaProblem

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
