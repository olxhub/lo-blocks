// packages/shared/lib/player/useGraderAnswer.test.ts
import { describe, expect, it } from 'vitest';
import { findGrader } from './useGraderAnswer';
import { TEST_NS, mockRuntime } from '../test-utils';

const runtime = mockRuntime({ ns: TEST_NS });

const node = (id: string, loBlock: object, attributes: object = {}): any => ({
  olxJson: { id, attributes },
  stateKey: `${TEST_NS}/${id}`,
  loBlock,
  renderedKids: {},
});

function adopt(parent: any, kid: any) {
  parent.renderedKids[kid.olxJson.id] = kid;
  kid.parent = parent;
}

/** A root holding an input whose target= names a text block, as TextSelectionInput's does. */
function inputReadingAnotherBlock() {
  const root = node('root', {});
  const input = node('input', { isInput: true }, { target: 'essay' });
  adopt(root, node('essay', {}));
  const props: any = { id: 'input', target: 'essay', nodeInfo: input, runtime };
  return { root, input, props };
}

describe('findGrader', () => {
  it('is null for an ungraded input whose target is not a grader', () => {
    const { root, input, props } = inputReadingAnotherBlock();
    adopt(root, input);
    expect(findGrader(props)).toBeNull();
  });

  it('finds the parent grader of an input whose target is not a grader', () => {
    const { root, input, props } = inputReadingAnotherBlock();
    const grader = node('grader', { isGrader: true });
    adopt(root, grader);
    adopt(grader, input);
    expect(findGrader(props)).toBe(`${TEST_NS}/grader`);
  });

  it('finds a sibling grader that targets the input', () => {
    const { root, input, props } = inputReadingAnotherBlock();
    adopt(root, input);
    adopt(root, node('grader', { isGrader: true }, { target: ['input'] }));
    expect(findGrader(props)).toBe(`${TEST_NS}/grader`);
  });

  it('prefers the grader that targets the input to its parent grader', () => {
    const { root, input, props } = inputReadingAnotherBlock();
    const parent = node('parent', { isGrader: true });
    adopt(root, parent);
    adopt(parent, input);
    adopt(root, node('sibling', { isGrader: true }, { target: ['input'] }));
    expect(findGrader(props)).toBe(`${TEST_NS}/sibling`);
  });
});
