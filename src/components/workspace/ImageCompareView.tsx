import { useEffect, useState, type CSSProperties } from 'react';
import { MoveHorizontal } from 'lucide-react';
import './ImageCompareView.css';

interface Props {
  originalSrc: string;
  resultSrc: string;
  originalAlt?: string;
  resultAlt?: string;
  backgroundColor?: string | null;
  mobileView?: 'original' | 'result' | string;
  onImageError?(): void;
}

/** Shared overlay-slider and side-by-side image comparison for watermark workspaces. */
export function ImageCompareView({
  originalSrc,
  resultSrc,
  originalAlt = 'Original image',
  resultAlt = 'Watermark removal result',
  backgroundColor,
  mobileView,
  onImageError,
}: Props) {
  const [mode, setMode] = useState<'slider' | 'side-by-side'>('slider');
  const [position, setPosition] = useState(50);

  useEffect(() => {
    if (mobileView === 'original') setPosition(100);
    else if (mobileView === 'result') setPosition(50);
  }, [mobileView]);

  const resultStageStyle: CSSProperties | undefined = backgroundColor && backgroundColor !== 'transparent'
    ? { backgroundColor }
    : undefined;
  const transparentAttr = backgroundColor === 'transparent' ? 'true' : undefined;

  return (
    <div className={`workspace-compare ${mobileView ? `is-mobile-${mobileView}` : ''}`}>
      <div className="workspace-compare-toolbar">
        <div className="workspace-compare-modes" role="group" aria-label="Comparison layout">
          <button type="button" aria-pressed={mode === 'slider'} onClick={() => setMode('slider')}>Overlay slider</button>
          <button type="button" aria-pressed={mode === 'side-by-side'} onClick={() => setMode('side-by-side')}>Side-by-side</button>
        </div>
        {mode === 'slider' && <span className="workspace-compare-hint">Drag slider to compare</span>}
      </div>
      {mode === 'slider' ? (
        <div className="workspace-compare-overlay" style={{ '--compare-position': `${position}%` } as CSSProperties}>
          <div className="workspace-compare-after" data-transparent={transparentAttr} style={resultStageStyle}>
            <img src={resultSrc} alt={resultAlt} onError={onImageError} />
          </div>
          <div className="workspace-compare-before">
            <img src={originalSrc} alt={originalAlt} />
          </div>
          <span className="workspace-compare-badge is-before">Original</span>
          <span className="workspace-compare-badge is-after">Result</span>
          <span className="workspace-compare-divider" aria-hidden="true"><span><MoveHorizontal size={16} strokeWidth={2.2} /></span></span>
          <input
            className="workspace-compare-range"
            type="range"
            min={0}
            max={100}
            value={position}
            aria-label="Compare before and after"
            onChange={event => setPosition(Number(event.target.value))}
          />
        </div>
      ) : (
        <div className="workspace-image-comparison">
          <figure className="compare-figure-original">
            <figcaption>Original</figcaption>
            <img src={originalSrc} alt={originalAlt} />
          </figure>
          <figure className="compare-figure-result" data-transparent={transparentAttr} style={resultStageStyle}>
            <figcaption>Result</figcaption>
            <img src={resultSrc} alt={resultAlt} onError={onImageError} />
          </figure>
        </div>
      )}
    </div>
  );
}
