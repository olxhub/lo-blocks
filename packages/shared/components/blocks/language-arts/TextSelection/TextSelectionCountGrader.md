# TextSelectionCountGrader

Checks how many choices the learner selected in a TextSelectionInput, whatever
they are. Use it where there is no right answer, but the task has a shape:
"choose exactly two", "find at least five".

```olx:playground
<CapaProblem id="discuss" title="Choose two">
  <TextSelectionCountGrader min="2" max="2">
    <TextSelectionInput pick="between-cuts"><![CDATA[
Select two questions to discuss.
---
When does help become a crutch?
Is it possible to teach curiosity?
What makes a mistake useful?
]]></TextSelectionInput>
  </TextSelectionCountGrader>
</CapaProblem>
```

A wrong number is *invalid*, with a message, and never *incorrect*: it is not
yet an answer of the kind that was asked for, and does not use up an attempt.
Selecting nothing is unanswered.

## Attributes

- `min`, `max`: how many choices may be selected, each at least 1. Either can
  be left out. Selecting nothing is unanswered, so "exactly zero" cannot be
  asked for. With `pick="piece"`, every word counts, also within a phrase.
- `target`: ID of the TextSelectionInput, if it is not inside the grader
