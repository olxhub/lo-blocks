# SimpleTextSelection

The learner answers by selecting part of a text: a word, a phrase, a sentence
or a paragraph. You mark the right answer in the text itself, and the block
grades the selection and gives feedback.

```olx:playground
<SimpleTextSelection id="sts_verbs" title="Verbs"><![CDATA[
Benjamin Franklin has found a volume of essays, the *Spectator*. Select every verb.
---
I [bought] it, [read] it over and over, and [was] much {delighted} with it. I [thought] the writing excellent, and [wished], if possible, to {imitate} it.
---
all: All five found.
found>0, errors=0: Right so far. There are five in all.
errors>0: At least one of your words is not a verb. Look for what Franklin did, thought or was.
]]></SimpleTextSelection>
```

The source has three parts, separated by lines of `---`: the prompt, the text,
and the feedback. In the text, `[bought]` is a word the learner has to find.
`{delighted}` is a word you would accept but do not ask for. Every other word
is wrong if selected.

This page first walks through the tasks the block is good for, with an example
of each that you can try and copy. The full syntax comes after, under
[Source format](#source-format).

Passages are quoted from Franklin's *Autobiography* (F. W. Pine's edition,
Holt, 1916), Douglass's *Narrative of the Life of Frederick Douglass* (1845),
Dewey's *Democracy and Education* (1916), William James's *Talks to Teachers
on Psychology* (1899) and Plato's *Meno* in Benjamin Jowett's translation
(1871), all in the public domain, as published by Project Gutenberg. Other
sources are named where they are used; Tasks 7 and 8 use short excerpts from
works still in copyright.

## Terms used on this page

- **Passage**: the text the learner selects from.
- **Choice**: what one click selects. You decide whether that is a word, a
  stretch of text you cut out, a paragraph, or only the phrases you marked.
  The attribute is `pick`.
- **Key**: your answer, marked in the passage with brackets. Each marked
  stretch has one of three roles. **Required** text, `[like this]`, has to be
  selected. **Optional** text, `{like this}`, earns nothing and costs nothing.
  A **decoy**, `~~like this~~`, is tempting and wrong. Text with no brackets
  is wrong too; a decoy differs only in that you can attach feedback to it,
  and that it is pointed out when the answer is shown.
- **Category**: a label the learner gives to a selection, such as *claim* or
  *evidence*, when the task is to sort and not only to find.

## Why ask for a selection

A selection task makes the learner go back into the text. There is no list
of answers beside the passage to choose from: the passage is the list, and
the learner has to read it to find the answer.

The same click-on-text exercise serves several purposes. The ones this block
supports are:

- **Locate evidence or an answer**: the sentence that supports a claim, or
  that answers a question. This is by far the most common use in school
  reading tests.
- **Classify language**: every verb, the subject, the thesis sentence.
- **Sort into categories**: claim and evidence, finding and method.
- **Find errors**: the misused word, the sentence that does not belong.
- **Recognise what matters**: the turn in a dialogue where something goes
  wrong, the detail in a record that needs action.

For tasks with no right answer (the sentence you would most like to discuss,
the claim in your own draft) see TextSelectionInput and
TextSelectionCountGrader.

## Task 1: mark every word of a kind

The example at the top of this page. The learner sees two sentences and clicks
words. Each click selects one word, because `pick` is not set and a word is
the default.

**Why it teaches.** The learner has to test every word against the definition,
not only recognise an answer among four options. With every word selectable,
nothing in the passage hints at the answer.

**What you decide.**

- *Which words to forgive.* "Delighted" and "imitate" are forms that some
  teachers count as verbs here and some do not. Marking them optional means
  the learner is neither rewarded nor punished for them. Use optional text
  wherever a well-prepared learner could defend the choice.
- *What the feedback says.* The three lines after the second `---` are tried
  in order, and the first that fits is shown. `found` is the number of
  required stretches the learner has selected, `errors` the number of wrong
  choices. Without these lines the learner sees a count: "3 of 5 found, 1
  incorrect".
- *Whether to say how many.* The feedback above gives the number away after
  the first right answer. Leave it out if counting is part of the task.

