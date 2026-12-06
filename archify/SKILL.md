---
name: archify
description: "Create validated architecture, workflow, sequence, data-flow, lifecycle/state, ERD, class, tree, timeline, and waterfall diagrams as explorable standalone HTML with dark/light themes, motion and image/SVG/WebM export. Accept requirements or Mermaid and trace repository evidence for code-backed diagrams. Use when visualizing systems, API calls, pipelines, schemas, histories, timings, or everyday steps and relationships. Investigate repository architecture, coupling and refactoring scope with Code Analysis. Add guided stories and video to native diagrams. For page or explainer requests (做成一页, 用页面讲), turn the answer into a one-page Explainer with the conclusion first, structured panels, native diagrams and charts. By default, briefly offer a page for a complex flow, diagnosis, comparison or test/review report and generate only on request. Set [archify explainer: on-demand] to silence offers or [archify explainer: proactive] to generate for eligible answers unasked. Not for dashboards."
license: Apache-2.0
metadata:
  version: "3.3"
  author: tt-a1i
---

# Archify

## Choose the artifact

Use the steps below for a fresh workflow with steps, lanes, branches, or returns from a description or a supported Mermaid flowchart. Read the [full guide](references/skill-full.md) first for existing candidates, repository evidence, supplied geometry, advanced workflow fields, other Mermaid inputs, other diagram types, explainers and offer modes, code analysis, stories or video, PR review, Viewer features, and setup or fallback.

## Workflow

1. Unless the user specifies another location, create `.archify/workflow-<slug>-<YYYYMMDD-HHMMSS>/` in the working directory and reuse it for repairs. Set `meta.output` to the portable working-directory-relative path of `<slug>.html`. Run commands from that working directory using the installed package's `bin/archify.mjs`.
2. For a description, use the [workflow quick start](references/workflow-quick-start.md) to write the complete `candidate.json` in one pass. For a supported flowchart, use the [Mermaid workflow guide](references/mermaid-workflow.md) to import into `candidate.json`. Keep the source alongside it. For unsupported Mermaid or a feature the short guides do not cover, use the [full Mermaid and native authoring path](references/skill-full.md#mermaid-input). Skip preliminary CLI checks for the first draft.
3. Run the native finalizer on the complete candidate. Keep the source unchanged during the run. Use showcase quality unless the user requests standard, and match `--quality` to `meta.quality_profile`.

   ```bash
   node bin/archify.mjs finalize workflow <candidate.json> <output.html> --quality showcase --json
   ```

4. If the importer flags an undeclared edge endpoint or the finalizer reports `workflow/node-overlap`, follow [Workflow repair](references/workflow-repair.md). For other failures, use [Failed finalize and candidate repair](references/delivery-contract.md#failed-finalize-and-candidate-repair). For viewport overflow, use [Workflow viewport repair](references/authoring-contract.md#workflow-viewport-repair).

## Delivery

A passing `finalize` receipt covers validation, delivery, strict provenance, and browser checks. Use the [full delivery instructions](references/skill-full.md#delivery) for README or document exports, optional perceptual review, preview, or recovery. If the receipt has `update.noticeRequired`, follow [Update awareness](references/skill-full.md#update-awareness).

## Type router

Use the [full type router](references/skill-full.md#type-router) for schemas, examples, and ambiguous requests.

## Output

Lead with the delivered HTML link in the user's language. Use the [full output instructions](references/skill-full.md#output) for other artifacts, verification details, or failed delivery.
