import { AppShell } from './AppShell';
import { WorkspaceAccount } from './WorkspaceAccount';
import { workspaceToolLabel } from './workspace-tools';
import { appOperationPath } from './app-entry';
import { operationCatalog, type ProductOperation } from '../../lib/contracts/operation-catalog';
import { listenForAuthCompletion } from '../../lib/client/auth-completion';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Brush, CloudUpload, Download, Eraser, Hand, Info, LoaderCircle, RefreshCw, RotateCcw, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { authClient } from '../auth/auth-client';
import { imageCreditPurchaseHref } from '../payments/BuyCreditsLink';
import { cleanExpiredMediaDrafts, clearMediaDrafts, deleteMediaDraft, readMediaDraft, saveMediaDraft, workspacePath, type MediaDraft, type MediaKind } from '../../lib/client/media-drafts';
import { formatLauncherLimit, identifyLauncherMedia } from '../../lib/client/media-identification';
import { ImageMaskEditor, type MaskEditorHandle } from './ImageMaskEditor';
import { ImageCompareView } from './ImageCompareView';
import { ObjectMaskEditor } from './ObjectMaskEditor';
import { BackgroundOptions, downloadWithBackground, TRANSPARENT_BACKGROUND, type BackgroundChoice } from './BackgroundOptions';
import { VideoEditor } from './VideoEditor';
import { balanceForQuote, canConfirmQuote, canRefineResult, canSubmitConfirmation, creditLabel, jobIsActive, processingLabel, relatedReadyVersions } from './workspace-state';
import { displayError, WorkspaceApiError, workspaceApi, type Capability, type MediaMetadata, type Operation, type PublicArtifact, type PublicBalances, type PublicJob, type PublicQuote, type PublicUpload } from './workspace-api';
import { preparationReducer, quoteReducer } from './workspace-flow-state';
import '../../styles/payments.css';
import { analyticsSource, flowError, observeAnalyticsJob, operationAnalytics, startAnalyticsLogin, trackAcceptedJob, trackEvent, trackOnce, wasAnalyticsTracked } from '../../lib/client/analytics';
import { observeAnalyticsExposure } from '../../lib/client/analytics-page';

