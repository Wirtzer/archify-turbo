# Import a Mermaid workflow

Use a `flowchart LR` for workflow steps and handoffs. Use `flowchart TB` or `TD` for a single unbranched top-to-bottom chain. Declare each node once as `id["Label"]` before the edges. Use IDs that start with a letter and then use letters, digits, underscores, or hyphens. Start the source with the flowchart header and put each statement on its own line. Pass the diagram title as a separate CLI argument. Keep title nodes and front matter out of the diagram source.

Use `subgraph lane["Lane label"]` followed by that lane's node declarations and `end` to name an ownership lane. Place every edge outside the lanes. Use one `a --> b` per transition or `a -->|Outcome| b` for a named condition. Include return edges. Give branch outcomes separate nodes. Use plain-text labels. For source evidence, custom styling, explicit placement, phase headers, unsupported Mermaid constructs, or layouts beyond the importer's scope, author native Workflow JSON with the [Workflow guide](workflow-quick-start.md) and its full references.

```mermaid
flowchart LR
  subgraph sender["Sender"]
    request["Request access"]
  end
  subgraph desk["Service desk"]
    check["Check request"]
    open["Grant access"]
    close["Close request"]
  end
  request --> check
  check -->|Approved| open
  check -->|Declined| close
```

Save the raw source as `workflow.mmd`. In a new output directory, convert it to Workflow v2 JSON and finalize it at showcase quality.

```sh
node /path/to/archify/bin/archify.mjs import-mermaid workflow.mmd 'Service access' workflow.html > workflow.json
node /path/to/archify/bin/archify.mjs finalize workflow workflow.json workflow.html --quality showcase --json
```

The importer writes JSON to standard output. Finalization is the usual schema, layout, provenance and browser check. A parse error identifies an unsupported construct or bad reference. A layout diagnostic refers to the converted JSON. Use the native workflow path if the requested layout needs explicit controls.
