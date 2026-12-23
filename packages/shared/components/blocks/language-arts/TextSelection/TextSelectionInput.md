# TextSelectionInput

A passage in which learners select words, sentences or paragraphs. Alone, it
collects a selection for use elsewhere. Under a TextSelectionGrader, it is
graded. The source format is described in SimpleTextSelection.

```olx:playground
<Vertical id="collect">
  <TextSelectionInput id="ideas" unit="sentence"><![CDATA[
Select what you would like to discuss.
---
Dialogue is more than taking turns. § Each person has to be willing to change their mind.
]]></TextSelectionInput>
  <Markdown>You chose: {{@ideas.selectedSegments.join(' / ')}}</Markdown>
</Vertical>
```

## Attributes

- `unit`: `word` (default), `sentence` or `paragraph`
- `src`: a file with the source, in place of inline text
- `readonly`: show the selection, but do not let the learner change it. With
  `<Use ref="ideas" readonly="true" />`, a later page can show what was chosen.

## Values

- `@id.selectedSegments`: the selected text as a list of strings. In word mode,
  adjacent words form one string. Otherwise, there is one per sentence or
  paragraph.
- `@id.value`: the stored word positions. `@id.value.length` counts words, even
  when the unit is a sentence.

## Keyboard

The passage is one tab stop.

| Key | Action |
|---|---|
| Left, Right | Previous or next unit, following the direction of the text |
| Up, Down | Nearest unit on the line above or below |
| Home, End | First or last unit of the passage |
| Space, Enter | Select or deselect |
| Shift with any of the movement keys | In word mode, also select every word passed. Never deselects. |
