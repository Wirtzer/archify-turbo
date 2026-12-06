import { test } from 'node:test';
import assert from 'node:assert/strict';

import { validateSchema } from '../archify/renderers/shared/validator.mjs';
import { importMermaidWorkflow } from '../archify/renderers/workflow/import-mermaid.mjs';
import { compileWorkflow } from '../archify/renderers/workflow/workflow-compiler.mjs';

const handoff = `flowchart LR
  %% Put the return first to exercise graph-based feedback detection.
  subgraph staff["Staff"]
    start["New order"]
    send-order["Send order"]
  end
  subgraph ops["Operations & Support"]
    review["Review"]
    retry["Fix order"]
  end
  retry -->|Resubmit| review
  start-->review-->|Approved|send-order
  review -->|Changes| retry`;

test('LR imports named lanes, handoffs, branch labels, and a feedback edge through native rendering', () => {
  const options = { title: 'Order handoff', output: 'order/handoff.html', quality: 'showcase' };
  const workflow = importMermaidWorkflow(handoff, options);
  assert.deepEqual(importMermaidWorkflow(handoff, options), workflow);
  assert.equal(workflow.schema_version, 2);
  assert.equal(workflow.diagram_type, 'workflow');
  assert.deepEqual(workflow.meta, {
    title: 'Order handoff', output: 'order/handoff.html', quality_profile: 'showcase',
  });
  assert.deepEqual(workflow.lanes, [
    { id: 'staff', label: 'Staff' },
    { id: 'ops', label: 'Operations & Support' },
  ]);
  assert.deepEqual(workflow.nodes.map(({ id, label, lane, col }) => [id, label, lane, col]), [
    ['start', 'New order', 'staff', 0],
    ['send-order', 'Send order', 'staff', 2],
    ['review', 'Review', 'ops', 1],
    ['retry', 'Fix order', 'ops', 2],
  ]);
  assert.deepEqual(workflow.edges.map(({ from, to, label }) => [from, to, label]), [
    ['retry', 'review', 'Resubmit'],
    ['start', 'review', undefined],
    ['review', 'send-order', 'Approved'],
    ['review', 'retry', 'Changes'],
  ]);

  validateSchema('workflow', workflow);
  const compiled = compileWorkflow({ workflow, qualityProfile: 'showcase' });
  assert.equal(compiled.ok, true, compiled.error);
  assert.deepEqual(compiled.receipt.labels.map(({ label }) => label).sort(),
    ['Approved', 'Changes', 'Resubmit']);
  const feedback = compiled.receipt.edges.find(({ from, to }) => from === 'retry' && to === 'review');
  assert.ok(feedback?.points.length >= 2);
});

test('LR ranks parallel same-lane steps separately and advances their join', () => {
  const workflow = importMermaidWorkflow(`flowchart LR;
    begin["Begin"];
    first["First"];
    second["Second"];
    finish["Finish"];
    begin --> second --> finish;
    begin --> first --> finish;`);
  assert.deepEqual(workflow.lanes, [{ id: 'workflow', label: 'Workflow' }]);
  assert.deepEqual(workflow.nodes.map(({ id, col }) => [id, col]), [
    ['begin', 0], ['first', 1], ['second', 2], ['finish', 3],
  ]);
  assert.equal(workflow.edges.filter(({ to }) => to === 'finish').length, 2);
});

for (const header of ['flowchart TB', 'graph TD']) {
  test(`${header} emits a single-column chain in edge order and renders a vertical stack`, () => {
    const workflow = importMermaidWorkflow(`${header}
      subgraph studio["Studio"]
        lock["Lock studio"]
        collect["Collect brushes"]
        rinse["Rinse brushes"]
      end
      rinse --> lock
      collect -->|Next| rinse`);
    assert.deepEqual(workflow.meta, {
      title: 'Workflow', output: 'diagram.html', quality_profile: 'showcase',
    });
    assert.deepEqual(workflow.nodes.map(({ id, lane, col }) => [id, lane, col]), [
      ['collect', 'studio', 0], ['rinse', 'studio', 0], ['lock', 'studio', 0],
    ]);
    validateSchema('workflow', workflow);
    const compiled = compileWorkflow({ workflow, qualityProfile: 'showcase' });
    assert.equal(compiled.ok, true, compiled.error);
    const byId = new Map(compiled.receipt.nodes.map(node => [node.id, node]));
    const [collect, rinse, lock] = ['collect', 'rinse', 'lock'].map(id => byId.get(id));
    const centerX = node => node.x + node.width / 2;
    assert.equal(centerX(collect), centerX(rinse));
    assert.equal(centerX(rinse), centerX(lock));
    assert.ok(collect.y < rinse.y && rinse.y < lock.y);
  });
}

const declarations = 'a["Start"]\nb["Finish"]';
const invalid = [
  ['an unsupported diagram type', 'sequenceDiagram\nA->>B: Message', /line 1.*Start with flowchart/],
  ['an executable directive', '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR', /line 1.*directives/],
  ['an undefined endpoint', `flowchart LR\n${declarations}\na --> missing`, /line 4.*"missing".*declared/],
  ['node definitions in edge expressions', 'flowchart LR\na["Start"] --> b["Finish"]', /line 2.*declarations/],
  ['a declaration after edges', `flowchart LR\n${declarations}\na --> b\nc["Too late"]`, /line 5.*before edges/],
  ['HTML in node labels', 'flowchart LR\na["Hello<br>there"]', /line 2.*plain-text label/],
  ['HTML in edge labels', `flowchart LR\n${declarations}\na -->|<b>Choose</b>| b`, /line 4.*plain-text label/],
  ['encoded markup in labels', 'flowchart LR\na["&#60;example&#62;"]', /line 2.*plain-text label/],
  ['click directives', `flowchart LR\n${declarations}\nclick a "https://example.com"`, /line 4.*declarations/],
  ['style directives', `flowchart LR\n${declarations}\nclassDef work fill:red`, /line 4.*declarations/],
  ['nesting', 'flowchart LR\nsubgraph outer["Outer"]\nsubgraph inner["Inner"]', /line 3.*Nested/],
  ['an edge inside a subgraph', `flowchart LR\nsubgraph pair["Pair"]\n${declarations}\na --> b\nend`, /line 5.*standalone/],
  ['an unclosed subgraph', 'flowchart LR\nsubgraph lane["Lane"]\na["Start"]', /line 2.*Close subgraph/],
  ['a self-loop', 'flowchart LR\na["Start"]\na --> a', /line 3.*Self-loop/],
  ['a vertical branch', `flowchart TB\n${declarations}\nc["Other"]\na --> b\na --> c`, /one lane and a single directed chain/],
  ['a vertical cycle with a disconnected step', `flowchart TD\n${declarations}\nc["Other"]\na --> b\nb --> a`, /single directed chain/],
];

for (const [description, source, error] of invalid) {
  test(`rejects ${description}`, () => {
    assert.throws(() => importMermaidWorkflow(source), error);
  });
}

test('rejects horizontal placement beyond the workflow column range', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const source = ['flowchart LR', ...ids.map(id => `${id}["${id}"]`), ids.join(' --> ')].join('\n');
  assert.throws(() => importMermaidWorkflow(source), /line 8.*"g".*columns 0\.\.5/);
});
