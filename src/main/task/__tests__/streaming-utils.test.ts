import { describe, expect, it } from 'vitest';
import { applyToolInputArgsDelta } from '@common/streaming';

import { computeToolInputArgsDelta, formatToolOutputForUI, shouldIgnoreToolInput, shouldStreamToolInputArgs } from '../streaming-utils';

describe('streaming-utils', () => {
  it('ignores todo tools and only streams partial args for tools that display them', () => {
    expect(shouldIgnoreToolInput('todo')).toBe(true);
    expect(shouldIgnoreToolInput('power')).toBe(false);

    expect(shouldStreamToolInputArgs('power', 'file_write')).toBe(true);
    expect(shouldStreamToolInputArgs('power', 'file_edit')).toBe(true);
    expect(shouldStreamToolInputArgs('power', 'bash')).toBe(true);
    expect(shouldStreamToolInputArgs('power', 'file_read')).toBe(false);
    expect(shouldStreamToolInputArgs('power', 'grep')).toBe(false);
    expect(shouldStreamToolInputArgs('subagents', 'run_task')).toBe(false);
    expect(shouldStreamToolInputArgs('mcp-server', 'some_tool')).toBe(false);
  });

  it('computes and applies incremental O(N) string-append deltas', () => {
    let previous: Record<string, unknown> = {};
    let clientArgs: Record<string, unknown> = {};

    const step1 = { filePath: 'src/app.ts', content: 'const a = 1;\n' };
    const delta1 = computeToolInputArgsDelta(previous, step1);
    expect(delta1).toEqual({ set: { filePath: 'src/app.ts', content: 'const a = 1;\n' } });
    clientArgs = applyToolInputArgsDelta(clientArgs, delta1 ?? undefined);
    previous = { ...step1 };

    // Idle / identical tick produces null delta
    expect(computeToolInputArgsDelta(previous, step1)).toBeNull();

    // Growing content sends only the newly appended suffix
    const step2 = { filePath: 'src/app.ts', content: 'const a = 1;\nconst b = 2;\n' };
    const delta2 = computeToolInputArgsDelta(previous, step2);
    expect(delta2).toEqual({ append: { content: 'const b = 2;\n' } });
    clientArgs = applyToolInputArgsDelta(clientArgs, delta2 ?? undefined);
    previous = { ...step2 };
    expect(clientArgs).toEqual(step2);

    // Non-prefix change falls back to set
    const step3 = { filePath: 'src/other.ts', content: 'const a = 1;\nconst b = 2;\n' };
    const delta3 = computeToolInputArgsDelta(previous, step3);
    expect(delta3).toEqual({ set: { filePath: 'src/other.ts' } });
    clientArgs = applyToolInputArgsDelta(clientArgs, delta3 ?? undefined);
    expect(clientArgs).toEqual(step3);
  });

  it('strips nested messages from subagents---run_task outputs while keeping metadata and non-subagent outputs intact', () => {
    const subagentOutput = {
      messages: [{ role: 'assistant', content: 'huge transcript' }],
      promptContext: { id: 'ctx-1' },
    };
    const formatted = formatToolOutputForUI('subagents', 'run_task', subagentOutput);
    expect(JSON.parse(formatted!)).toEqual({ promptContext: { id: 'ctx-1' } });

    const minimalSubagentOutput = { messages: [{ role: 'assistant', content: 'huge' }] };
    expect(JSON.parse(formatToolOutputForUI('subagents', 'run_task', minimalSubagentOutput)!)).toEqual({ completed: true });

    const errorOutput = 'Error: subagent failed';
    expect(JSON.parse(formatToolOutputForUI('subagents', 'run_task', errorOutput)!)).toBe(errorOutput);

    const fileReadOutput = 'file contents here';
    expect(JSON.parse(formatToolOutputForUI('power', 'file_read', fileReadOutput)!)).toBe(fileReadOutput);
  });
});
