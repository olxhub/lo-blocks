# TextSelectionCountGrader

Checks how many choices the learner selected in a TextSelectionInput, whatever
they are. Use it where there is no right answer, but the task has a shape:
"choose exactly two", "mark at least three".

```olx:playground
<CapaProblem id="tscg_two" title="Two sentences">
  <TextSelectionCountGrader min="2" max="2">
    <TextSelectionInput pick="between-cuts"><![CDATA[
Dewey wrote this in 1916. Select the two sentences that you think matter most for a teacher today.
---
Why is it, in spite of the fact that teaching by pouring in, learning by a passive absorption, are universally condemned, that they are still so entrenched in practice? § That education is not an affair of "telling" and being told, but an active and constructive process, is a principle almost as generally violated in practice as conceded in theory. § Is not this deplorable situation due to the fact that the doctrine is itself merely told? § It is preached; it is lectured; it is written about. § But its enactment into practice requires that the school environment be equipped with agencies for doing, with tools and physical materials, to an extent rarely attained.
]]></TextSelectionInput>
  </TextSelectionCountGrader>
</CapaProblem>
```

The passage is from John Dewey, *Democracy and Education* (1916), chapter 3.

## Task: choose the most important sentences

The learner reads a passage and selects a fixed number of sentences: the two
that matter most, the one they did not understand, the three they would quote.
Any two sentences are accepted here. One or three are not, and the learner is
told: "Select exactly 2. You have selected 3."

**Why it teaches.** A limit forces a ranking. A learner asked to mark "what
is important" can mark everything; asked for two sentences, they have to
decide what to leave out. The selection is then something to defend in
discussion or in writing.

**What you decide.**

- *The number.* `min` and `max` together give a range; the same number in
  both gives "exactly". Either can be left out.
- *What one click selects.* The grader counts choices, so the limit means
  what `pick` makes it mean: sentences with `pick="between-cuts"`, paragraphs
  with `pick="block"`, single words with the default.
- *What follows.* A count is not an assessment of the choice. Follow the
  problem with a question about it: see "Select, then write" in
  TextSelectionInput.

## Task: choose among a few candidates

Sometimes only part of the passage should be selectable. Here the first
sentence sets the scene and the three questions are the candidates. With
`pick="bracketed"`, only bracketed text can be selected. Since nothing is
graded against a key, the kind of bracket does not matter; `{}` says that
every candidate is acceptable.

The excerpt is from John Warner, *Why They Can't Write* (Johns Hopkins
University Press, 2018), Part Two, chapter "The Problem of Surveillance".

```olx:playground
<CapaProblem id="tscg_questions" title="A question to discuss">
  <TextSelectionCountGrader min="1" max="2">
    <TextSelectionInput pick="bracketed"><![CDATA[
John Warner asks his reader three questions about being watched at school. Select the one or two you would most like to discuss.
---
Imagine a real-time ranking of your school performance. {How would you begin to think and feel about school?} {How would you feel about taking a risk, or exploring an idea about which you're uncertain?} {What would be your strategy to get through the school day?}
]]></TextSelectionInput>
  </TextSelectionCountGrader>
</CapaProblem>
```

`min="1" max="2"` accepts one or two. A third gets "Select at most 2. You have
selected 3."

## A longer passage

The example *TextSelectionCountGraderTerman* on this page uses a complete
section of a book, four paragraphs cut into sentences. The same passage is
used for three graded tasks in SimpleTextSelection, under "One passage, four
tasks".

## Other uses

It also works on the learner's own text, where no key is possible: an input
with `target` inside this grader checks that the learner marked at least one
sentence of their draft.

## What the learner sees

A wrong number is *invalid*, with a message, and never *incorrect*. It is not
yet an answer of the kind that was asked for, and it does not use up an
attempt. Selecting nothing is unanswered. The right number is marked correct.

## Attributes

- `min`, `max`: how many choices may be selected, each at least 1. Selecting
  nothing is unanswered, so "exactly zero" cannot be asked for. With
  `pick="piece"`, every word counts, also within a phrase.
- `target`: ID of the TextSelectionInput, if it is not inside the grader

## What it does not do

It does not look at which choices were selected, or at their categories: it
cannot ask for "one claim and two pieces of evidence". It cannot be combined
with a key, to cap the number of selections in a graded problem.

## Related blocks

- **TextSelectionInput**: the passage, and selecting with no right answer
- **TextSelectionGrader**: grades against a key
- **CorrectGrader**: accepts any submission, where the number does not matter either
