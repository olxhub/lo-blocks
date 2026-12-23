# TextSelectionGrader

Grades a TextSelectionInput against the answer marked in its passage. Use it to
compose a problem by hand, for example to add an explanation or hints, or to
choose how it is scored. Otherwise, SimpleTextSelection is shorter.

```olx:playground
<CapaProblem id="open" title="Open questions">
  <TextSelectionGrader>
    <TextSelectionInput pick="between-cuts"><![CDATA[
Select the open question.
---
Is seven prime? § [How could you convince a friend that seven is prime?]
---
all: Yes. It has many good answers.
: Which one could be answered in several ways?
]]></TextSelectionInput>
  </TextSelectionGrader>
</CapaProblem>
```

## Attributes

- `scoring`: with R required runs found, of N, and W wrong choices selected
  - `rightMinusWrong` (default): (R − W) / N, at least 0
  - `exact`: 1 if everything is found and nothing is wrong, otherwise 0
  - `weighted`: (R − `penalty` × W) / N, at least 0
- `penalty`: for `weighted`, a number from 0. The default is 1.
- `target`: ID of the TextSelectionInput, if it is not inside the grader

Feedback is part of the passage source: see SimpleTextSelection.

## What counts

These are prototypes, to be revisited once we see how they are used.

- A required run is found when all of it is selected, in its category if it has
  one. Selecting part of one is neither right nor wrong.
- Each wrong choice selected is one error: neutral text, a decoy, or required
  text in the wrong category. With `pick="piece"`, a wrong phrase is one error
  per word.
- Whether the selected choices are next to each other is not graded.

If nothing is required, there is nothing to grade: the problem stays
unanswered, though its feedback is shown.
