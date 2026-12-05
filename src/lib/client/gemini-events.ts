import { operationAnalytics, trackEvent, type AnalyticsEvent, type AnalyticsPayload } from './analytics';
type Media = 'image' | 'video' | 'unselected';
type Event = Extract<AnalyticsEvent, 'tool_open' | 'media_selected' | 'process_start' | 'process_success' | 'process_cancelled' | 'process_not_detected' | 'process_failed' | 'download_started' | 'upgrade_view' | 'upgrade_click'>;

/** Fixed fields only: never pass a File, filename, URL or engine error to analytics. */
export function createGeminiEvents(send: (name: Event, payload: AnalyticsPayload) => void = trackEvent) {
  const sent = new Set<string>();
  return (event: Event, media: Media, runId?: string, elapsed?: number) => {
    const terminal = ['process_success', 'process_cancelled', 'process_not_detected', 'process_failed'].includes(event);
    if (terminal || event === 'upgrade_view' || event === 'tool_open') {
      const key = `${terminal ? 'terminal' : event}:${runId ?? 'page'}`;
      if (sent.has(key)) return;
      sent.add(key);
    }
    const payload: AnalyticsPayload = media === 'unselected' ? { tool_id: 'gemini', execution_mode: 'local' } : operationAnalytics(`gemini-${media}-free`);
    if (event === 'download_started') payload.download_action = 'save';
    if (elapsed !== undefined && Number.isFinite(elapsed)) payload.elapsed_ms = Math.max(0, Math.round(elapsed));
    try { send(event, payload); } catch { /* Analytics must not interrupt a free result. */ }
  };
}
