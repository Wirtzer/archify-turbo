import fs from 'node:fs';
import { validateAuthoredOutputPath } from '../renderers/shared/output-path.mjs';
import { importMermaidWorkflow } from '../renderers/workflow/import-mermaid.mjs';

const MAX_SOURCE_BYTES = 65_536;

function readMermaid(file) {
  const source = Buffer.alloc(MAX_SOURCE_BYTES + 1);
  const descriptor = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0));
  try {
    if (!fs.fstatSync(descriptor).isFile()) {
      throw new Error('Use an ordinary Mermaid source file.');
    }
    let size = 0;
    while (size < source.length) {
      const read = fs.readSync(descriptor, source, size, source.length - size);
      if (read === 0) break;
      size += read;
    }
    if (size > MAX_SOURCE_BYTES) throw new Error('Use a Mermaid source file of at most 64 KiB.');
    return new TextDecoder('utf-8', { fatal: true }).decode(source.subarray(0, size));
  } finally {
    fs.closeSync(descriptor);
  }
}

export function commandImportMermaid(args) {
  const [file, title, output] = args;
  if (args.length !== 3 || !file || !title?.trim() || !output) {
    throw new Error('Usage: archify import-mermaid <source.mmd> <title> <output.html>');
  }
  validateAuthoredOutputPath(output);
  const workflow = importMermaidWorkflow(readMermaid(file), { title, output });
  process.stdout.write(`${JSON.stringify(workflow, null, 2)}\n`);
}
