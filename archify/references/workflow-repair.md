# Repair a workflow

Preserve every requested step, lane, branch, return, edge direction, label, and source fact. Work on the existing draft.

## Native node overlap

For `workflow/node-overlap`, read the compact finalize receipt and locate the node and lane in the diagnostic. Apply a verified free column from `supportedFixes` by editing only the named `/nodes/N/col`. If the receipt offers multiple columns, choose the one that best preserves step order and branch placement. If no column is listed, use the measured node rectangles and lane to check one clear, unoccupied logical column consistent with the requested flow. Keep all other fields intact. Rerun the complete `finalize workflow` command at the original quality.

## Undeclared Mermaid endpoint

If the importer reports `Mermaid line N` and says a node must be declared before use in an edge, compare the indicated line with the declared node IDs and the requested handoff. Correct only the mistaken endpoint on that line to the intended declared ID. Keep the arrow direction, condition label, and all other lines intact. Rerun `import-mermaid` and proceed to `finalize workflow` once import succeeds. If the intended endpoint cannot be identified from the source and request, use the [full Mermaid guidance](skill-full.md#mermaid-input) and report any unresolved handoff.

## Retry and deliver

Use the limit in [Failed finalize and candidate repair](delivery-contract.md#failed-finalize-and-candidate-repair) for persistent issues. Follow the relevant reference when the diagnostic calls for a different repair. Keep the same quality profile and output path. If the previous candidate reached `browser-check`, give the next finalizer invocation a fresh `--out-dir`. Claim successful delivery only after `finalize` passes.
