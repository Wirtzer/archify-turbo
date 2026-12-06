# Author a workflow

Use this guide for a new workflow from a description with steps, lanes, branches, or returns. Use the full Workflow references for repository evidence, supplied geometry, v1 migration, phases, groups, cards, icons, or any field absent here. Return to the full references if a validation failure needs a field or rule this guide does not cover.

1. Give every requested actor its own lane when ownership matters. Preserve every step, directed handoff, and outcome. Put the condition on the arrow it governs. Borrow the shape of the example, never its facts.
2. Use schema version 2. Give lanes and nodes unique IDs starting with a letter. Use letters, numbers, underscores, or hyphens in IDs. Give each node its lane ID and a logical column from `0` to `5`. Lay out the main path left to right, place branch targets beside the step that owns the decision, and leave a clear route for each return. Give separate branch outcomes in the same lane different columns. For a requested vertical chain, put successive nodes in the same lane and column, in order. Let the compiler fit node sizes and route edges. Omit `meta.viewBox`, node widths, and route pins for an unpinned draft.
3. Write a complete JSON file with `diagram_type: "workflow"`. Set `meta.title`, a portable relative HTML path in `meta.output`, and `meta.quality_profile: "showcase"` unless the request selects standard. Node types are `frontend`, `backend`, `database`, `cloud`, `security`, `messagebus`, and `external`. Edges need `from` and `to` node IDs. Optional `label` carries the outcome. Optional `role` is `main`, `branch`, `async`, `return`, or `error`. When using `mainPath`, every consecutive pair must have a directed edge. Put retry and denial in an exception lane when that lane represents a real responsibility or failure path.

```json
{
  "schema_version": 2,
  "diagram_type": "workflow",
  "meta": {"title": "Equipment checkout", "output": "checkout.html", "quality_profile": "showcase"},
  "lanes": [{"id": "member", "label": "Member"}, {"id": "desk", "label": "Equipment desk"}],
  "nodes": [
    {"id": "request", "lane": "member", "col": 0, "type": "external", "label": "Request a kit"},
    {"id": "check", "lane": "desk", "col": 1, "type": "backend", "label": "Check stock"},
    {"id": "issue", "lane": "desk", "col": 2, "type": "backend", "label": "Issue kit"}
  ],
  "edges": [{"from": "request", "to": "check"}, {"from": "check", "to": "issue", "label": "In stock"}]
}
```

Run `finalize workflow` using the same validation, delivery, and browser gates as any native diagram. Follow the main skill's repair steps on failure. The full references are [Authoring defaults](authoring-defaults.md), [Workflow example](../examples/agent-tool-call.workflow.json), [Workflow schema](../schemas/workflow.schema.json), and [Common schema](../schemas/common.schema.json).
