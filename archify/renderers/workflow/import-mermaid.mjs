const ID = '[A-Za-z][A-Za-z0-9_]*(?:-+[A-Za-z0-9_]+)*';
const LABELLED_ID = `(${ID})\\s*\\[\\s*"([^"]*)"\\s*\\]`;
const NODE = new RegExp(`^${LABELLED_ID}$`);
const SUBGRAPH = new RegExp(`^subgraph\\s+${LABELLED_ID}$`);
const EDGE_START = new RegExp(`^(${ID})\\s*(?=-->)`);
const EDGE_STEP = new RegExp(`^-->\\s*(?:\\|([^|]*)\\|\\s*)?(${ID})\\s*`);
const RESERVED_IDS = new Set([
  'accdescr', 'acctitle', 'class', 'classdef', 'click', 'direction', 'end',
  'flowchart', 'graph', 'linkstyle', 'style', 'subgraph',
]);

function fail(line, message) {
  throw new Error(`Mermaid line ${line}. ${message}`);
}

function plainLabel(value, line) {
  const label = value.trim();
  if (!label || /[<>\\`\\\p{Cc}]|(?:&|#)#[a-z0-9]+;|[&#][a-z][a-z0-9]*;/iu.test(label)) {
    fail(line, 'Use a nonempty plain-text label.');
  }
  return label;
}

function parseMermaid(source) {
  if (typeof source !== 'string') throw new Error('Pass Mermaid flowchart text.');
  const lanes = [];
  const nodes = new Map();
  const edges = [];
  const declaredIds = new Set();
  let direction;
  let activeLane;
  let defaultLane;

  const registerId = (id, line) => {
    if (RESERVED_IDS.has(id.toLowerCase())) fail(line, `Mermaid keyword "${id}" cannot be an ID.`);
    if (declaredIds.has(id)) fail(line, `ID "${id}" is already declared.`);
    declaredIds.add(id);
  };

  for (const [index, raw] of source.split(/\r\n?|\n/).entries()) {
    const line = index + 1;
    const text = raw.trim();
    if (text.startsWith('%%{')) fail(line, 'Mermaid directives are unsupported.');
    if (!text || text.startsWith('%%')) continue;
    const statement = text.endsWith(';') ? text.slice(0, -1).trimEnd() : text;
    if (!direction) {
      direction = /^(?:flowchart|graph)\s+(LR|TB|TD)$/.exec(statement)?.[1];
      if (!direction) fail(line, 'Start with flowchart LR, flowchart TB, or flowchart TD.');
      continue;
    }
    if (statement === 'end') {
      if (!activeLane) fail(line, 'An end statement must close a subgraph.');
      if (nodes.size === activeLane.nodeCount) fail(line, 'Declare at least one node in the subgraph.');
      activeLane = undefined;
      continue;
    }
    if (/^subgraph(?:\s|$)/.test(statement)) {
      if (activeLane) fail(line, 'Nested subgraphs are unsupported.');
      if (edges.length) fail(line, 'Declare all subgraphs and nodes before edges.');
      const match = SUBGRAPH.exec(statement);
      if (!match) fail(line, 'Use subgraph lane["Lane label"].');
      const [, id, label] = match;
      registerId(id, line);
      activeLane = { lane: { id, label: plainLabel(label, line) }, line, nodeCount: nodes.size };
      lanes.push(activeLane.lane);
      continue;
    }
    const node = NODE.exec(statement);
    if (node) {
      if (edges.length) fail(line, 'Declare all nodes before edges.');
      const [, id, label] = node;
      registerId(id, line);
      if (!activeLane && !defaultLane) {
        defaultLane = { id: 'workflow', label: 'Workflow' };
        lanes.push(defaultLane);
      }
      const lane = activeLane ? activeLane.lane : defaultLane;
      nodes.set(id, { id, label: plainLabel(label, line), lane, line });
      continue;
    }
    if (activeLane) fail(line, 'Use only standalone id["Label"] declarations inside a subgraph.');
    const start = EDGE_START.exec(statement);
    if (!start) fail(line, 'Use id["Label"] declarations and --> or -->|Label| arrows.');
    let from = start[1];
    let rest = statement.slice(start[0].length);
    while (rest) {
      const step = EDGE_STEP.exec(rest);
      if (!step) fail(line, 'Use --> or -->|Label| followed by a declared node ID.');
      const [, label, to] = step;
      for (const id of [from, to]) {
        if (!nodes.has(id)) fail(line, `Node "${id}" must be declared before it is used in an edge.`);
      }
      if (from === to) fail(line, 'Self-loops are unsupported.');
      const edge = { id: `edge-${edges.length + 1}`, from, to };
      if (label !== undefined) edge.label = plainLabel(label, line);
      edges.push(edge);
      from = to;
      rest = rest.slice(step[0].length);
    }
  }

  if (activeLane) fail(activeLane.line, `Close subgraph "${activeLane.lane.id}" with end.`);
  if (!nodes.size) throw new Error('Declare at least one node with id["Label"].');
  if (defaultLane) {
    while (declaredIds.has(defaultLane.id)) defaultLane.id += '-default';
  }
  return { direction, lanes, nodes, edges };
}

function verticalOrder({ lanes, nodes, edges }) {
  const singleChain = () => {
    throw new Error('Mermaid TB and TD require one lane and a single directed chain.');
  };
  if (lanes.length !== 1 || edges.length !== nodes.size - 1) singleChain();
  const next = new Map();
  const incoming = new Set();
  for (const { from, to } of edges) {
    if (next.has(from) || incoming.has(to)) singleChain();
    next.set(from, to);
    incoming.add(to);
  }
  const first = [...nodes.keys()].find(id => !incoming.has(id));
  const ordered = [];
  for (let id = first; id !== undefined; id = next.get(id)) ordered.push(nodes.get(id));
  if (ordered.length !== nodes.size) singleChain();
  return ordered;
}

function horizontalColumns({ nodes, edges }) {
  const graph = new Map([...nodes.keys()].map(id => [id, {
    id, outgoing: [], incoming: 0, minCol: 0,
  }]));
  for (const { from, to } of edges) {
    graph.get(from).outgoing.push(graph.get(to));
    graph.get(to).incoming += 1;
  }

  // Remove DFS back edges from the placement graph only. The returned edge
  // list still holds every directed connection in source order.
  const visited = new Set();
  const active = new Set();
  const roots = [...graph.values()].filter(node => node.incoming === 0);
  for (const root of [...roots, ...graph.values()]) {
    if (visited.has(root)) continue;
    const stack = [];
    const enter = node => {
      visited.add(node);
      active.add(node);
      stack.push({ node, edges: node.outgoing.values(), forward: [] });
    };
    enter(root);
    while (stack.length) {
      const frame = stack.at(-1);
      const { value: to, done } = frame.edges.next();
      if (done) {
        frame.node.outgoing = frame.forward;
        active.delete(frame.node);
        stack.pop();
        continue;
      }
      if (active.has(to)) {
        to.incoming -= 1;
        continue;
      }
      frame.forward.push(to);
      if (!visited.has(to)) enter(to);
    }
  }

  const columns = new Map();
  const occupied = new Map();
  const pending = [...graph.values()];
  while (pending.length) {
    const index = pending.findIndex(node => node.incoming === 0);
    const [entry] = pending.splice(index, 1);
    const { lane, line } = nodes.get(entry.id);
    const used = occupied.get(lane) ?? new Set();
    let col = entry.minCol;
    while (used.has(col)) col += 1;
    if (col > 5) fail(line, `Node "${entry.id}" exceeds workflow columns 0..5.`);
    used.add(col);
    occupied.set(lane, used);
    columns.set(entry.id, col);
    for (const to of entry.outgoing) {
      to.incoming -= 1;
      to.minCol = Math.max(to.minCol, col + 1);
    }
  }
  return columns;
}

export function importMermaidWorkflow(source, {
  title = 'Workflow', output = 'diagram.html', quality = 'showcase',
} = {}) {
  const parsed = parseMermaid(source);
  const horizontal = parsed.direction === 'LR';
  const ordered = horizontal ? [...parsed.nodes.values()] : verticalOrder(parsed);
  const columns = horizontal ? horizontalColumns(parsed) : new Map();
  return {
    schema_version: 2,
    diagram_type: 'workflow',
    meta: { title, output, quality_profile: quality },
    lanes: parsed.lanes,
    nodes: ordered.map(({ id, label, lane }) => ({
      id, label, lane: lane.id, col: columns.get(id) ?? 0, type: 'backend',
    })),
    edges: parsed.edges,
  };
}
