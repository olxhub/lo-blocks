# TextSelectionGrader

Grades a TextSelectionInput against the key marked in its passage.
SimpleTextSelection builds one for you. Write the grader out yourself when you
want to choose how wrong selections are scored, or to add an explanation or
other blocks to the problem.

```olx:playground
<CapaProblem id="tsg_errors" title="Proofreading" maxAttempts="3">
  <TextSelectionGrader scoring="weighted" penalty="0.5">
    <TextSelectionInput><![CDATA[
A student wrote this summary. Select each word that is misspelled or misused. There may be more than one.
---
Franklin [red|red] each essay and wrote a short hint for every sentence. A few days later he tried to rebuild the essay from the hints alone, and [than|than] compared his version with the original. [Their|their] were faults in it, and he corrected them.
---
all: All three found.
found>0, errors=0: Right so far. Keep reading.
errors>0: At least one of the words you selected is correct as written.
---
red: The past tense of "read" is spelled "read".
than: "Than" compares. "Then" says what came next.
their: "There were faults", not "their".
]]></TextSelectionInput>
    <Explanation>Each of the three is a real word, so a spelling checker would pass it. Only reading for meaning finds them.</Explanation>
  </TextSelectionGrader>
</CapaProblem>
```

The source inside TextSelectionInput is the same as in SimpleTextSelection,
and that page explains it: the terms (passage, choice, key; required, optional
and decoy text; category), the brackets, and the feedback rules.

## Task: find all the errors

The learner reads a draft and selects every word that is wrong. Every word can
be selected, and the prompt does not say how many errors there are.

**Why it teaches.** Proofreading is a search with no list of candidates. An
exercise that marked the suspicious words in advance would do half the work.

**What you decide.**

- *What a wrong selection costs.* A learner who is unsure can select more
  words to be safe. If that were free, selecting everything would score full
  marks. If it costs as much as a right answer earns, a cautious learner who
  finds two errors and wrongly marks two correct words scores nothing, which
  authors often find too harsh for practice. `scoring="weighted"` with
  `penalty="0.5"` sits between: each wrong word costs half of what a right one
  earns.
- *Whether to reveal the number.* "There may be more than one" keeps the
  learner searching. The feedback "Right so far. Keep reading." does not give
  the number either.
- *A note per error.* Each required word has an ID, and its note explains the
  correction once the learner has found it.

The learner cannot type the correction. To ask for it, put a text input after
this problem.

## Choosing the scoring

With R required stretches found, out of N, and W wrong choices selected:

| `scoring` | Score | Use it when |
|---|---|---|
| `rightMinusWrong` (default) | (R − W) / N, at least 0 | Guessing should not pay. This is what SimpleTextSelection uses. |
| `weighted` | (R − `penalty` × W) / N, at least 0 | You want a gentler or harsher price. `penalty="0.5"` halves it. `penalty="0"` makes wrong selections free, so only use it where the learner cannot select everything. |
| `exact` | 1 if everything is found and nothing is wrong, otherwise 0 | There is one answer, or a partly right answer is not worth credit. |

An example: two errors found out of three, and one correct word selected.
`rightMinusWrong` gives 1/3, `weighted` with `penalty="0.5"` gives 1/2, and
`exact` gives 0.

The scoring changes the score, not the feedback. Feedback comes from the rules
in the passage source.

## Task: sort phrases into categories

A report of a study mixes what was found with how it was found. Here the
learner marks both, in two categories. The passage is cut into phrases with
`§`, since a sentence holds several parts.

The excerpt is from Chapter 2 of Graham, MacArthur and Hebert (eds.), *Best
Practices in Writing Instruction*, 3rd edition (Guilford Press, 2019). It is
cut short, as the "…" shows.

```olx:playground
<CapaProblem id="tsg_categories" title="Finding and basis">
  <TextSelectionGrader scoring="weighted" penalty="0.5">
    <TextSelectionInput categories="finding, basis" pick="between-cuts"><![CDATA[
This is how a handbook reports a study. Mark what the study **found**, and the **basis** for it: who was studied, and how.
---
Sanders and Damron (2017) studied § [fourth and fifth graders working in a writing center at an Oklahoma elementary school|who:basis] § {in which 57% of students were eligible for free or reduced-price lunch.} § [In this qualitative study,|how:basis] § they found that § [elementary students had the capacity to serve as effective peer tutors,|found:finding] § {focusing the majority of time interacting with their peers around the substance of the writing} …
---
all: Yes. Who was studied, how, and what was found.
found>0, errors=0: Right so far. Have you marked who was studied, how, and what was found?
errors>0: Something is in the wrong category, or is neither a finding nor its basis.
---
how: This names the kind of study.
]]></TextSelectionInput>
  </TextSelectionGrader>
</CapaProblem>
```

**Why it teaches.** Reading research means keeping "what they concluded"
apart from "what they looked at". Marking the two in one sentence makes the
learner separate them.

**What you decide.**

- *The cuts.* Each stretch between two `§` is one choice. Cut so that every
  required phrase is a stretch of its own, and so that linking words ("they
  found that") are separate and do not have to be marked.
- *The category of each phrase.* `|who:basis` names the phrase `who` and
  requires the category `basis`. A required phrase selected in the other
  category is an error.
- *What to leave optional.* The detail about school lunches and the trailing
  description are optional: marking them is defensible and leaving them is
  too.

## What counts

These rules are a first version, to be revisited once we see how they are
used.

- A required stretch is found when all of it is selected, in its category if
  it has one. Selecting part of one is neither right nor wrong.
- A required stretch with no category in the key counts in any category.
- Each wrong choice selected is one error: text outside the key, a decoy, or
  required text in the wrong category. With `pick="piece"`, a wrong phrase is
  one error per word.
- Optional text never counts, in any category.
- Whether the selected choices are next to each other is not graded.

If the learner has selected nothing, the problem is unanswered.

If nothing in the passage is required, there is nothing to grade: the problem
stays unanswered, though its feedback is shown.

## Attributes

- `scoring`: `rightMinusWrong` (default), `exact` or `weighted`
- `penalty`: for `weighted`, a number from 0. The default is 1.
- `target`: ID of the TextSelectionInput, if it is not inside the grader

The grader goes inside a CapaProblem, which supplies the Check button, the
attempts and Show Answer.

## What it does not do

- One answer cannot depend on another: evidence that counts only if the claim
  is right.
- It cannot require that every choice gets a category.
- It gives no credit for a selection that is close to the right place.
- It cannot grade an input that uses `target`, since the learner's own text
  has no key.

## Related blocks

- **SimpleTextSelection**: the same problem in one tag, and the source format
- **TextSelectionInput**: the passage, and how selecting works
- **TextSelectionCountGrader**: checks only how many were selected