interface Props { kind: MediaKind; logo: string; siteName: string; initialMode?: 'standard' | 'pro'; initialOperation?: 'background-removal' | 'object-removal'; onResolvedKind?(kind: MediaKind): void }
const uploadPointer = (kind: MediaKind) => `watermarkgemini:upload:${kind}`;
const confirmationPointer = (kind: MediaKind) => `watermarkgemini:confirmation:${kind}`;
const delay = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
const MASK_QUOTE_DEBOUNCE_MS = 750;
const disconnectedTaskNotice = 'Connection interrupted. Your task remains saved. We will reconnect when a connection is available.';
interface UploadContext { current(): boolean; stage(message: string): void; progress?(value: number): void }
function artifactInfo(artifact?: PublicArtifact) { if (!artifact) return ''; const value = artifact.metadata; return `${value.width} × ${value.height} · ${value.contentType === 'video/mp4' ? 'MP4' : value.contentType === 'image/jpeg' ? 'JPG' : value.contentType === 'image/png' ? 'PNG' : 'WebP'}${value.durationSeconds ? ` · ${value.durationSeconds.toFixed(1)} sec` : ''}${value.fps ? ` · ${value.fps} fps` : ''}`; }
function readLocalMetadata(file: File, kind: MediaKind): Promise<MediaMetadata> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    if (kind === 'image') { const image = new window.Image(); image.onload = () => { URL.revokeObjectURL(url); resolve({ kind, contentType: file.type, byteSize: file.size, width: image.naturalWidth, height: image.naturalHeight }); }; image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened. Choose another JPG, PNG, or WebP.')); }; image.src = url; }
    else { const video = document.createElement('video'); video.preload = 'metadata'; video.onloadedmetadata = () => { const metadata: MediaMetadata = { kind, contentType: file.type, byteSize: file.size, width: video.videoWidth, height: video.videoHeight, durationSeconds: video.duration }; URL.revokeObjectURL(url); video.removeAttribute('src'); video.load(); if (!Number.isFinite(metadata.durationSeconds) || !metadata.width || !metadata.height) reject(new Error('This MP4 could not be opened.')); else resolve(metadata); }; video.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Your browser could not preview this MP4. Choose a compatible video.')); }; video.src = url; }
  });
}
export default function WatermarkWorkspace({ kind, logo, siteName, initialMode = 'standard', initialOperation, onResolvedKind }: Props) {
  const { data: session, isPending: sessionPending, refetch: refetchSession } = authClient.useSession();
  const [capabilities, setCapabilities] = useState<Capability[]>([]); const [capabilityError, setCapabilityError] = useState(false);
  const [balance, setBalance] = useState<PublicBalances | null>(null);
  const latestBalanceRequest = useRef<Promise<{ balance: PublicBalances } | { error: unknown }> | undefined>(undefined);
  const pendingBalanceRefreshOwner = useRef<string | undefined>(undefined);
  const [localMedia, setLocalMedia] = useState<{ file: File | null; draft: MediaDraft | null; url: string; metadata: MediaMetadata | null }>({ file: null, draft: null, url: '', metadata: null });
  const { file, draft, url: localUrl, metadata: localMetadata } = localMedia;
  const [mediaRevision, setMediaRevision] = useState(0);
  const [inputArtifact, setInputArtifact] = useState<PublicArtifact | null>(null); const [job, setJob] = useState<PublicJob | null>(null); const [jobs, setJobs] = useState<PublicJob[]>([]);
  const [versionsState, setVersionsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const lastCharge = useRef<{ id: string; status: PublicJob['charge']['status'] } | null>(null);
  const [mode, setMode] = useState<'standard' | 'pro' | 'background' | 'object'>(initialOperation === 'object-removal' ? 'object' : initialOperation === 'background-removal' ? 'background' : initialMode); const [fixedArea, setFixedArea] = useState(false); const [refining, setRefining] = useState(false);
  const [selectedBackground, setSelectedBackground] = useState<BackgroundChoice>(TRANSPARENT_BACKGROUND);
  const [quoteState, dispatchQuote] = useReducer(quoteReducer, { phase: 'idle' });
  const quote = 'quote' in quoteState ? quoteState.quote : null;
  const uncertainSubmission = quoteState.phase === 'uncertain';
  const quoteStatus = quoteState.phase === 'preparing' ? quoteState.message : '';
  const quoteFailed = quoteState.phase === 'failed';
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [tool, setTool] = useState<'brush' | 'eraser'>('brush'); const [brushSize, setBrushSize] = useState(36); const [showSelection, setShowSelection] = useState(true); const [hasSelection, setHasSelection] = useState(false); const [undoToken, setUndoToken] = useState(0);
  const [view, setView] = useState<'original' | 'result' | 'compare'>('original'); const [zoom, setZoom] = useState(100); const [panMode, setPanMode] = useState(false); const [spacePanning, setSpacePanning] = useState(false); const [isPanning, setIsPanning] = useState(false); const [loadingDraft, setLoadingDraft] = useState(true);
  const [accountReady, setAccountReady] = useState(false); const [needsSignIn, setNeedsSignIn] = useState(false);
  const [preparation, dispatchPreparation] = useReducer(preparationReducer, { phase: 'idle' });
  const preparationStatus = preparation.phase === 'working' ? preparation.message : '';
  const preparationFailed = preparation.phase === 'failed';
  const uploadProgress = preparation.phase === 'working' ? preparation.progress : 0;
  const [preparationAttempt, setPreparationAttempt] = useState(0);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [selectionRevision, setSelectionRevision] = useState(0); const [selectionEditing, setSelectionEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null); const downloadLink = useRef<HTMLAnchorElement>(null); const mask = useRef<MaskEditorHandle>(null); const imageScrollRef = useRef<HTMLDivElement>(null); const panDragRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null); const submitLock = useRef(false); const requests = useRef(new Set<XMLHttpRequest>()); const maskRequests = useRef(new Set<XMLHttpRequest>()); const currentQuoteKey = useRef<{ quoteId: string; key: string; scope?: string } | null>(null);
  const uploadGeneration = useRef(0); const quoteGeneration = useRef(0); const viewGeneration = useRef(0); const readingFile = useRef(false); const restartUpload = useRef(false);
  const analyticsQuoteRef = useRef<HTMLDivElement>(null);
  const analyticsTool = useRef('');
  const analyticsNewResult = useRef('');
  const automaticPreviewRefresh = useRef(new Set<string>());
  const preparedMask = useRef<{ scope: string; artifact: PublicArtifact } | null>(null);
  const ownerId = session?.user?.id; const activeOwner = useRef(ownerId); activeOwner.current = ownerId;
  const operation: Operation = refining ? 'image-refine' : kind === 'video' ? 'video-watermark' : mode === 'object' ? 'object-removal' : mode === 'background' ? 'background-removal' : mode === 'pro' ? 'image-watermark-pro' : 'image-watermark';
  const currentCapability = capabilities.find(value => value.operation === operation);
  const uploadLimit = formatLauncherLimit(currentCapability?.maxBytes ?? operationCatalog[operation].capability.maxBytes);
  const videoLimits = operationCatalog['video-watermark'].capability;
  const backgroundOperation = operation === 'background-removal';
  const objectOperation = operation === 'object-removal';
  const capability = capabilities.find(value => value.operation === operation);
  const currentArtifact = refining && job?.result ? job.result : inputArtifact;
  const metadata = currentArtifact?.metadata ?? localMetadata;
  const previewUrl = currentArtifact?.previewUrl ?? localUrl;
  const readyResult = job?.status === 'READY' && !!job.result;
  const processing = !!job && jobIsActive(job.status);
  const selectedMedia = !!previewUrl;
  const canOperate = capability?.enabled === true;
  const quoteBalance = quote ? balanceForQuote(balance, quote.unit) : undefined;
  const balanceInsufficient = !!quote && quoteBalance !== undefined && quoteBalance < quote.amount;
  const editingLocked = !!busy || uncertainSubmission || processing || job?.status === 'UNKNOWN';
  const panning = zoom > 100 && (panMode || spacePanning);
  const needsMask = objectOperation || refining || kind === 'video' && fixedArea;
  const parentJobId = refining ? job?.id : undefined;
  const quoteScope = JSON.stringify([ownerId, currentArtifact?.id, operation, parentJobId, needsMask, selectionRevision]);
  const activeQuoteScope = useRef(quoteScope); activeQuoteScope.current = quoteScope;
  const failedRefinement = !refining && job?.operation === 'image-refine' && ['FAILED', 'REFUNDED', 'EXPIRED'].includes(job.status);

  useEffect(() => {
    if (sessionPending || !accountReady || loadingDraft || analyticsTool.current === operation) return;
    if (trackEvent('tool_open', { ...operationAnalytics(operation), ...analyticsSource() })) analyticsTool.current = operation;
  }, [sessionPending, accountReady, loadingDraft, operation]);
  useEffect(() => {
    if (!quote || Date.parse(quote.expiresAt) <= Date.now() || uncertainSubmission) return;
    return observeAnalyticsExposure(analyticsQuoteRef.current, 'quote_view', { ...operationAnalytics(quote.operation), credit_unit: quote.unit, credit_amount: quote.amount, balance_state: quoteBalance === undefined ? 'unknown' : balanceInsufficient ? 'insufficient' : 'sufficient' }, quote.id);
  }, [quote, quoteBalance, balanceInsufficient, uncertainSubmission]);
  useEffect(() => {
    if (job?.status === 'READY' && job.result && analyticsNewResult.current !== job.id) trackOnce('result_reopen', operationAnalytics(job.operation), String(performance.timeOrigin) + ':' + viewGeneration.current + ':' + job.id);
  }, [job, mediaRevision]);

  function invalidateQuote() {
    quoteGeneration.current += 1;
    for (const request of maskRequests.current) request.abort();
    maskRequests.current.clear();
    currentQuoteKey.current = null;
    dispatchQuote({ type: 'reset' });
  }
  useEffect(() => {
    if (zoom <= 100) { setPanMode(false); setSpacePanning(false); setIsPanning(false); panDragRef.current = null; }
  }, [zoom]);
  useEffect(() => {
    if (kind !== 'image' || zoom <= 100) return;
    const isInteractiveTarget = (target: EventTarget | null) =>
      target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, button, a, summary, [role="button"], [contenteditable="true"]'));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || isInteractiveTarget(event.target)) return;
      event.preventDefault();
      setSpacePanning(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePanning(false);
    };
    const onBlur = () => setSpacePanning(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur); };
  }, [kind, zoom]);
  function selectionStarted() { if (submitLock.current || uncertainSubmission) return; invalidateQuote(); setSelectionEditing(true); setSelectionRevision(value => value + 1); }
  function selectionChanged(selected: boolean) { if (submitLock.current || uncertainSubmission) return; invalidateQuote(); setHasSelection(selected); setSelectionEditing(false); setSelectionRevision(value => value + 1); }
  function stopPreparation() { uploadGeneration.current += 1; for (const request of requests.current) request.abort(); dispatchPreparation({ type: 'reset' }); }

  useEffect(() => {
    if (!quote || uncertainSubmission) return;
    const timeout = setTimeout(() => { if (!submitLock.current && currentQuoteKey.current?.quoteId === quote.id) { invalidateQuote(); setQuoteAttempt(value => value + 1); } }, Math.max(0, Date.parse(quote.expiresAt) - Date.now()) + 5);
    return () => clearTimeout(timeout);
  }, [quote, uncertainSubmission]);
  useEffect(() => { if (job?.status === 'READY') setView('result'); }, [job?.status]);
  useEffect(() => () => { if (localUrl) URL.revokeObjectURL(localUrl); }, [localUrl]);
  useEffect(() => () => { uploadGeneration.current += 1; quoteGeneration.current += 1; latestBalanceRequest.current = undefined; for (const request of requests.current) request.abort(); }, []);
  const refreshCapabilities = useCallback(async () => { try { const data = await workspaceApi<{ operations: Capability[] }>('/capabilities'); setCapabilities(data.operations); setCapabilityError(false); } catch { setCapabilityError(true); } }, []);
  const refreshAccount = useCallback(() => {
    if (!ownerId || activeOwner.current !== ownerId) return;
    const request = workspaceApi<PublicBalances>('/me').then(
      balance => ({ balance }),
      (error: unknown) => ({ error }),
    );
    latestBalanceRequest.current = request;
    void request.then(result => {
      if (activeOwner.current === ownerId && latestBalanceRequest.current === request) {
        setBalance('balance' in result ? result.balance : null);
      }
    });
    return request;
  }, [ownerId]);
  useEffect(() => {
    if (!ownerId) return;
    const refresh = () => {
      if (submitLock.current) {
        void refreshAccount();
        return;
      }
      pendingBalanceRefreshOwner.current = ownerId;
      quoteGeneration.current += 1;
      setQuoteAttempt(value => value + 1);
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('benefits:changed', refresh);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('benefits:changed', refresh); };
  }, [ownerId, refreshAccount]);
  const refreshJobs = useCallback(async () => { if (!ownerId) return; const response = await workspaceApi<{ jobs: PublicJob[] }>('/jobs'); if (activeOwner.current === ownerId) setJobs(response.jobs); return response.jobs; }, [ownerId]);
  function acceptJob(next: PublicJob) { if (observeAnalyticsJob(next)) analyticsNewResult.current = next.id; onResolvedKind?.(next.operation === 'video-watermark' ? 'video' : 'image'); setJob(next); if (next.input) setInputArtifact(next.input); if (next.operation === 'image-watermark-pro') setMode('pro'); else if (next.operation === 'object-removal') setMode('object'); else if (next.operation === 'background-removal') setMode('background'); else if (next.operation === 'image-watermark' || next.operation === 'image-refine') setMode('standard'); setJobs(previous => [next, ...previous.filter(value => value.id !== next.id)]); }
  useEffect(() => setSelectedBackground(TRANSPARENT_BACKGROUND), [job?.id]);
  const refreshCurrentJob = useCallback(async (id: string) => { const revision = viewGeneration.current; const owner = activeOwner.current; const next = await workspaceApi<PublicJob>(`/jobs/${encodeURIComponent(id)}`); if (revision === viewGeneration.current && owner === activeOwner.current) acceptJob(next); return next; }, []);
  useEffect(() => {
    let cancelled = false;
    void refreshCapabilities();
    async function restore() {
      try {
        const pending = sessionStorage.getItem(confirmationPointer(kind));
        if (pending) { const saved = JSON.parse(pending) as { quote: PublicQuote; key: string }; if (saved.quote?.id && saved.key) { currentQuoteKey.current = { quoteId: saved.quote.id, key: saved.key }; dispatchQuote({ type: 'restore', quote: saved.quote }); } }
        await cleanExpiredMediaDrafts();
        const existing = await readMediaDraft(kind, ownerId);
        if (!cancelled && existing) { setLocalMedia({ draft: existing, file: existing.file, url: URL.createObjectURL(existing.file), metadata: null }); const info = await readLocalMetadata(existing.file, kind); if (!cancelled) setLocalMedia(previous => ({ ...previous, metadata: info })); }
      } catch (cause) { if (!cancelled) setNotice(displayError(cause)); }
      finally { if (!cancelled) setLoadingDraft(false); }
    }
    void restore(); return () => { cancelled = true; };
  }, [kind, refreshCapabilities]);
  useEffect(() => {
    let cancelled = false; setAccountReady(false);
    if (sessionPending) return;
    if (!ownerId) { setBalance(null); setAccountReady(true); return; }
    setNeedsSignIn(false); void refreshAccount();
    const id = new URLSearchParams(window.location.search).get('job');
    const restore = id ? refreshCurrentJob(id).catch(cause => { if (!cancelled) { flowError('result_recovery', 'result_unavailable', id); setError(displayError(cause)); } }) : Promise.resolve();
    void restore.finally(() => { if (!cancelled) setAccountReady(true); });
    return () => { cancelled = true; };
  }, [ownerId, sessionPending, refreshAccount, refreshCurrentJob]);
  const jobId = job?.id;
  const jobStatus = job?.status;
  const chargeStatus = job?.charge?.status;
  useEffect(() => {
    const previous = lastCharge.current;
    lastCharge.current = jobId && chargeStatus ? { id: jobId, status: chargeStatus } : null;
    if (previous?.id === jobId && previous?.status !== chargeStatus) void refreshAccount();
  }, [jobId, chargeStatus, refreshAccount]);
  useEffect(() => {
    if (!jobId || !jobStatus || (!jobIsActive(jobStatus) && jobStatus !== 'UNKNOWN') || !ownerId) return;
    let timeout: ReturnType<typeof setTimeout>;
    let running = false;
    let stopped = false;
    let failures = 0;
    const interval = jobStatus === 'UNKNOWN' ? 15_000 : 3_000;
    const visible = () => document.visibilityState !== 'hidden';
    function schedule(milliseconds: number) {
      clearTimeout(timeout);
      if (!stopped && navigator.onLine) timeout = setTimeout(poll, milliseconds);
    }
    async function poll() {
      if (stopped || running || !navigator.onLine) return;
      running = true;
      try {
        const next = await refreshCurrentJob(jobId!);
        if (stopped) return;
        if (failures) setNotice(value => value === disconnectedTaskNotice ? '' : value);
        failures = 0;
        if (jobIsActive(next.status) || next.status === 'UNKNOWN') schedule(visible() ? interval : 30_000);
      } catch (error) {
        if (stopped) return;
        if (error instanceof WorkspaceApiError && [401, 403, 404, 410].includes(error.status)) {
          stopped = true;
          setNotice(displayError(error));
          return;
        }
        failures += 1;
        setNotice(disconnectedTaskNotice);
        schedule(Math.max(visible() ? 0 : 30_000, Math.min(60_000, interval * 2 ** Math.min(5, failures))));
      } finally {
        running = false;
      }
    }
    const reconnect = () => schedule(visible() ? 0 : 30_000);
    schedule(visible() ? interval : 30_000);
    window.addEventListener('online', reconnect);
    document.addEventListener('visibilitychange', reconnect);
    return () => {
      stopped = true;
      clearTimeout(timeout);
      window.removeEventListener('online', reconnect);
      document.removeEventListener('visibilitychange', reconnect);
    };
  }, [jobId, jobStatus, ownerId, refreshCurrentJob]);
  useEffect(() => listenForAuthCompletion({
    target: window,
    channel: typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('clearmark-auth'),
    once: false,
    confirm: async () => Boolean((await authClient.getSession()).data?.user),
    onRejected: () => setError('Google sign-in could not be confirmed. Please try again.'),
    onConfirmed: async () => {
      await refetchSession(); setNeedsSignIn(false);
      setPreparationAttempt(value => value + 1); setQuoteAttempt(value => value + 1);
      setNotice('Signed in. We will prepare your file automatically. Click the processing button when you are ready.');
    },
  }), [refetchSession]);

  useEffect(() => {
    if (!ownerId || !accountReady || loadingDraft || uncertainSubmission || needsSignIn || inputArtifact || job || (!file && !sessionStorage.getItem(uploadPointer(kind)))) return;
    let cancelled = false; const generation = ++uploadGeneration.current;
    const current = () => !cancelled && generation === uploadGeneration.current && activeOwner.current === ownerId;
    const context: UploadContext = { current, stage: value => { if (current()) dispatchPreparation({ type: 'stage', message: value }); }, progress: value => { if (current()) dispatchPreparation({ type: 'progress', value }); } };
    dispatchPreparation({ type: 'start', message: 'Preparing your file' });
    async function prepare() {
      try {
        const savedId = sessionStorage.getItem(uploadPointer(kind));
        let artifact: PublicArtifact;
        if (savedId) {
          context.stage('Checking your file');
          const saved = await workspaceApi<PublicUpload>(`/uploads/${encodeURIComponent(savedId)}`);
          if (!current()) return;
          if (saved.status === 'created') { restartUpload.current = true; throw new Error('The previous upload did not finish. Try again to upload your local file.'); }
          artifact = await waitForUpload(savedId, context, true, saved);
        } else {
          if (!file) throw new Error('Choose your file again to continue.');
          context.stage('Uploading your file'); artifact = await uploadBlob(file, kind, context);
        }
        if (!current()) return;
        setInputArtifact(artifact); dispatchPreparation({ type: 'reset' });
        if (draft) { await deleteMediaDraft(draft.id, kind).catch(() => {}); if (current()) setLocalMedia(previous => ({ ...previous, draft: null })); }
      } catch (cause) {
        if (!current()) return;
        flowError('upload', 'upload_failed', `${performance.timeOrigin}:${generation}`); setError(displayError(cause)); dispatchPreparation({ type: 'fail' });
        if (cause instanceof WorkspaceApiError && cause.status === 401) setNeedsSignIn(true);
        if (cause instanceof WorkspaceApiError && [404, 410].includes(cause.status)) restartUpload.current = true;
      }
    }
    void prepare(); return () => { cancelled = true; };
  }, [ownerId, accountReady, loadingDraft, file, mediaRevision, preparationAttempt, uncertainSubmission, needsSignIn]);

  useEffect(() => {
    const generation = ++quoteGeneration.current;
    function takePendingBalanceRefresh() {
      if (!ownerId || pendingBalanceRefreshOwner.current !== ownerId) return false;
      pendingBalanceRefreshOwner.current = undefined;
      return true;
    }
    if (loadingDraft || uncertainSubmission || submitLock.current) {
      if (takePendingBalanceRefresh()) void refreshAccount();
      return;
    }
    currentQuoteKey.current = null; dispatchQuote({ type: 'reset' });
    if (!ownerId || !accountReady || !currentArtifact || !canOperate || processing || readyResult && !refining || failedRefinement || needsSignIn || needsMask && (!hasSelection || selectionEditing)) {
      if (takePendingBalanceRefresh()) void refreshAccount();
      return;
    }
    let cancelled = false;
    const scope = quoteScope; const artifactId = currentArtifact.id;
    const current = () => !cancelled && generation === quoteGeneration.current && activeOwner.current === ownerId && activeQuoteScope.current === scope && !submitLock.current;
    const context: UploadContext = { current, stage: value => { if (current()) dispatchQuote({ type: 'stage', message: value }); } };
    dispatchQuote({ type: 'stage', message: needsMask ? 'Preparing your selection' : 'Calculating cost' });
    const timeout = setTimeout(() => { void (async () => {
      try {
        let maskArtifact: PublicArtifact | undefined;
        if (needsMask) {
          const cached = preparedMask.current;
          if (cached?.scope === scope && Date.parse(cached.artifact.expiresAt) > Date.now()) maskArtifact = cached.artifact;
          else {
            const blob = await mask.current?.exportMask(); if (!current()) return;
            if (!blob) throw new Error('The selection could not be prepared.');
            maskArtifact = await uploadBlob(blob, 'mask', context, artifactId); if (!current()) return;
            preparedMask.current = { scope, artifact: maskArtifact };
          }
        }
        context.stage('Calculating cost');
        const next = await workspaceApi<PublicQuote>('/quotes', { operation, inputArtifactId: artifactId, ...(maskArtifact ? { maskArtifactId: maskArtifact.id } : {}), ...(parentJobId ? { parentJobId } : {}) });
        if (!current()) return;
        if (next.operation !== operation || !canConfirmQuote(next, false)) throw new Error('The processing cost could not be confirmed. Try again.');
        takePendingBalanceRefresh();
        // A newer account refresh can replace this read while the quote waits.
        for (let request = refreshAccount(); request; request = latestBalanceRequest.current) {
          const result = await request;
          if (!current()) return;
          if (request !== latestBalanceRequest.current) continue;
          if ('error' in result) throw result.error;
          currentQuoteKey.current = { quoteId: next.id, key: crypto.randomUUID(), scope };
          dispatchQuote({ type: 'ready', quote: next });
          return;
        }
      } catch (cause) {
        if (!current()) return;
        if (takePendingBalanceRefresh()) void refreshAccount();
        flowError('quote', 'quote_failed', `${performance.timeOrigin}:${generation}`); setError(displayError(cause)); dispatchQuote({ type: 'fail' });
        if (cause instanceof WorkspaceApiError && cause.status === 401) setNeedsSignIn(true);
      }
    })(); }, needsMask ? MASK_QUOTE_DEBOUNCE_MS : 150);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [ownerId, accountReady, loadingDraft, currentArtifact?.id, operation, parentJobId, canOperate, processing, readyResult, refining, failedRefinement, needsMask, hasSelection, selectionEditing, selectionRevision, quoteScope, quoteAttempt, uncertainSubmission, needsSignIn, refreshAccount]);

  async function chooseFile(picked?: File) {
    if (!picked) return;
    if (submitLock.current || uncertainSubmission || processing || job?.status === 'UNKNOWN' || readingFile.current) return;
    readingFile.current = true;
    setBusy('Opening your file');
    const intakeGeneration = uploadGeneration.current;
    const intakeIsCurrent = () => intakeGeneration === uploadGeneration.current && ownerId === activeOwner.current && !submitLock.current;
    const identified = await identifyLauncherMedia(picked, {
      image: capabilities.find(value => value.operation === 'image-watermark')?.maxBytes,
      video: capabilities.find(value => value.operation === 'video-watermark')?.maxBytes,
    });
    if (!intakeIsCurrent()) { readingFile.current = false; setBusy(''); return; }
    if (!identified.ok) { flowError('file', 'invalid_media'); setError(identified.message); readingFile.current = false; setBusy(''); return; }
    const next = identified.file;
    if (identified.kind !== kind) {
      readingFile.current = true; setBusy('Opening your file'); setError('');
      try {
        const metadata = await readLocalMetadata(next, identified.kind);
        if (!intakeIsCurrent()) return;
        if (identified.kind === 'video' && (metadata.durationSeconds ?? 0) > 540) throw new Error('Choose an MP4 no longer than 9 minutes.');
        trackEvent('media_selected', { media_kind: identified.kind });
        await saveMediaDraft(next, identified.kind, '/app', ownerId, { operation });
        if (!intakeIsCurrent()) return;
        window.location.assign(workspacePath(identified.kind));
      } catch (cause) { setError(displayError(cause)); }
      finally { readingFile.current = false; setBusy(''); }
      return;
    }
    readingFile.current = true; const revision = ++viewGeneration.current; stopPreparation(); invalidateQuote();
    setBusy('Opening your file'); setError(''); setNotice('');
    try {
      const info = await readLocalMetadata(next, kind);
      if (revision !== viewGeneration.current) return;
      if (kind === 'video' && (info.durationSeconds ?? 0) > 540) throw new Error('Choose an MP4 no longer than 9 minutes.');
      let stored: MediaDraft | null = null;
      try { stored = await saveMediaDraft(next, kind, '/app', ownerId); } catch { setNotice('This browser cannot keep a recovery draft. Keep this tab open until your file is uploaded.'); }
      if (draft && draft.id !== stored?.id) await deleteMediaDraft(draft.id, kind).catch(() => {});
      trackEvent('media_selected', { ...operationAnalytics(operation), media_kind: kind });
      setLocalMedia({ draft: stored, file: next, url: URL.createObjectURL(next), metadata: info }); setInputArtifact(null); setJob(null); setRefining(false); setHasSelection(false); setSelectionEditing(false); setView('original'); setMediaRevision(value => value + 1); restartUpload.current = false;
      sessionStorage.removeItem(uploadPointer(kind)); window.history.replaceState({}, '', kind === 'image' && mode !== 'standard' ? appOperationPath(mode === 'object' ? 'object-removal' : mode === 'background' ? 'background-removal' : 'image-watermark-pro') : `/app/${kind}`);
    } catch (cause) { if (revision === viewGeneration.current) { flowError('file', 'invalid_media'); setError(displayError(cause)); setPreparationAttempt(value => value + 1); setQuoteAttempt(value => value + 1); } }
    finally { readingFile.current = false; setBusy(''); }
  }
  useEffect(() => {
    if (!backgroundOperation && !objectOperation) return;
    function paste(event: ClipboardEvent) {
      if (editingLocked || (event.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const image = [...(event.clipboardData?.items ?? [])].find(item => item.type.startsWith('image/'))?.getAsFile();
      if (image) { event.preventDefault(); void chooseFile(image); }
    }
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [backgroundOperation, objectOperation, editingLocked, chooseFile]);
  async function signIn() {
    setError('');
    const popup = window.open('about:blank', 'clearmark-google-auth', 'popup=yes,width=520,height=680');
    if (!popup && file && !draft && !inputArtifact) { setError('Allow pop-ups to sign in while keeping this local file, or enable browser storage for draft recovery.'); return; }
    try {
      startAnalyticsLogin();
      const response = await authClient.signIn.social({ provider: 'google', callbackURL: popup ? `${window.location.origin}/auth/popup` : window.location.href, disableRedirect: !!popup });
      if (response.error || (popup && !response.data?.url)) throw new Error('Unable to start Google sign-in. Please try again.');
      if (popup && response.data?.url) popup.location.href = response.data.url;
    } catch (cause) { popup?.close(); flowError('auth', 'sign_in_failed'); setError(displayError(cause)); }
  }
  async function signOut() { await clearMediaDrafts().catch(() => {}); sessionStorage.removeItem(uploadPointer('image')); sessionStorage.removeItem(uploadPointer('video')); sessionStorage.removeItem(confirmationPointer('image')); sessionStorage.removeItem(confirmationPointer('video')); await authClient.signOut(); window.location.replace(`/app/${kind}`); }
  async function discardDraft() {
    if (editingLocked) return; viewGeneration.current += 1; stopPreparation(); invalidateQuote();
    if (draft) await deleteMediaDraft(draft.id, kind).catch(() => {});
    setLocalMedia({ draft: null, file: null, url: '', metadata: null }); setInputArtifact(null); setJob(null); setNotice('Local draft removed from this browser.');
    sessionStorage.removeItem(uploadPointer(kind));
  }
  async function waitForUpload(id: string, context: UploadContext, media: boolean, initial?: PublicUpload): Promise<PublicArtifact> {
    for (let attempt = 0; attempt < 180; attempt += 1) {
      if (!context.current()) throw new Error('Preparation superseded');
      const uploaded = attempt === 0 && initial ? initial : await workspaceApi<PublicUpload>(`/uploads/${encodeURIComponent(id)}`);
      if (!context.current()) throw new Error('Preparation superseded');
      if (uploaded.status === 'failed') {
        if (media) { restartUpload.current = true; }
        throw new Error(uploaded.error ?? 'This file is not compatible. Choose another file.');
      }
      if (uploaded.status === 'ready' && uploaded.artifact) { if (media && wasAnalyticsTracked('upload_start', id)) trackOnce('upload_ready', operationAnalytics(operation), id); return uploaded.artifact; }
      await delay(2000);
    }
    throw new Error('Your file is still being checked. Try again to continue checking the same upload.');
  }
  async function uploadBlob(blob: Blob, uploadKind: 'image' | 'video' | 'mask', context: UploadContext, inputArtifactId?: string): Promise<PublicArtifact> {
    const created = await workspaceApi<{ id: string; uploadUrl: string }>('/uploads', { kind: uploadKind, contentType: blob.type, byteSize: blob.size, ...(inputArtifactId ? { inputArtifactId } : {}) });
    if (!context.current()) throw new Error('Preparation superseded');
    if (uploadKind !== 'mask') { sessionStorage.setItem(uploadPointer(kind), created.id); }
    await new Promise<void>((resolve, reject) => {
      const request = new XMLHttpRequest(); requests.current.add(request); if (uploadKind === 'mask') maskRequests.current.add(request); request.open('PUT', created.uploadUrl); request.setRequestHeader('Content-Type', blob.type);
      request.upload.onprogress = event => { if (event.lengthComputable && context.current()) context.progress?.(Math.round(event.loaded / event.total * 100)); };
      request.onloadend = () => { requests.current.delete(request); maskRequests.current.delete(request); };
      request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : reject(new Error('The upload could not finish. Your local file is still available.'));
      request.timeout = 300000; request.ontimeout = () => reject(new Error('The upload timed out. Your file has not been processed. Please try again.'));
      request.onerror = () => reject(new Error('Connection interrupted while uploading. Try the upload again.')); request.onabort = () => reject(new Error('Upload stopped. Your file has not been processed.')); if (uploadKind !== 'mask') trackOnce('upload_start', operationAnalytics(operation), created.id); request.send(blob);
    });
    if (!context.current()) throw new Error('Preparation superseded');
    await workspaceApi(`/uploads/${encodeURIComponent(created.id)}/complete`, {});
    if (!context.current()) throw new Error('Preparation superseded');
    context.stage(uploadKind === 'mask' ? 'Checking your selection' : 'Checking your file');
    return waitForUpload(created.id, context, uploadKind !== 'mask');
  }
  function retryPreparation() {
    if (editingLocked) return; setError('');
    if (preparationFailed || !currentArtifact) {
      if (restartUpload.current) { sessionStorage.removeItem(uploadPointer(kind)); restartUpload.current = false; }
      dispatchPreparation({ type: 'reset' }); setPreparationAttempt(value => value + 1);
    } else { invalidateQuote(); setQuoteAttempt(value => value + 1); }
  }
  async function confirmProcessing() {
    if (!ownerId || !quote || submitLock.current || !canSubmitConfirmation(quote, !!busy, balanceInsufficient || quoteBalance === undefined, uncertainSubmission)) return;
    const key = currentQuoteKey.current; if (!key || key.quoteId !== quote.id) return;
    if (!uncertainSubmission && (key.scope !== activeQuoteScope.current || selectionEditing || preparationStatus || quoteStatus)) return;
    if (!uncertainSubmission) trackOnce('process_submit', { ...operationAnalytics(quote.operation), credit_unit: quote.unit, credit_amount: quote.amount }, key.key);
    submitLock.current = true; dispatchQuote({ type: 'submit' }); setBusy('Confirming your task'); setError('');
    try {
      try { sessionStorage.setItem(confirmationPointer(kind), JSON.stringify({ quote, key: key.key, ownerId })); } catch { setNotice('Keep this tab open until the task is confirmed. This browser cannot save confirmation recovery.'); }
      const next = await workspaceApi<PublicJob>('/jobs', { quoteId: quote.id, idempotencyKey: key.key }); analyticsNewResult.current = next.id; trackAcceptedJob(next); acceptJob(next); dispatchQuote({ type: 'accepted' }); setRefining(false); setHasSelection(false); mask.current?.clear(); setView('result'); window.history.replaceState({}, '', `/app/${kind}?job=${encodeURIComponent(next.id)}`); await refreshAccount();
      try { sessionStorage.removeItem(confirmationPointer(kind)); } catch { /* The accepted task is already persisted on the server. */ }
    } catch (cause) {
      flowError('submit', cause instanceof WorkspaceApiError && cause.code ? cause.code.toLowerCase() : 'confirmation_unknown', key.key);
      if (!(cause instanceof WorkspaceApiError) || cause.status === 408 || cause.status >= 500 || uncertainSubmission && !['quote_expired', 'quote_changed', 'insufficient_balance'].includes(cause.code ?? '')) { dispatchQuote({ type: 'uncertain' }); setError(cause instanceof WorkspaceApiError && cause.status === 401 ? 'Sign in again to check this same submission. It will not create a second charge.' : 'The connection ended before confirmation arrived. Check this submission using the same confirmation; it will not create a second charge.'); if (cause instanceof WorkspaceApiError && cause.status === 401) setNeedsSignIn(true); }
      else {
        try { sessionStorage.removeItem(confirmationPointer(kind)); } catch { /* No processing was admitted. */ }
        dispatchQuote({ type: 'rejected' }); setError(displayError(cause));
        if (cause.status === 401) setNeedsSignIn(true);
        if (['quote_expired', 'quote_changed', 'insufficient_balance'].includes(cause.code ?? '')) { invalidateQuote(); setQuoteAttempt(value => value + 1); void refreshAccount(); }
      }
    } finally { submitLock.current = false; setBusy(''); }
  }
  async function download() {
    if (!job || busy) return; setBusy('Preparing your download'); setError('');
    try { const signed = await workspaceApi<{ url: string; expiresAt: string; filename?: string }>(`/jobs/${encodeURIComponent(job.id)}/download`); if (job.operation === 'background-removal' && selectedBackground.color) { await downloadWithBackground(signed.url, selectedBackground.color); trackEvent('download_started', { ...operationAnalytics(job.operation), download_action: 'save' }); return; } const anchor = downloadLink.current; if (!anchor) throw new Error('The download could not start. Please try again.'); anchor.href = signed.url; anchor.download = signed.filename ?? (kind === 'video' ? 'watermark-removed-video.mp4' : job.result?.metadata.contentType === 'image/png' ? job.operation === 'object-removal' ? 'object-removed-image.png' : 'background-removed-image.png' : 'watermark-removed-image.jpg'); anchor.click(); trackEvent('download_started', { ...operationAnalytics(job.operation), download_action: 'save' }); }
    catch (cause) { flowError('download', cause instanceof WorkspaceApiError && cause.status === 410 ? 'expired' : 'download_unavailable'); setError(displayError(cause)); if (cause instanceof WorkspaceApiError && cause.status === 410) setJob(previous => previous ? { ...previous, status: 'EXPIRED' } : previous); } finally { setBusy(''); }
  }
  function startRefinement() { if (editingLocked || !job || !canRefineResult(job)) return; invalidateQuote(); setRefining(true); setHasSelection(false); setSelectionEditing(false); setView('result'); setError(''); }
  function cancelRefinement() { if (editingLocked) return; invalidateQuote(); setRefining(false); mask.current?.clear(); setHasSelection(false); setSelectionEditing(false); }
  function selectRecent(next: PublicJob) { if (editingLocked) return; viewGeneration.current += 1; analyticsNewResult.current = ''; stopPreparation(); invalidateQuote(); acceptJob(next); setLocalMedia(previous => ({ ...previous, file: null, url: '', metadata: null })); setMediaRevision(value => value + 1); setRefining(false); setHasSelection(false); setSelectionEditing(false); setView('result'); setError(''); window.history.replaceState({}, '', `/app/${kind}?job=${encodeURIComponent(next.id)}`); void refreshCurrentJob(next.id).catch(cause => setError(displayError(cause))); }
  function openVersions() {
    if (versionsState === 'loading') return;
    setVersionsState('loading');
    void refreshJobs().then(() => setVersionsState('ready'), () => setVersionsState('error'));
  }
  const resultSrc = job?.result?.previewUrl;
  const imageSrc = refining ? resultSrc ?? previewUrl : readyResult && view !== 'original' ? resultSrc ?? previewUrl : previewUrl;
  const previousVersions = useMemo(() => job && versionsState === 'ready' ? relatedReadyVersions(job, jobs) : [], [job, jobs, versionsState]);
  const actionLabel = refining ? 'Refine image' : objectOperation ? 'Remove object' : backgroundOperation ? 'Remove background' : 'Remove watermarks';
  const creditsOrdersHref = kind === 'video' ? `/app/credits?returnTo=${encodeURIComponent(workspacePath(kind))}` : '/app/credits';
  const submissionDisabled = !canSubmitConfirmation(quote, !!busy, balanceInsufficient || quoteBalance === undefined, uncertainSubmission) || !uncertainSubmission && (!!preparationStatus || !!quoteStatus || selectionEditing || needsMask && !hasSelection || !canOperate || balance?.walletMode === 'unified' && !balance.admissionEnabled);
  const actionBlock = <div className="workspace-action-block">
    {(preparationStatus || quoteStatus) && <p className="workspace-preparation-status" role="status" aria-live="polite"><LoaderCircle className="workspace-spinner" size={17} />{preparationStatus || quoteStatus}</p>}
    {preparationStatus === 'Uploading your file' && <progress aria-label="File upload progress" max={100} value={uploadProgress} />}
    {quote && <div className="workspace-inline-quote" ref={analyticsQuoteRef} aria-label="Processing cost"><strong>{creditLabel(quote.amount, quote.unit)}</strong><dl><div><dt>Your balance</dt><dd>{quoteBalance === undefined ? 'Checking…' : creditLabel(quoteBalance, quote.unit)}</dd></div><div><dt>Output</dt><dd>{quote.expectedOutput.format ?? (kind === 'video' ? 'MP4' : 'JPG')}{quote.expectedOutput.width ? ` · ${quote.expectedOutput.width} × ${quote.expectedOutput.height}` : ''}</dd></div></dl></div>}
    {balanceInsufficient && !uncertainSubmission && <p className="workspace-error" role="alert">You do not have enough {quote?.unit === 'credits' ? 'Credits' : quote?.unit === 'freeUses' ? 'free image uses' : quote?.unit === 'purchasedImageCredits' ? 'purchased image credits' : 'processing credits'}. No processing has started.{quote?.unit === 'processingCredits' ? ' Ask an administrator to allocate processing credits.' : ''}</p>}
    {quote?.unit === 'credits' && balanceInsufficient && !uncertainSubmission ? <p className="workspace-small"><a href={creditsOrdersHref}>Credits & orders</a></p> : kind === 'image' && mode !== 'pro' && !refining && balanceInsufficient && !uncertainSubmission && <p className="workspace-small"><a className="workspace-image-use-link" href={imageCreditPurchaseHref()} target="_blank" rel="noopener noreferrer">Buy image credits</a> in a new tab, then return to this image.</p>}
    {uncertainSubmission && <p className="workspace-small">Check the same submission to recover its confirmation. This does not create another charge.</p>}
    {needsMask && !hasSelection && !uncertainSubmission && !preparationStatus && <p className="workspace-small">{refining ? 'Paint over the remaining watermark.' : objectOperation ? 'Brush or lasso over the object.' : 'Draw an area over the watermark.'} The cost will update automatically.</p>}
    <button className="button button-primary" type="button" onClick={() => void (!session?.user || needsSignIn ? signIn() : confirmProcessing())} disabled={!session?.user || needsSignIn ? !!busy || sessionPending : submissionDisabled}>{busy ? <LoaderCircle className="workspace-spinner" size={18} /> : refining ? <Brush size={18} /> : <ArrowRight size={18} />}{busy || (!session?.user || needsSignIn ? 'Sign in to continue' : uncertainSubmission ? 'Check submission' : quote ? `${actionLabel} · ${creditLabel(quote.amount, quote.unit)}` : actionLabel)}</button>
    {(preparationFailed || quoteFailed) && !uncertainSubmission && !needsSignIn && <button className="button button-ghost" type="button" onClick={retryPreparation} disabled={editingLocked}><RefreshCw size={16} />Try again</button>}
    {!uncertainSubmission && <p className="workspace-small">File checks are automatic and use no credits. Credits are reserved only when you click {actionLabel}.</p>}
  </div>;

  async function selectOperation(next: ProductOperation) {
    if (editingLocked || processing || job?.status === 'UNKNOWN' || next === operation) return;
    if (next === 'image-refine') { startRefinement(); return; }
    if (kind === 'image' && (next === 'image-watermark' || next === 'image-watermark-pro' || next === 'background-removal' || next === 'object-removal')) {
      invalidateQuote(); setRefining(false); setMode(next === 'object-removal' ? 'object' : next === 'background-removal' ? 'background' : next === 'image-watermark-pro' ? 'pro' : 'standard');
      setJob(null); setHasSelection(false); setSelectionEditing(false); setError('');
      window.history.replaceState({}, '', appOperationPath(next)); return;
    }
    setBusy('Opening operation'); setError('');
    try {
      let source = file;
      if (!source && inputArtifact?.previewUrl) {
        const response = await fetch(inputArtifact.previewUrl);
        if (!response.ok) throw new Error('The original file could not be reopened. Choose it again to use another operation.');
        const blob = await response.blob();
        source = new File([blob], kind === 'image' ? 'original-image' : 'original-video.mp4', { type: blob.type });
      }
      if (source) await saveMediaDraft(source, kind, '/app', ownerId);
      window.location.assign(appOperationPath(next));
    } catch (cause) { setError(displayError(cause)); setBusy(''); }
  }
  return <AppShell kind={kind} logo={logo} siteName={siteName} operation={operation}
    locked={editingLocked || processing || job?.status === 'UNKNOWN'}
    onOperation={next => void selectOperation(next)}
    onFileDrop={file => void chooseFile(file)}
    account={<WorkspaceAccount user={session?.user} pending={sessionPending} balances={balance} signIn={signIn} signOut={signOut} />}
    >
    <a ref={downloadLink} className="sr-only" tabIndex={-1} aria-hidden="true">Download current result</a>

        <a className="workspace-back" href={kind === 'image' ? '/#tool' : '/video-watermark-remover'}><ArrowLeft size={16} />Back to website</a>
        <div className="workspace-title"><div><h1>{refining ? 'Refine Your Image' : workspaceToolLabel(operation)}</h1><p>{refining ? 'Paint only over the remaining watermark. Your previous version stays available.' : readyResult ? 'Check the result before downloading.' : kind === 'video' ? 'Choose a video, adjust the area if needed, and remove watermarks in one click.' : 'Choose an image. We check the file and show its cost automatically.'}</p></div>{balance && <div className="workspace-balances">{balance.walletMode === 'unified' ? <><span>{balance.credits} Credits</span>{!balance.admissionEnabled && <span role="status">New processing is paused. Your balance and existing tasks are retained.</span>}<a className="workspace-image-use-link" href="/app/credits">Credits & orders</a></> : <>{kind === 'image' && <><span>{balance.freeUses} free image uses</span><span>Purchased image credits {balance.purchasedImageCredits ?? 0} · Standard, background and object</span></>}<span>{balance.processingCredits} processing credits</span>{kind === 'image' && mode === 'standard' && !refining && <a className="workspace-image-use-link" href={imageCreditPurchaseHref()} target="_blank" rel="noopener noreferrer">Buy image credits</a>}</>}</div>}</div>
        {kind === 'video' && <p className="workspace-small">{balance?.walletMode === 'unified' ? 'Video processing uses your Credits balance. File checks use no Credits. Review the quoted cost and click Remove watermarks to start processing.' : 'Video processing uses administrator-allocated processing credits. Free image uses and purchased image credits do not apply. File checks use no credits. Review the quoted cost and click Remove watermarks to start processing.'}</p>}
        <input className="sr-only" ref={input} type="file" aria-label="Upload file to workspace" disabled={editingLocked} accept="image/jpeg,image/png,image/webp,video/mp4" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void chooseFile(file); }} />
        {error && <div className="workspace-error" role="alert"><Info size={18} /><p>{error}</p><button type="button" aria-label="Dismiss error" onClick={() => setError('')}><X size={17} /></button></div>}
        {notice && <div className="workspace-notice" role="status"><Info size={17} /><p>{notice}</p><button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={16} /></button></div>}
        {!canOperate && capabilities.length > 0 && <p className="workspace-notice" role="status">{capability?.reason ?? 'This operation is unavailable. Your file is retained; choose another operation.'}</p>}
        {capabilityError && <div className="workspace-notice">Processing availability could not be loaded.<button type="button" onClick={() => void refreshCapabilities()}>Try again</button></div>}
        {loadingDraft ? <div className="workspace-empty"><LoaderCircle className="workspace-spinner" size={28} /><p>Opening your workspace…</p></div> : !selectedMedia && !uncertainSubmission && !preparationStatus && !preparationFailed ? <div className="workspace-empty"><CloudUpload size={42} /><h2>Choose a file</h2><p>{kind === 'video' ? `MP4 · ${currentCapability?.requiredFps ?? videoLimits.requiredFps} fps · up to ${Math.round((currentCapability?.maxDurationSeconds ?? videoLimits.maxDurationSeconds) / 60)} minutes · ${uploadLimit}` : `JPG, PNG or WebP · up to ${uploadLimit}`}</p><button className="button button-primary" type="button" onClick={() => input.current?.click()}><CloudUpload size={20} />Upload file</button><small>File checks are automatic. You choose when to process.</small><a className="workspace-text-button" href={workspacePath(kind === 'video' ? 'image' : 'video')}>{kind === 'video' ? 'Switch to image tool' : 'Switch to video tool'}</a></div> : <>
          <div className="workspace-editor-grid">
            <section className="workspace-stage-panel" aria-label="Media editor">
              {kind === 'image' && <div className="workspace-stage-toolbar"><div className="workspace-view-tabs" aria-label="Image view">{(['original', 'result', 'compare'] as const).map(value => <button key={value} type="button" aria-pressed={view === value} disabled={!readyResult || refining} onClick={() => setView(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}</div><div className="workspace-zoom"><button type="button" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(50, value - 25))}><ZoomOut size={17} /></button><span>{zoom}%</span><button type="button" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(300, value + 25))}><ZoomIn size={17} /></button><button type="button" onClick={() => setZoom(100)}>Fit</button><button type="button" aria-label="Pan zoomed image" aria-pressed={panMode} disabled={zoom <= 100} onClick={() => setPanMode(value => !value)}><Hand size={16} /></button></div></div>}
              {kind === 'image' && metadata && <div ref={imageScrollRef} className={`workspace-image-scroll ${view === 'compare' && readyResult && !refining ? 'is-comparing' : ''}${panning || (zoom > 100 && !refining && !(objectOperation && !readyResult)) ? ' is-pannable' : ''}${isPanning ? ' is-panning' : ''}`} onPointerDown={event => {
                if (event.target instanceof Element && event.target.closest('input, button, a, select, textarea')) return;
                const canDragPan = panning || (zoom > 100 && !refining && !(objectOperation && !readyResult));
                const container = imageScrollRef.current;
                if (!canDragPan || !container || event.button !== 0) return;
                event.preventDefault();
                container.setPointerCapture(event.pointerId);
                panDragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: container.scrollLeft, top: container.scrollTop };
                setIsPanning(true);
              }} onPointerMove={event => {
                const drag = panDragRef.current;
                const container = imageScrollRef.current;
                if (!drag || !container || drag.pointerId !== event.pointerId) return;
                container.scrollLeft = drag.left - (event.clientX - drag.x);
                container.scrollTop = drag.top - (event.clientY - drag.y);
              }} onPointerUp={event => {
                const drag = panDragRef.current;
                const container = imageScrollRef.current;
                if (!drag || drag.pointerId !== event.pointerId) return;
                if (container?.hasPointerCapture(event.pointerId)) container.releasePointerCapture(event.pointerId);
                panDragRef.current = null;
                setIsPanning(false);
              }} onPointerCancel={event => {
                const drag = panDragRef.current;
                const container = imageScrollRef.current;
                if (!drag || drag.pointerId !== event.pointerId) return;
                if (container?.hasPointerCapture(event.pointerId)) container.releasePointerCapture(event.pointerId);
                panDragRef.current = null;
                setIsPanning(false);
              }}><div style={{ width: zoom === 100 ? '100%' : `${zoom}%`, minWidth: zoom === 100 ? undefined : `${zoom}%` }}>{view === 'compare' && readyResult && !refining ? <ImageCompareView originalSrc={previewUrl} resultSrc={resultSrc ?? previewUrl} backgroundColor={backgroundOperation ? selectedBackground.color : undefined} onImageError={backgroundOperation && job ? () => { if (automaticPreviewRefresh.current.has(job.id)) return; automaticPreviewRefresh.current.add(job.id); void refreshCurrentJob(job.id).catch(cause => setError(displayError(cause))); } : undefined} /> : objectOperation && !readyResult ? <ObjectMaskEditor ref={mask} src={localUrl || previewUrl} width={metadata.width} height={metadata.height} revision={mediaRevision} disabled={editingLocked || panning} onSelection={selectionChanged} onSelectionStart={selectionStarted} /> : <ImageMaskEditor key={`${currentArtifact?.id ?? draft?.id ?? 'local'}:${refining}`} ref={mask} src={imageSrc} width={refining ? job?.result?.metadata.width ?? metadata.width : metadata.width} height={refining ? job?.result?.metadata.height ?? metadata.height : metadata.height} editable={refining} backgroundColor={backgroundOperation && readyResult && view !== 'original' ? selectedBackground.color : undefined} onPreviewError={backgroundOperation && readyResult && view === 'result' && job ? () => { if (automaticPreviewRefresh.current.has(job.id)) return; automaticPreviewRefresh.current.add(job.id); void refreshCurrentJob(job.id).catch(cause => setError(displayError(cause))); } : undefined} disabled={editingLocked || panning} tool={tool} brushSize={brushSize} showSelection={showSelection} onSelection={selectionChanged} onSelectionStart={selectionStarted} undoToken={undoToken} />}</div></div>}
              {kind === 'video' && metadata && <VideoEditor key={`${job?.id ?? mediaRevision}:${readyResult}`} ref={mask} src={previewUrl} resultSrc={readyResult ? resultSrc : undefined} width={metadata.width} height={metadata.height} duration={metadata.durationSeconds} fixedArea={fixedArea && !readyResult && !processing} disabled={editingLocked} onSelection={selectionChanged} onSelectionStart={selectionStarted} />}
              <div className="workspace-file-info"><span>{file?.name ?? (kind === 'image' ? 'Image' : 'Video')}</span><span>{currentArtifact ? artifactInfo(currentArtifact) : metadata ? `${metadata.width} × ${metadata.height}${metadata.durationSeconds ? ` · ${metadata.durationSeconds.toFixed(1)} sec` : ''} · Local preview` : ''}</span></div>
              {readyResult && <p className="workspace-media-caption">{artifactInfo(job?.result)}{job?.result?.metadata.kind === 'video' ? ` · ${job.result.metadata.hasAudio ? 'Audio present' : 'No audio track'}` : ''}{job?.isDemo ? ' · Test result from Mock Provider' : ''}</p>}
              {readyResult && (job?.operation === 'image-watermark' || job?.operation === 'image-refine') && <details key={job.id} onToggle={event => { if (event.currentTarget.open) openVersions(); }}><summary>Previous versions</summary><div className="workspace-versions">{versionsState === 'loading' ? <span role="status">Loading versions…</span> : versionsState === 'error' ? <button type="button" onClick={openVersions}>Retry loading versions</button> : previousVersions.length ? previousVersions.map(value => <button type="button" key={value.id} onClick={() => selectRecent(value)}>{value.result?.previewUrl && <img src={value.result.previewUrl} alt="" />}<span>Result · {new Date(value.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></button>) : <span>No other versions yet.</span>}</div></details>}
            </section>
            <aside className="workspace-controls">
              {uncertainSubmission ? <><h2>Check your saved submission</h2>{actionBlock}</> : refining ? <><h2>Refine selected area</h2><p>Paint only over the watermark.</p><div className="workspace-refinement-tools" role="group" aria-label="Refinement tools"><button type="button" aria-pressed={tool === 'brush'} onClick={() => setTool('brush')} disabled={editingLocked}><Brush size={18} /><span>Brush</span></button><button type="button" aria-pressed={tool === 'eraser'} onClick={() => setTool('eraser')} disabled={editingLocked}><Eraser size={18} /><span>Eraser</span></button><button type="button" onClick={() => { selectionStarted(); setUndoToken(value => value + 1); }} disabled={editingLocked}><Undo2 size={18} /><span>Undo</span></button><button type="button" onClick={() => mask.current?.clear()} disabled={editingLocked}><RotateCcw size={18} /><span>Clear</span></button></div><label className="workspace-range-label">Brush size <span>{brushSize} px</span><input type="range" min={4} max={160} value={brushSize} onChange={event => setBrushSize(Number(event.target.value))} disabled={editingLocked} /></label><label className="workspace-switch">Show selection<input type="checkbox" checked={showSelection} onChange={event => setShowSelection(event.target.checked)} disabled={editingLocked} /></label>{actionBlock}<button className="workspace-text-button" type="button" onClick={cancelRefinement} disabled={editingLocked}>Keep current version</button></> : processing || job?.status === 'UNKNOWN' ? <><h2>{processingLabel(job?.status ?? '')}</h2>{processing && <LoaderCircle className="workspace-spinner" size={30} />}{typeof job?.progress === 'number' && job.status === 'PROCESSING' ? <><progress aria-label="Provider processing progress" max={1} value={job.progress} /><p>{Math.round(job.progress * 100)}%</p></> : <p>{job?.status === 'UNKNOWN' ? 'The provider has not confirmed this request. We are checking it. Do not start it again.' : 'You can leave this page and return to this task from Recent work.'}</p>}<button className="button button-ghost" type="button" onClick={() => job && void refreshCurrentJob(job.id).catch(cause => setError(displayError(cause)))}><RefreshCw size={17} />Refresh status</button><p className="workspace-small">{job?.charge ? `${creditLabel(job.charge.amount, job.charge.unit)} · ${job.charge.status}` : ''}</p></> : readyResult ? <><h2>Download result</h2><p>{artifactInfo(job?.result)}</p>{backgroundOperation && <BackgroundOptions selected={selectedBackground} onChange={setSelectedBackground} disabled={!!busy} />}<button className="button button-primary" type="button" onClick={() => void download()} disabled={!!busy}><Download size={19} />{busy === 'Preparing your download' ? 'Preparing…' : `Download ${kind === 'video' ? 'video' : job?.result?.format ?? 'JPG'}`}</button>{job?.result?.expiresAt && <p className="workspace-small">Available until {new Date(job.result.expiresAt).toLocaleString()}</p>}<button className="button button-ghost" type="button" disabled={!!busy} onClick={() => job && void refreshCurrentJob(job.id).catch(cause => setError(displayError(cause)))}><RefreshCw size={16} />Refresh preview link</button>{kind === 'image' && job && canRefineResult(job) && <button className="workspace-text-button" type="button" onClick={startRefinement} disabled={!capabilities.find(value => value.operation === 'image-refine')?.enabled}><Brush size={17} />Refine remaining marks</button>}{kind === 'video' && <button className="workspace-text-button" type="button" onClick={() => { if (editingLocked) return; invalidateQuote(); setJob(null); setHasSelection(false); setFixedArea(true); mask.current?.clear(); window.history.replaceState({}, '', '/app/video'); }} disabled={editingLocked}><RefreshCw size={17} />Adjust area & process again</button>}<p className="workspace-small">Each new processing task shows its cost on the button.</p></> : <>
                <h2>{kind === 'video' ? 'Choose what to remove' : 'Processing details'}</h2>
                {kind === 'video' ? <><label className="workspace-radio"><input type="radio" name="video-mode" checked={!fixedArea} onChange={() => { if (editingLocked) return; invalidateQuote(); setFixedArea(false); mask.current?.clear(); }} disabled={editingLocked} /><span><strong>Automatic detection</strong><small>Let AI find visible watermarks.</small></span></label><label className="workspace-radio"><input type="radio" name="video-mode" checked={fixedArea} onChange={() => { if (editingLocked) return; invalidateQuote(); setFixedArea(true); }} disabled={editingLocked} /><span><strong>Fixed area</strong><small>For watermarks that stay in one place.</small></span></label><p className="workspace-small">The area applies to the entire video. Moving-watermark tracking is not supported.</p></> : <><p className="workspace-small">{balance?.walletMode === 'unified' ? 'Uses your shared Credits balance. Reward Credits are used first.' : mode === 'pro' ? 'PRO uses administrator processing credits. Purchased image credits do not apply.' : backgroundOperation || objectOperation ? 'Uses free image uses first, then purchased image credits. Administrator processing credits do not apply.' : 'Standard uses free image uses first, then purchased image credits.'}</p><p className="workspace-small">{objectOperation ? 'Output full-resolution PNG. Paint or lasso the object before processing.' : backgroundOperation ? 'Output transparent PNG. Background color changes are local and use no credits.' : 'Output JPG. Transparency is flattened to white. Prepare an image with its longest edge at 6000 px or less.'}</p></>}
                {!failedRefinement && actionBlock}
                {failedRefinement && <p className="workspace-small">Open your previous version in Recent work to refine it again.</p>}
                {capability && !canOperate && <p className="workspace-small">{capability.reason ?? 'This operation is not available yet. Your file has not been processed.'}</p>}
                {job && ['FAILED', 'REFUNDED', 'EXPIRED'].includes(job.status) && <div className="workspace-task-failure"><h3>{processingLabel(job.status)}</h3><p>{job.error}</p><p>{job.charge.status === 'refunded' ? 'Your reserved credits were returned.' : `Credit status: ${job.charge.status}.`}</p>{job.status === 'EXPIRED' && <p>Choose the original file to prepare a new task.</p>}</div>}
              </>}
              {!processing && !uncertainSubmission && <button className="workspace-replace" type="button" onClick={() => input.current?.click()} disabled={editingLocked}><CloudUpload size={16} />Replace file</button>}
              {file && !inputArtifact && !processing && !uncertainSubmission && <button className="workspace-text-button" type="button" onClick={() => void discardDraft()} disabled={!!busy}>Discard local draft</button>}
            </aside>
          </div>
        </>}

  </AppShell>;
}
