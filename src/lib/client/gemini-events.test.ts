import { describe, expect, it, vi } from 'vitest';
import { createGeminiEvents } from './gemini-events';

describe('Gemini unified analytics', () => {
  it('emits the shared contract with no filename, run identifier or media URL', () => {
    const send = vi.fn();
    createGeminiEvents(send)('process_success', 'video', 'private-run', 210.5);
    expect(send).toHaveBeenCalledExactlyOnceWith('process_success', { tool_id: 'gemini', operation_id: 'gemini-video-free', media_kind: 'video', execution_mode: 'local', elapsed_ms: 211 });
  });
  it('keeps one terminal outcome but counts each accepted download action', () => {
    const send = vi.fn(); const emit = createGeminiEvents(send);
    emit('process_cancelled', 'image', 'run-one'); emit('process_failed', 'image', 'run-one');
    emit('download_started', 'image', 'result-one'); emit('download_started', 'image', 'result-one');
    expect(send.mock.calls.map(call => call[0])).toEqual(['process_cancelled', 'download_started', 'download_started']);
    expect(send.mock.calls[1][1]).toMatchObject({ download_action: 'save' });
  });
  it('deduplicates readiness and run exposures while preserving intent clicks', () => {
    const send = vi.fn(); const emit = createGeminiEvents(send);
    emit('tool_open', 'unselected'); emit('tool_open', 'unselected');
    emit('upgrade_view', 'image', 'run-one'); emit('upgrade_view', 'image', 'run-one');
    emit('upgrade_click', 'image', 'run-one'); emit('upgrade_click', 'image', 'run-one');
    expect(send.mock.calls.map(call => call[0])).toEqual(['tool_open', 'upgrade_view', 'upgrade_click', 'upgrade_click']);
  });
  it('never interrupts the tool if analytics throws', () => {
    const emit = createGeminiEvents(() => { throw new Error('blocked'); });
    expect(() => emit('process_start', 'image', 'run-one')).not.toThrow();
  });
});
