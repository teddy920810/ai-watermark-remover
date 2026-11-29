import { brushCursorMetrics, canvasPoint, MaskUndoHistory, writeBinaryMask } from '../../lib/client/canvas-mask';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type PointerEvent } from 'react';
export interface MaskEditorHandle { exportMask(): Promise<Blob>; clear(): void }
interface Props { src: string; width: number; height: number; editable: boolean; disabled?: boolean; backgroundColor?: string | null; onPreviewError?(): void; tool: 'brush' | 'eraser'; brushSize: number; showSelection: boolean; onSelection(hasSelection: boolean): void; onSelectionStart?(): void; undoToken: number }
export const ImageMaskEditor = forwardRef<MaskEditorHandle, Props>(function ImageMaskEditor({ src, width, height, editable, disabled, backgroundColor, onPreviewError, tool, brushSize, showSelection, onSelection, onSelectionStart, undoToken }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const history = useRef(new MaskUndoHistory(8));
  const last = useRef<{ x: number; y: number } | null>(null);
  const [imageError, setImageError] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; y: number; size: number } | null>(null);
  function changed() { const context = canvas.current?.getContext('2d'); if (!context || !canvas.current) return; const data = context.getImageData(0, 0, canvas.current.width, canvas.current.height).data; onSelection(data.some((value, index) => index % 4 === 3 && value > 0)); }
  function clear() { const context = canvas.current?.getContext('2d'); if (context && canvas.current) context.clearRect(0, 0, canvas.current.width, canvas.current.height); drawing.current = false; last.current = null; history.current.clear(); onSelection(false); }
  useEffect(() => { clear(); setImageError(false); /* New media must never inherit a previous selection. */ }, [src, width, height]);
  useEffect(() => { if (disabled || !editable) setCursor(null); }, [disabled, editable]);
  useEffect(() => { if (undoToken === 0) return; const context = canvas.current?.getContext('2d'); if (context) history.current.undo(context); changed(); }, [undoToken]);
  useImperativeHandle(ref, () => ({ clear, exportMask: async () => {
    const source = canvas.current; if (!source) throw new Error('Select the remaining watermark first.');
    const output = document.createElement('canvas'); output.width = source.width; output.height = source.height;
    const context = output.getContext('2d'); const sourceContext = source.getContext('2d'); if (!context || !sourceContext) throw new Error('Your browser could not prepare the selection.');
    const selection = sourceContext.getImageData(0, 0, source.width, source.height);
    const binary = context.createImageData(source.width, source.height);
    const selected = writeBinaryMask(selection.data, binary.data, 0);
    if (!selected) throw new Error('Paint over the watermark you want to remove.');
    context.putImageData(binary, 0, 0);
    return new Promise<Blob>((resolve, reject) => output.toBlob(blob => blob ? resolve(blob) : reject(new Error('The selection could not be prepared.')), 'image/png'));
  } }));
  function point(event: PointerEvent<HTMLCanvasElement>) { const box = event.currentTarget.getBoundingClientRect(); return canvasPoint(box, width, height, event.clientX, event.clientY, false); }
  function updateCursor(event: PointerEvent<HTMLCanvasElement>) {
    if (!editable || disabled) return;
    setCursor(brushCursorMetrics(event.currentTarget.getBoundingClientRect(), width || 1, event.clientX, event.clientY, brushSize));
  }
  function paint(event: PointerEvent<HTMLCanvasElement>) {
    updateCursor(event);
    if (!drawing.current) return; const context = event.currentTarget.getContext('2d'); if (!context) return;
    const current = point(event); const previous = last.current ?? current;
    const margin = brushSize / 2 + 2;
    history.current.capture(context, Math.min(previous.x, current.x) - margin, Math.min(previous.y, current.y) - margin, Math.max(previous.x, current.x) + margin, Math.max(previous.y, current.y) + margin);
    context.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over'; context.strokeStyle = 'rgba(50,106,232,0.45)'; context.fillStyle = context.strokeStyle; context.lineCap = 'round'; context.lineJoin = 'round'; context.lineWidth = brushSize;
    context.beginPath(); context.moveTo(previous.x, previous.y); context.lineTo(current.x, current.y); context.stroke(); context.beginPath(); context.arc(current.x, current.y, brushSize / 2, 0, Math.PI * 2); context.fill(); last.current = current;
  }
  function finish(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    drawing.current = false;
    last.current = null;
    history.current.finish();
    event.currentTarget.releasePointerCapture(event.pointerId);
    changed();
  }
  return <div className="workspace-image-stage" data-transparent={backgroundColor === null ? 'true' : undefined} style={{ backgroundColor: backgroundColor ?? undefined, aspectRatio: `${width || 4}/${height || 3}` }}>
    <img src={src} alt={editable ? 'Image to refine. Paint over the remaining watermark.' : 'Selected image preview'} draggable={false} onError={() => { setImageError(true); onPreviewError?.(); }} />
    {imageError && <p role="alert" className="workspace-media-error">The preview could not load. Refresh the result link or try downloading.</p>}
    {editable && <canvas ref={canvas} width={width || 1} height={height || 1} aria-label="Watermark refinement selection" style={{ pointerEvents: disabled ? 'none' : 'auto', opacity: showSelection ? 1 : 0, cursor: !disabled && cursor ? 'none' : 'crosshair' }} onPointerDown={event => {
      if (disabled || drawing.current) return; event.preventDefault(); onSelectionStart?.();
      history.current.begin(); drawing.current = true; last.current = null; event.currentTarget.setPointerCapture(event.pointerId); paint(event);
    }} onPointerEnter={updateCursor} onPointerMove={paint} onPointerLeave={() => setCursor(null)} onPointerUp={finish} onPointerCancel={event => { setCursor(null); finish(event); }} />}
    {editable && !disabled && cursor && <div className={`workspace-brush-cursor${tool === 'eraser' ? ' is-eraser' : ''}`} data-brush-cursor aria-hidden="true" style={{ left: `${cursor.x}px`, top: `${cursor.y}px`, width: `${cursor.size}px`, height: `${cursor.size}px` }} />}
  </div>;
});
