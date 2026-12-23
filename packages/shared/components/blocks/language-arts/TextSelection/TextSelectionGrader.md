# TextSelectionGrader

Grades a TextSelectionInput against the answer marked in its passage. Use it to
compose a problem by hand, for example to add an explanation or hints.
Otherwise, SimpleTextSelection is shorter.

```olx:playground
<CapaProblem id="open" title="Open questions">
  <TextSelectionGrader>
    <TextSelectionInput unit="sentence"><![CDATA[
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

- `target`: id of the TextSelectionInput, if it is not inside the grader

Scoring rules and feedback are part of the passage source: see
SimpleTextSelection.