This block gives feedback as the learner selects, unless you choose otherwise:
see [When the learner gets feedback](#when-the-learner-gets-feedback).

## Task 2: select a phrase, where one word is what matters

When the answer is a phrase, learners disagree about where it starts and ends.
Require the word that carries the answer and make the rest of the phrase
optional.

```olx:playground
<SimpleTextSelection id="sts_chalk" title="What did he write with?" mode="graded" maxAttempts="3"><![CDATA[
Frederick Douglass taught himself to write. What did he write with? Select the word, or the whole phrase.
---
During this time, my copy-book was the board ~~fence|fence~~, brick ~~wall|wall~~, and ~~pavement|pavement~~; my pen and ink was {a lump of} [chalk].
---
all: Yes. A lump of chalk stood in for pen and ink.
: Read the second half of the sentence again.
---
fence & wall & pavement: That is what he wrote on, not what he wrote with.
]]></SimpleTextSelection>
```

The learner can select "chalk", "lump of chalk" or "a lump of chalk", and all
three are fully right. Selecting only "lump" finds nothing.

**What you decide.**

- *The decoys.* "Fence", "wall" and "pavement" are the answers of a learner
  who read "write with" as "write on". Each has a name after the bar
  (`|fence`), and the fourth section of the source gives feedback by name.
  The learner who selects one is told what the mistake was, not only that
  there was one.
- *The fallback feedback.* A line that starts with a colon, with no condition,
  applies to any answer that no earlier line fits.
- *Attempts.* `mode="graded"` adds a Check button, and `maxAttempts="3"` limits
  its use. With feedback after every click, a learner could find a one-word
  answer by trying each word.

## Task 3: find the sentence that supports a claim

The learner reads a paragraph and selects the sentence that is the evidence.
Here one click has to select a whole sentence. The block does not find
sentences by itself: you cut the passage with `§`, and set
`pick="between-cuts"`. The `§` is not shown.

```olx:playground
<SimpleTextSelection id="sts_bread" title="Evidence in a narrative" pick="between-cuts" mode="graded"><![CDATA[
Douglass says that he turned the boys in the street into teachers. Select the sentence that shows what they got in return.
---
The plan which I adopted, and the one by which I was most successful, was that of making friends of all the little white boys whom I met in the street. § As many of these as I could, I converted into teachers. § With their kindly aid, obtained at different times and in different places, I finally succeeded in learning to read. § When I was sent of errands, I always took my book with me, and by going one part of my errand quickly, I found time to get a lesson before my return. § ~~I used also to carry bread with me, enough of which was always in the house, and to which I was always welcome; for I was much better off in this regard than many of the poor white children in our neighborhood.|house~~ § [This bread I used to bestow upon the hungry little urchins, who, in return, would give me that more valuable bread of knowledge.|trade]
---
all: Yes. Bread for lessons.
: Look for the sentence in which something changes hands.
---
house: This sentence says where the bread came from. Who received it?
trade: He calls the lessons "that more valuable bread of knowledge".
]]></SimpleTextSelection>
```

**Why it teaches.** The learner has to tell the sentence that mentions the
topic from the sentence that makes the point. The decoy here is the sentence
that first mentions bread.

**What you decide.**

- *Where to cut.* Cut at sentence ends for a task about sentences, or more
  finely for clauses and phrases. The end of a line is always a cut, so a
  passage typed one sentence per line needs no `§`.
- *Whole sentences or words.* If the question is about meaning, use sentences.
  With words as choices, a learner who understood the passage and missed one
  word of the sentence would get no credit for it.
- *Feedback for the right answer too.* The note for `trade` is shown when the
  learner has selected that sentence. Use it to say why the answer is right.

## Task 4: offer a few candidates

With `pick="bracketed"`, only the phrases you marked can be selected. The rest
of the passage is there to be read.

```olx:playground
<SimpleTextSelection id="sts_steps" title="Checking your own work" pick="bracketed" mode="graded"><![CDATA[
Franklin describes how he practised writing. Five phrases can be selected. Choose the step in which he finds out how well he has done.
---
With this view I took some of the papers, and, ~~making short hints of the sentiment in each sentence|hints~~, ~~laid them by a few days|wait~~, and then, without looking at the book, ~~try'd to compleat the papers again|rewrite~~, by expressing each hinted sentiment at length, and as fully as it had been expressed before, in any suitable words that should come to hand. Then I [compared my *Spectator* with the original|compare], discovered some of my faults, and ~~corrected them|correct~~.
---
all: Yes. The original is his answer key.
: Which step tells him whether his version is good?
---
hints & wait: This prepares the exercise. He has not written anything yet.
rewrite: This is the exercise itself. How does he learn whether it went well?
correct: He can only correct the faults once he has found them.
]]></SimpleTextSelection>
```

**Why choose this.** The candidates are visible, so this is a multiple-choice
question laid out inside the passage. It is easier than Task 3 and leaves less
to chance: the learner cannot lose credit on a boundary, and you can write
feedback for every wrong candidate, since there are only a few. It also
suits phrases that are not sentences and that would be awkward to cut out.

**The cost.** The learner no longer has to find the candidates. If finding
them is the skill you are teaching, make every word or sentence selectable.

Keep the number of candidates small. A learner who has to weigh fifteen
marked phrases is doing a different task from one who weighs five.

**Several right answers.** A problem with candidates can have more than one
required phrase. Then it gives partial credit: two of the three found, and
nothing wrong, scores two thirds. The passage is the opening of J. McK.
Cattell, "Mental Tests and Measurements", *Mind* 15 (1890), in the public
domain.

```olx:playground
<SimpleTextSelection id="sts_several" title="What would science gain?" pick="bracketed" mode="graded"><![CDATA[
In 1890 James McKeen Cattell proposed a series of "mental tests". Six phrases can be selected. Choose the three things he says the results would help **science** to discover.
---
Psychology cannot attain the certainty and exactness of the physical sciences, unless it rests on a foundation of experiment and measurement. A step in this direction could be made by applying a series of mental tests and measurements to a large number of individuals. The results would be of considerable scientific value in discovering [the constancy of mental processes], [their interdependence], and [their variation under different circumstances]. Individuals, besides, would find their tests interesting, and, perhaps, useful in regard to ~~training|training~~, ~~mode of life|life~~ or ~~indication of disease|disease~~.
---
all: Yes. Whether mental processes are constant, how they depend on one another, and how they vary.
found>0, errors=0: Right so far. He names three.
errors>0: At least one of these is a use he offers to the person tested, not to science.
---
training & life & disease: "Individuals, besides" begins a second list.
]]></SimpleTextSelection>
```

## Task 5: sort sentences into categories

Teachers have long had students mark a text in two colours: the claim in one,
the evidence in the other. With `categories`, the learner chooses a category
above the passage and then selects. Below the passage, "Your selections" lists
what is selected, and lets the learner move a selection to another category or
remove it.

```olx:playground
<SimpleTextSelection id="sts_sorted" title="Claim and example" categories="claim, example" pick="between-cuts" mode="graded"><![CDATA[
Mark the sentence that states Dewey's general **claim** about activity, and the sentence that gives a concrete **example**. Choose a category above the passage, then select.
---
[Mere activity does not constitute experience.|main:claim] § It is dispersive, centrifugal, dissipating. § {Experience as trying involves change, but change is meaningless transition unless it is consciously connected with the return wave of consequences which flow from it.} § {When an activity is continued into the undergoing of consequences, when the change made by action is reflected back into a change made in us, the mere flux is loaded with significance.} § We learn something. § [It is not experience when a child merely sticks his finger into a flame; it is experience when the movement is connected with the pain which he undergoes in consequence.|flame:example] § {Henceforth the sticking of the finger into flame means a burn.}
---
all: Yes. The child and the flame make the abstract claim visible.
found=1, errors=0: One of the two is right. Find the other.
errors>0: Something is in the wrong category, or is neither the claim nor the example.
---
main: The rest of the paragraph explains and illustrates this sentence.
]]></SimpleTextSelection>
```

**Why it teaches.** Finding a sentence and saying what it does in the argument
are two skills. A learner who selects the right sentence as the wrong thing
has shown one of them, and the feedback can say so.

**What you decide.**

- *The category of each required stretch.* `|main:claim` gives the sentence
  the name `main` and requires the category `claim`. `|:claim` requires the
  category without a name. Selected as an example, the sentence counts as an
  error.
- *What to leave open.* Three sentences here are optional: they restate the
  claim or continue the example, and a learner could defend marking them
  either way. Optional text is never an error, in any category.
- *How many categories.* Two or three. A selection has one category at a
  time; selecting it in another replaces the first.

A second example, with phrases in place of sentences, is in
TextSelectionGrader.

## Task 6: select a turn in a dialogue, or a paragraph

With `pick="block"`, one click selects a whole paragraph, heading, list item
or quotation. In a transcript typed with a blank line between turns, that is a
turn.

```olx:playground
<SimpleTextSelection id="sts_meno" title="Where does the boy go wrong?" pick="block" mode="graded"><![CDATA[
Socrates has drawn a square with sides of two feet. The boy answers four questions. Select the answer that is wrong.
---
**SOCRATES:** And how many are twice two feet? count and tell me.

**BOY:** Four, Socrates.

**SOCRATES:** And might there not be another square twice as large as this, and having like this the lines equal?

**BOY:** Yes.

**SOCRATES:** And of how many feet will that be?

~~**BOY:** Of eight feet.|eight~~

**SOCRATES:** And now try and tell me the length of the line which forms the side of that double square: this is two feet—what will that be?

[**BOY:** Clearly, Socrates, it will be double.|double]
---
all: Yes. A side twice as long gives a square four times as large.
: Work out each answer yourself. Which one does not hold?
---
eight: Twice four is eight, so this answer is right. The mistake comes later.
double: Doubling the side gives sixteen square feet, not eight.
]]></SimpleTextSelection>
```

**Why it teaches.** Professional training uses the same form with a work
record in place of a dialogue: a case note, a lab report, a lesson transcript.
The skill is noticing which entry matters.

**What you decide.** Bracket the whole turn, speaker included. A bracket
around part of a paragraph is refused when one click selects all of it, because
the learner would be selecting required text and wrong text together.

## Task 7: a longer case, with a claim and its evidence

An account of a case reports events and a conclusion drawn from them. Here
the learner marks the conclusion as the claim, and the sentences that give
evidence for it.

The passage is condensed from Allan Nairn and Associates, *The Reign of ETS:
The Corporation That Makes Up Minds* (The Ralph Nader Report on the
Educational Testing Service), 1980. Each "…" marks an omission.

```olx:playground
<SimpleTextSelection id="sts_condensed" title="A claim about a cause" categories="claim, evidence" pick="between-cuts" mode="graded"><![CDATA[
Sam had an eye disease, and needed a test score to apply to law school. Mark the sentence that states the **claim** about the cause of his injury, and the two sentences that give **evidence** bearing on the cause.
---
[He also understood his doctor's reminder that the intense visual concentration involved in taking the LSAT would elongate his eyeball for extended periods.|warning:evidence] § … § Sam called ETS and explained that, due to his eye disorder, he had to pause to rest his eyes after each passage he read using his magnifying glass. § {He told of the danger he faced if he failed to rest, mentioned the warning of his physician, and asked to have his time on the test extended.} § … § Sam Harrison lost his appeal to the authorities at ETS. § Though informed about the prospect of injury, they would not yield to ensure the safety of his eyesight. § … § He decided to take the LSAT. § … § [Later that week, Sam started to suffer incidents of “simple vision loss”; all of a sudden, everything would go black.|timing:evidence] § … § {Sam had suffered a retinal tear and two retinal detachments.} § … § [Both Sam and his physician attributed the injury to the prolonged elongation of the eyeball caused by his taking the LSAT within the prescribed time limit.|cause:claim] § {Sam explained what happened to his retina with a graphic analogy, “It's like taking a piece of paper and it gets wet and just gives there, the retina gave and broke.”} § … § Later that spring, when his scores came back and law school admissions officers told him that the scores ruled him out of consideration, Sam wrote to ETS, asking that they invalidate the results of his test. § {He enclosed a statement from his ophthalmologist who reported that Sam had suffered “superior temporal retinal tear and local retinal detachment.”|statement} § Sam received no response from ETS.
---
all: Yes. The claim, the warning given before the test, and the time at which the symptoms began.
found>0, errors=0: Right so far. You need one claim and two pieces of evidence.
errors>0: Something is in the wrong category, or is neither the claim nor evidence for it.
---
cause: "Attributed" marks the claim, and the sentence names who makes it.
statement: This reports the injury. It is optional here, since the question was about the cause.
]]></SimpleTextSelection>
```

**Why it teaches.** The learner has to separate the sentence that draws a
conclusion from the sentences that report events, and then decide which of
the events bear on that conclusion. In the surveys this is coding a text into
claim and evidence.

**What you decide.**

- *How much to require.* The key requires the claim and two sentences of
  evidence. Four more sentences are optional, because a learner could
  reasonably count them as evidence. The rest is narrative, and wrong if
  marked.
- *A note on an optional sentence.* The ophthalmologist's statement has the
  ID `statement`. A learner who marks it loses nothing, and is told why it
  was not required.

**Condensing a passage.** Instructors often shorten a text this way. Put each
"…" between two cuts, as here. A stretch with no words in it is shown but is
not a choice: the learner cannot select an ellipsis, and it never counts as
an error. The same holds with `pick="block"` for a paragraph that is only
"…". With the default, where one click selects a word, nothing is needed:
punctuation is never selectable.

## Task 8: find the main claim

The learner selects the sentence that states the thesis of a passage. In the
surveys this is the "main idea" task, and at a higher level the task of
selecting the sentence that performs a given function in an argument.

The passage is from Allan Nairn and Associates, *The Reign of ETS: The
Corporation That Makes Up Minds* (The Ralph Nader Report on the Educational
Testing Service), 1980, a report on the company that makes the SAT.

```olx:playground
<SimpleTextSelection id="sts_main_claim" title="The main claim" pick="between-cuts" mode="graded"><![CDATA[
Select the sentence that states the main claim of this passage.
---
But in the world of psychometrics, the academic fraternity spawned by the creators of ETS-style aptitude testing, the manner in which ETS presents its tests to consumers is the height of intellectual respectability. § One reviewer in the Mental Measurement Yearbook has called the SAT “highly perfected—possibly reaching the pinnacle of the current state of the art in psychometrics.” § [In the outside world, however, where the psychometrician's claims are taken at face value and used to shape people's minds and lives, ETS' claims about its aptitude tests can perhaps best be described as a specialized variety of fraud.|claim] § {The ETS consumer is a victim of a false representation of a product.}
---
all: Yes. The first two sentences give the view inside the profession. "However" introduces the authors' own claim.
: Two sentences report how others regard the tests. Which sentence says what the authors themselves hold?
]]></SimpleTextSelection>
```

**Why it teaches.** The main claim is often not the first sentence. Here two
sentences report a view before the authors state their own, and the learner
has to follow that turn.

**What you decide.**

- *One answer or several.* The last sentence restates the claim in other
  words. It is optional, so a learner who selects both sentences is right,
  and so is one who selects only the first.
- *The prompt.* The same prompt works on any argumentative text. It asks
  what the text says, and leaves the learner's view of it to the discussion.

**More examples.** Three tabs set the same kind of task on other texts about
measuring the mind:

- *SimpleTextSelectionWolff*: Christian Wolff, *Psychologia empirica* (1732),
  the note in which the word psychometry first appears. The English is a
  working translation prepared for this project, not a published one.
- *SimpleTextSelectionKant*: Immanuel Kant, *Metaphysical Foundations of
  Natural Science* (1786), Preface, in the translation of E. Belfort Bax
  (1883). The learner marks the claim and its reasons, as in Task 5.
- *SimpleTextSelectionValidity*: Lee J. Cronbach and Paul E. Meehl,
  "Construct validity in psychological tests", *Psychological Bulletin* 52
  (1955).

## One passage, four tasks

The same text can carry very different tasks. What changes is what one click
selects, and what you ask for. Below, one passage is used four times.

The passage is a complete section of chapter 1 of Lewis M. Terman, *The
Measurement of Intelligence* (1916). Terman was a professor of education at
Stanford University, and this is the book in which he published the Stanford
revision of the Binet-Simon scale, the Stanford-Binet, with the intelligence
quotient (IQ) as its score. He was later president of the American
Psychological Association, and he was a prominent advocate of eugenics.
Revised editions of his test are still in use.

The book is in the public domain. "Moron", "defective" and "feeble-minded"
are the source's technical terms of 1916.

**1. A paragraph** (`pick="block"`). The task is to find where in a text
something is done. The whole paragraph is bracketed.

```olx:playground
<SimpleTextSelection id="sts_terman_block" title="Which paragraph looks ahead?" pick="block" mode="graded"><![CDATA[
One click selects a paragraph. Select the paragraph in which the author makes a prediction and a recommendation.
---
## INTELLIGENCE TESTS OF THE FEEBLE-MINDED

Thus far intelligence tests have found their chief application in the identification and grading of the feeble-minded. Their value for this purpose is twofold. In the first place, it is necessary to ascertain the degree of defect before it is possible to decide intelligently upon either the content or the method of instruction suited to the training of the backward child. In the second place, intelligence tests are rapidly extending our conception of “feeble-mindedness” to include milder degrees of defect than have generally been associated with this term. The earlier methods of diagnosis caused a majority of the higher grade defectives to be overlooked. Previous to the development of psychological methods the low-grade moron was about as high a type of defective as most physicians or even psychologists were able to identify as feeble-minded.

Wherever intelligence tests have been made in any considerable number in the schools, they have shown that not far from 2 per cent of the children enrolled have a grade of intelligence which, however long they live, will never develop beyond the level which is normal to the average child of 11 or 12 years. The large majority of these belong to the moron grade; that is, their mental development will stop somewhere between the 7-year and 12-year level of intelligence, more often between 9 and 12.

~~The more we learn about such children, the clearer it becomes that they must be looked upon as real defectives. They may be able to drag along to the fourth, fifth, or sixth grades, but even by the age of 16 or 18 years they are never able to cope successfully with the more abstract and difficult parts of the common-school course of study. They may master a certain amount of rote learning, such as that involved in reading and in the manipulation of number combinations but they cannot be taught to meet new conditions effectively or to think, reason, and judge as normal persons do.|describes~~

[It is safe to predict that in the near future intelligence tests will bring tens of thousands of these high-grade defectives under the surveillance and protection of society. This will ultimately result in curtailing the reproduction of feeble-mindedness and in the elimination of an enormous amount of crime, pauperism, and industrial inefficiency. It is hardly necessary to emphasize that the high-grade cases, of the type now so frequently overlooked, are precisely the ones whose guardianship it is most important for the State to assume.|ahead]
---
all: Yes. The first three paragraphs are about the tests and the children. The last looks ahead.
: Three paragraphs describe. One says what will happen and what should be done.
---
describes: This paragraph describes what the children can and cannot learn.
]]></SimpleTextSelection>
```

**2. Sentences, in three categories** (`pick="between-cuts"`,
`categories`). This is coding a text into analytic categories. The passage is
cut at every sentence. Four sentences are required, each in its category.
Most of the others are optional, since a learner could defend them as
findings.

```olx:playground
<SimpleTextSelection id="sts_terman_sorted" title="Finding, prediction, recommendation" categories="finding, prediction, recommendation" pick="between-cuts" mode="graded"><![CDATA[
One click selects a sentence. Mark the sentence that reports what the tests have shown as a **finding**, the two sentences that make a **prediction**, and the sentence that makes a **recommendation**.
---
## INTELLIGENCE TESTS OF THE FEEBLE-MINDED

Thus far intelligence tests have found their chief application in the identification and grading of the feeble-minded. § Their value for this purpose is twofold. § {In the first place, it is necessary to ascertain the degree of defect before it is possible to decide intelligently upon either the content or the method of instruction suited to the training of the backward child.} § {In the second place, intelligence tests are rapidly extending our conception of “feeble-mindedness” to include milder degrees of defect than have generally been associated with this term.} § {The earlier methods of diagnosis caused a majority of the higher grade defectives to be overlooked.} § {Previous to the development of psychological methods the low-grade moron was about as high a type of defective as most physicians or even psychologists were able to identify as feeble-minded.}

[Wherever intelligence tests have been made in any considerable number in the schools, they have shown that not far from 2 per cent of the children enrolled have a grade of intelligence which, however long they live, will never develop beyond the level which is normal to the average child of 11 or 12 years.|shown:finding] § {The large majority of these belong to the moron grade; that is, their mental development will stop somewhere between the 7-year and 12-year level of intelligence, more often between 9 and 12.}

{The more we learn about such children, the clearer it becomes that they must be looked upon as real defectives.} § {They may be able to drag along to the fourth, fifth, or sixth grades, but even by the age of 16 or 18 years they are never able to cope successfully with the more abstract and difficult parts of the common-school course of study.} § {They may master a certain amount of rote learning, such as that involved in reading and in the manipulation of number combinations but they cannot be taught to meet new conditions effectively or to think, reason, and judge as normal persons do.}

[It is safe to predict that in the near future intelligence tests will bring tens of thousands of these high-grade defectives under the surveillance and protection of society.|society:prediction] § [This will ultimately result in curtailing the reproduction of feeble-mindedness and in the elimination of an enormous amount of crime, pauperism, and industrial inefficiency.|result:prediction] § [It is hardly necessary to emphasize that the high-grade cases, of the type now so frequently overlooked, are precisely the ones whose guardianship it is most important for the State to assume.|state:recommendation]
---
all: Yes. One finding, two predictions and a recommendation, in that order.
found>0, errors=0: Right so far. You need one finding, two predictions and one recommendation.
errors>0: Something is in the wrong category, or is none of the three.
---
shown: "They have shown" marks this as a result.
state: "It is most important for the State to assume" says what ought to be done.
]]></SimpleTextSelection>
```

**3. A phrase that answers a question** (`pick="bracketed"`). This is
locating information. The candidates are the phrases in the passage that give
a number, so the learner has to read each in its sentence.

```olx:playground
<SimpleTextSelection id="sts_terman_locate" title="What proportion?" pick="bracketed" mode="graded"><![CDATA[
Seven phrases can be selected. Which one says what proportion of the children enrolled in schools the tests place in this group?
---
## INTELLIGENCE TESTS OF THE FEEBLE-MINDED

Thus far intelligence tests have found their chief application in the identification and grading of the feeble-minded. Their value for this purpose is twofold. In the first place, it is necessary to ascertain the degree of defect before it is possible to decide intelligently upon either the content or the method of instruction suited to the training of the backward child. In the second place, intelligence tests are rapidly extending our conception of “feeble-mindedness” to include milder degrees of defect than have generally been associated with this term. The earlier methods of diagnosis caused a majority of the higher grade defectives to be overlooked. Previous to the development of psychological methods the low-grade moron was about as high a type of defective as most physicians or even psychologists were able to identify as feeble-minded.

Wherever intelligence tests have been made in any considerable number in the schools, they have shown that [not far from 2 per cent|proportion] of the children enrolled have a grade of intelligence which, however long they live, will never develop beyond the level which is normal to the average child of ~~11 or 12 years|age1~~. The large majority of these belong to the moron grade; that is, their mental development will stop somewhere ~~between the 7-year and 12-year level|age2~~ of intelligence, more often ~~between 9 and 12|age3~~.

The more we learn about such children, the clearer it becomes that they must be looked upon as real defectives. They may be able to drag along to the ~~fourth, fifth, or sixth grades|grades~~, but even by the age of ~~16 or 18 years|age4~~ they are never able to cope successfully with the more abstract and difficult parts of the common-school course of study. They may master a certain amount of rote learning, such as that involved in reading and in the manipulation of number combinations but they cannot be taught to meet new conditions effectively or to think, reason, and judge as normal persons do.

It is safe to predict that in the near future intelligence tests will bring ~~tens of thousands|number~~ of these high-grade defectives under the surveillance and protection of society. This will ultimately result in curtailing the reproduction of feeble-mindedness and in the elimination of an enormous amount of crime, pauperism, and industrial inefficiency. It is hardly necessary to emphasize that the high-grade cases, of the type now so frequently overlooked, are precisely the ones whose guardianship it is most important for the State to assume.
---
all: Yes.
: Look for a share of all the children enrolled.
---
age1 & age2 & age3 & age4: This is an age or a mental level, not a proportion of the children.
grades: These are school grades.
number: This is a number of people, not a proportion of the children enrolled.
]]></SimpleTextSelection>
```

**4. No right answer** (TextSelectionCountGrader). The passage has no
brackets at all. Any two sentences are accepted. What the class chose is then
the start of a discussion.

```olx:playground
<CapaProblem id="sts_terman_important" title="Most important">
  <TextSelectionCountGrader min="2" max="2">
    <TextSelectionInput id="sts_terman_important_input" pick="between-cuts"><![CDATA[
One click selects a sentence. Select the two sentences you consider most important.
---
## INTELLIGENCE TESTS OF THE FEEBLE-MINDED

Thus far intelligence tests have found their chief application in the identification and grading of the feeble-minded. § Their value for this purpose is twofold. § In the first place, it is necessary to ascertain the degree of defect before it is possible to decide intelligently upon either the content or the method of instruction suited to the training of the backward child. § In the second place, intelligence tests are rapidly extending our conception of “feeble-mindedness” to include milder degrees of defect than have generally been associated with this term. § The earlier methods of diagnosis caused a majority of the higher grade defectives to be overlooked. § Previous to the development of psychological methods the low-grade moron was about as high a type of defective as most physicians or even psychologists were able to identify as feeble-minded.

Wherever intelligence tests have been made in any considerable number in the schools, they have shown that not far from 2 per cent of the children enrolled have a grade of intelligence which, however long they live, will never develop beyond the level which is normal to the average child of 11 or 12 years. § The large majority of these belong to the moron grade; that is, their mental development will stop somewhere between the 7-year and 12-year level of intelligence, more often between 9 and 12.

The more we learn about such children, the clearer it becomes that they must be looked upon as real defectives. § They may be able to drag along to the fourth, fifth, or sixth grades, but even by the age of 16 or 18 years they are never able to cope successfully with the more abstract and difficult parts of the common-school course of study. § They may master a certain amount of rote learning, such as that involved in reading and in the manipulation of number combinations but they cannot be taught to meet new conditions effectively or to think, reason, and judge as normal persons do.

It is safe to predict that in the near future intelligence tests will bring tens of thousands of these high-grade defectives under the surveillance and protection of society. § This will ultimately result in curtailing the reproduction of feeble-mindedness and in the elimination of an enormous amount of crime, pauperism, and industrial inefficiency. § It is hardly necessary to emphasize that the high-grade cases, of the type now so frequently overlooked, are precisely the ones whose guardianship it is most important for the State to assume.
]]></TextSelectionInput>
  </TextSelectionCountGrader>
</CapaProblem>
```

Each of the four is a complete source of its own: the passage is repeated,
with the cuts and brackets that its task needs. At this length, sentences and
paragraphs remain easy to select. With every word selectable, the passage
would have some four hundred choices, which is slow to go through with a
keyboard.

## When the learner gets feedback

The `mode` attribute sets this for the whole problem.

| `mode` | The learner | Use it when |
|---|---|---|
| `immediate` (default) | Sees feedback after every click. There is no Check button, and a wrong answer is not marked with a cross while the learner is still selecting. | Practice on a new skill, where a quick correction helps and guessing does no harm. |
| `graded` | Selects, then presses Check. | The answer should be thought through first, or it counts. Add `maxAttempts` to limit tries. |
| `selfcheck` | As `graded`, and can press Show Answer at any time. | Low stakes. The learner compares their own reading with yours. |

```olx:playground
<SimpleTextSelection id="sts_james" title="What follows for the teacher?" pick="between-cuts" mode="selfcheck"><![CDATA[
Select the sentence in which William James draws a conclusion for teachers. Check your answer, or look at his.
---
So far as we are thus mere bundles of habit, we are stereotyped creatures, imitators and copiers of our past selves. § [And since this, under any circumstances, is what we always tend to become, it follows first of all that the teacher's prime concern should be to ingrain into the pupil that assortment of habits that shall be most useful to him throughout life.] § {Education is for behavior, and habits are the stuff of which behavior consists.}
---
all: Yes. "It follows" marks the conclusion.
: Look for the sentence that says what somebody should do.
]]></SimpleTextSelection>
```

When the answer is shown, the required text is underlined, optional text is
labelled "also fine", and decoys are labelled "not this".

With `immediate`, a short passage with one-word choices can be solved by
clicking through it. Use `graded` once the learner should commit to an answer.

For "a few tries, then the answer", combine `mode="graded"` with
`maxAttempts="2"` and `showAnswer="closed"`. These attributes, and the others
that control attempts and the answer, are those of CapaProblem.

## How the answer is scored

- A required stretch is **found** when all of it is selected, and in the right
  category if you named one. Part of a required phrase is neither right nor
  wrong.
- Each wrong choice selected is one **error**: text outside the key, a decoy,
  or required text in the wrong category.
- Optional text does not count either way.

The score is (found − errors) ÷ (number of required stretches), and never
below zero. So in Task 1, three verbs and one wrong word score 2 of 5.

Wrong selections cost something for a reason. If they were free, selecting the
whole passage would earn full marks. The price here is one right answer per
wrong one. To make it gentler, to make the problem all-or-nothing, or to add
an explanation shown with the answer, write the problem out with
TextSelectionGrader.

If the learner has selected nothing, the problem is unanswered, not wrong.

## What it does not do

- It does not find sentences. Cut them with `§`, or type one per line.
- The learner cannot drag out a stretch of their own choosing; they select
  from the choices you defined. A mouse drag selects a range of choices.
- Nothing smaller than a word can be selected: no letters, syllables or
  punctuation marks.
- A selection has one category. The same text cannot be both *claim* and
  *evidence*.
- The learner cannot type a reason or a correction for a selection. Put a
  TextArea after the problem for that.
- One answer cannot depend on another, as in "the evidence counts only if the
  claim is right".
- It cannot require that every choice gets a category.
- There is no report of what a whole class selected.
- Tables and program code cannot be passages.
- It cannot grade a text the learner wrote. TextSelectionInput can collect a
  selection from one.

## The examples, by task

Each example on this page is also a tab at the top, where it can be opened
alone. More examples of a task can be added as further files without changing
this page.

| Task | In the surveys | Example | `pick` |
|---|---|---|---|
| 1. Every word of a kind | Part of speech | SimpleTextSelection | word |
| 2. A phrase with one required word | Locate an answer | SimpleTextSelectionPhrase | word |
| 3. The sentence that is evidence | Cite evidence | SimpleTextSelectionCuts | `between-cuts` |
| 4. A few candidates | Hot text with marked options | SimpleTextSelectionBracketed | `bracketed` |
| 4. A few candidates, several right | Locate information | SimpleTextSelectionBracketedSeveral | `bracketed` |
| 5. Categories | Code into claim and example | SimpleTextSelectionCategories | `between-cuts` |
| 6. A turn in a dialogue | Recognise what matters in a record | SimpleTextSelectionTranscript | `block` |
| 7. A condensed case | Code into claim and evidence | SimpleTextSelectionCondensed | `between-cuts` |
| 8. The main claim | Main idea, thesis | SimpleTextSelectionMainClaim | `between-cuts` |
| 8. The author's position | Sentence function | SimpleTextSelectionWolff | `between-cuts` |
| 8. Claim and reasons | Code into claim and reason | SimpleTextSelectionKant | `between-cuts` |
| 8. Locating a statement | Locate information | SimpleTextSelectionValidity | `between-cuts` |
| One passage: the paragraph | Function of a part of the text | SimpleTextSelectionTermanBlock | `block` |
| One passage: three categories | Code into analytic categories | SimpleTextSelectionTermanSorted | `between-cuts` |
| One passage: a phrase | Locate information | SimpleTextSelectionTermanLocate | `bracketed` |
| One passage: no right answer | Class poll: most important | TextSelectionCountGraderTerman, under TextSelectionCountGrader | `between-cuts` |
| Self-check | Sentence function | SimpleTextSelectionSelfcheck | `between-cuts` |
| Right-to-left text (Hebrew, Arabic) | Locate an answer | SimpleTextSelectionRTL | word |

The right-to-left example quotes the Mishnah (Avot 4:1) and a line of
al-Mutanabbi, both as given on Wikisource.

---

# Reference

## Source format

Up to four sections, separated by lines of `---`:

```
prompt
---
passage
---
scoring rules          (optional)
---
properties by ID       (optional)
```

Put the source in CDATA, as in the examples, or in a file:
`<SimpleTextSelection src="verbs.textSelectionpeg" />`.

### Prompt

Markdown, shown above the passage.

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

### Key

| Source | Role |
|---|---|
| `[text]` | Required |
| `{text}` | Optional: no credit, no penalty |
| `~~text~~` | Decoy: tempting and wrong |
| no brackets | Wrong if selected |

After a bar, a marked stretch can have an ID, a category, or both. Names are
letters, digits, `_` and `-`. An ID is used once in a passage, and a category
has to be listed in `categories`.

| Source | Meaning |
|---|---|
| `[asks\|verb]` | The ID `verb`, for feedback, and to keep answers when the text changes |
| `[The sky is blue.\|:claim]` | Has to be selected as `claim` to count |
| `[The sky is blue.\|c1:claim]` | Both |

Brackets go around whole words. Punctuation needs no brackets, and cannot be
an answer.

### Cuts

`§` cuts the text for `pick="between-cuts"`:
`I § went § [to school|:pp]`. It is never displayed. The end of a line is a
cut too. With any other `pick`, a `§` has no effect and gives a warning.

### Where notations meet

- `[text](url)` is always a link. For a required phrase before a parenthesis,
  write `[text] (aside)` or `[text]\(aside)`.
- `[[text](url)]` is a required link. Otherwise, brackets cannot be nested:
  mark neighbouring parts separately, as in `{the} [dog]`.
- Brackets close in the paragraph, heading or list item they open in.
- A backslash makes any punctuation literal: `\[`, `\|`, `\§`.

### Links and images

The text of a link is selected like any other. While the passage can be marked, the arrow
after it opens the link; in a read-only passage, the link itself does. Only web, mail and
relative addresses become links.

| Image address | Loaded from |
|---|---|
| `http://…`, `https://…` | That address |
| `//logo.png` | The platform's own files: `/logo.png` |
| `figures/tide.png`, `/figures/tide.png` | The content root: `/content/figures/tide.png` |

An image path is never relative to the file the passage is in, be it the OLX
file or a `.textSelectionpeg` file: write it from the content root. `../` is
not resolved, and other schemes, such as `data:`, do not work.

The address of a link is used as written. A relative one is resolved by the
browser against the address of the page that shows the passage, so it points
to different places on different pages. Write the full address.

### Scoring rules

`condition: feedback`, one per line. The first that holds is shown. If none
holds, the learner sees a count instead: "1 of 2 found, 1 incorrect".

- `all`: everything required is found, and there are no errors
- `found`, `errors`: compared with `>`, `<`, `>=`, `<=` or `=`. Combine with
  commas: `found>0, errors=0: Keep going.`
- nothing before the colon: any other answer. Put it last; a rule after it is
  never used.

These rules choose the feedback. They do not change the score.

### Properties by ID

`id: feedback`, a note on the text with that ID, shown after the feedback from
the scoring rules. For required text it is shown when all of it is selected,
in its category if it has one. For a decoy or optional text, it is shown when
any part is selected. `a & b: feedback` is shown when either qualifies.

## Attributes

- `mode`: `immediate` (default), `graded` or `selfcheck`. See
  [When the learner gets feedback](#when-the-learner-gets-feedback).
- `pick`: what one click selects.
  - `piece` (default): a word
  - `between-cuts`: a stretch between cuts
  - `block`: a paragraph, heading, list item or quotation
  - `bracketed`: only what you put in brackets
- `categories`: names separated by commas. The first is active at the start.
- `src`: a file with the source, in place of inline text.
- `readonly`: show the selection without letting the learner change it.
- `title`, `maxAttempts`, `showAnswer`, `answerReveal`, `lockInput`,
  `submitLabel`: as in CapaProblem.

`target` is not accepted: the text of another block has no key to grade
against. To select from it, use TextSelectionInput.

## Authoring errors

A mistake in the source stops the block from loading, and the message names
the line. A learner never sees a passage with a broken key. The common ones:

- A bracket that is not closed in its paragraph, or brackets inside brackets.
- A bracket or `§` in the middle of a word.
- Required text that one click selects together with wrong text. This happens
  with `pick="block"` or `pick="between-cuts"` when the bracket covers only
  part of the paragraph or stretch. Bracket all of it, or cut around it.
- Two required stretches of different categories in one choice.
- A category in the passage that is not in `categories`, an ID used twice, or
  feedback for an ID that is not in the passage.
- `pick="bracketed"` with nothing in brackets.

## Generated structure

A SimpleTextSelection with the ID `verbs` becomes three blocks: `verbs_problem`
(CapaProblem), `verbs_grader` (TextSelectionGrader) and `verbs_input`
(TextSelectionInput). To use the selection elsewhere, refer to the input:
`@verbs_input.selectedSegments`.

## Related blocks

- **TextSelectionInput**: the passage alone, to collect a selection, also from
  the learner's own text. How selecting works with mouse, touch and keyboard
  is described there.
- **TextSelectionGrader**: to compose a problem by hand and choose the scoring
- **TextSelectionCountGrader**: to check only how many were selected
