import { describe, expect, it } from 'vitest';
import {
  brushCursorMetrics,
  canvasPoint,
  MaskUndoHistory,
  moveSelectionRect,
  resizeSelectionRect,
  writeBinaryMask,
} from './canvas-mask';

describe('small canvas primitives with operation-owned policies', () => {
  it('computes screen-space brush cursor coordinates and diameter proportionally to canvas scale', () => {
    const bounds = { left: 100, top: 50, width: 400, height: 200 };
    expect(brushCursorMetrics(bounds, 800, 150, 90, 40)).toEqual({ x: 50, y: 40, size: 20 });
    expect(brushCursorMetrics(bounds, 800, 150, 90, 2)).toEqual({ x: 50, y: 40, size: 4 });
  });

  it('moves and resizes normalized video selection rectangles within bounds', () => {
    const start = { x: 0.2, y: 0.3, width: 0.3, height: 0.2 };
    expect(moveSelectionRect(start, 0.6, 0.7)).toEqual({ x: 0.6, y: 0.7, width: 0.3, height: 0.2 });
    expect(moveSelectionRect(start, 0.9, 0.95)).toEqual({ x: 0.7, y: 0.8, width: 0.3, height: 0.2 });
    expect(moveSelectionRect(start, -0.5, -0.5)).toEqual({ x: 0, y: 0, width: 0.3, height: 0.2 });
    const resizedSe = resizeSelectionRect(start, 'se', 0.8, 0.7, 0.05);
    expect(resizedSe.x).toBeCloseTo(0.2);
    expect(resizedSe.y).toBeCloseTo(0.3);
    expect(resizedSe.width).toBeCloseTo(0.6);
    expect(resizedSe.height).toBeCloseTo(0.4);
    const clampedNw = resizeSelectionRect(start, 'nw', 0.49, 0.49, 0.05);
    expect(clampedNw.width).toBeCloseTo(0.05);
    expect(clampedNw.height).toBeCloseTo(0.05);
    expect(clampedNw.x).toBeCloseTo(0.45);
    expect(clampedNw.y).toBeCloseTo(0.45);
  });

  it('keeps small edge selections inside the video when enforcing resize minimums', () => {
    for (const start of [
      { x: 0, y: 0, width: 0.01, height: 0.01 },
      { x: 0.99, y: 0.99, width: 0.01, height: 0.01 },
    ]) {
      for (const corner of ['nw', 'ne', 'sw', 'se'] as const) {
        const next = resizeSelectionRect(start, corner, 0.5, 0.5);
        expect(next.x).toBeGreaterThanOrEqual(0);
        expect(next.y).toBeGreaterThanOrEqual(0);
        expect(next.x + next.width).toBeLessThanOrEqual(1);
        expect(next.y + next.height).toBeLessThanOrEqual(1);
        expect(next.width).toBeGreaterThan(0);
        expect(next.height).toBeGreaterThan(0);
      }
    }
  });

  it('keeps 20 small strokes on a 4000 × 3000 canvas without twenty full-frame snapshots', () => {
    const restored: [number, number][] = [];
    let bytes = 0;
    const context = {
      canvas: { width: 4000, height: 3000 },
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        bytes += data.byteLength;
        return { width, height, data };
      },
      putImageData: (_image: ImageData, x: number, y: number) => restored.push([x, y]),
    } as unknown as CanvasRenderingContext2D;
    const history = new MaskUndoHistory(20);
    for (let step = 0; step < 20; step++) {
      history.begin();
      history.capture(context, 10, 10, 80, 80);
      history.capture(context, 12, 12, 82, 82);
      history.finish();
    }
    expect(history.length).toBe(20);
    expect(bytes).toBeLessThan(2 * 1024 * 1024);
    expect(history.undo(context)).toBe(true);
    expect(restored).toEqual([[0, 0]]);
  });
  it('maps coordinates at scaled sizes while preserving object clamp and refinement pointer policies', () => {
    const bounds={left:10,top:20,width:100,height:50};
    expect(canvasPoint(bounds,1000,500,60,45,true)).toEqual({x:500,y:250});
    expect(canvasPoint(bounds,1000,500,-10,90,true)).toEqual({x:0,y:500});
    expect(canvasPoint(bounds,1000,500,-10,90,false)).toEqual({x:-200,y:700});
  });
  it('exports fully opaque binary pixels and retains the two different alpha thresholds', () => {
    const source=new Uint8ClampedArray([20,30,40,0,20,30,40,1,20,30,40,10,20,30,40,11]);
    const object=new Uint8ClampedArray(16);const refine=new Uint8ClampedArray(16);
    expect(writeBinaryMask(source,object,10)).toBe(true);expect(writeBinaryMask(source,refine,0)).toBe(true);
    expect([...object]).toEqual([0,0,0,255,0,0,0,255,0,0,0,255,255,255,255,255]);
    expect([...refine]).toEqual([0,0,0,255,255,255,255,255,255,255,255,255,255,255,255,255]);
    expect([...source]).toEqual([20,30,40,0,20,30,40,1,20,30,40,10,20,30,40,11]);
    expect(writeBinaryMask(new Uint8ClampedArray(4),new Uint8ClampedArray(4),0)).toBe(false);
  });
});
