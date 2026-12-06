import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { authClient } from './auth-client';
import type { BenefitSummary } from '../../lib/benefits/benefit-store';
import { startGooglePopupSignIn } from '../../lib/client/auth-completion';
import { creditsContractVersion } from '../../lib/contracts/credits-client';

export default function AuthControls() {
  const { data: session, isPending, refetch } = authClient.useSession();
  const [actionPending, setActionPending] = useState(false);
  const [benefits, setBenefits] = useState<BenefitSummary | null>(null);
  const [benefitPending, setBenefitPending] = useState(false);
  const [benefitError, setBenefitError] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const authStopRef = useRef<(() => void) | null>(null);
  const accountPanelId = useId();

  const loadBenefits = useCallback(async () => {
    if (!session?.user) return;
    setBenefitPending(true);
    try {
      const response = await fetch('/api/me/benefits', { headers: { 'X-Credits-Contract': creditsContractVersion } });
      if (!response.ok) throw new Error('Benefits unavailable');
      setBenefits(await response.json() as BenefitSummary);
      setBenefitError(false);
    } catch {
      setBenefitError(true);
    } finally {
      setBenefitPending(false);
    }
  }, [session?.user]);

  useEffect(() => {
    if (!session?.user) {
      setBenefits(null);
      setAccountOpen(false);
      return;
    }
    void loadBenefits();
    const handleChange = () => void loadBenefits();
    window.addEventListener('benefits:changed', handleChange);
    return () => window.removeEventListener('benefits:changed', handleChange);
  }, [loadBenefits, session?.user]);

  useEffect(() => {
    if (!accountOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !accountMenuRef.current?.contains(event.target)) setAccountOpen(false);
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [accountOpen]);

  useEffect(() => () => authStopRef.current?.(), []);

  async function signIn() {
    authStopRef.current?.();
    setActionPending(true);
    try {
      const { cancel } = await startGooglePopupSignIn({
        authClient,
        onConfirmed: async () => {
          await refetch();
          window.dispatchEvent(new Event('benefits:changed'));
        },
      });
      authStopRef.current = cancel;
    } finally {
      setActionPending(false);
    }
  }

  async function signOut() {
    setActionPending(true);
    try {
      await authClient.signOut();
      window.location.reload();
    } finally {
      setActionPending(false);
    }
  }

  async function checkIn() {
    setBenefitPending(true);
    try {
      const response = await fetch('/api/me/check-in', { method: 'POST', headers: { 'X-Credits-Contract': creditsContractVersion } });
      if (!response.ok) throw new Error('Check-in unavailable');
      setBenefits(await response.json() as BenefitSummary);
      setBenefitError(false);
    } catch {
      setBenefitError(true);
    } finally {
      setBenefitPending(false);
    }
  }

  if (session?.user) {
    const unified = benefits?.walletMode === 'unified' ? benefits : null;
    const legacy = benefits && benefits.walletMode !== 'unified' ? benefits : null;
    const balanceFull = unified ? unified.dailyRewardAvailable === 0 : legacy ? legacy.balance >= legacy.cap : false;
    const checkInLabel = benefits?.checkedInToday
      ? 'Checked in today'
      : balanceFull ? 'Balance full' : unified ? `Daily check-in +${unified.dailyRewardAvailable} Credits` : legacy ? 'Daily check-in +1' : 'Daily check-in';
    return (
      <div className="header-user-tools">
        <section className="header-benefits" aria-label={legacy ? 'Free image uses' : 'Credits'}>
          <span title={benefitError ? 'Balance unavailable — open your account to retry' : legacy ? 'Free image uses' : 'Available Credits'}>
            <span className="header-benefit-label">{legacy ? 'Free uses ' : 'Credits '}</span>
            <strong>{benefitError ? '—' : unified ? unified.credits : legacy ? `${legacy.balance}/${legacy.cap}` : '…'}</strong>
            {benefitError && <span className="sr-only">Balance unavailable</span>}
          </span>
          {!benefitError ? (
            <button
              className="header-check-in"
              type="button"
              onClick={checkIn}
              disabled={benefitPending || !benefits || benefits.checkedInToday || balanceFull}
            >
              {benefitPending ? 'Updating…' : checkInLabel}
            </button>
          ) : <button className="header-check-in" type="button" onClick={loadBenefits} disabled={benefitPending}>Retry</button>}
        </section>
        <div
          className="header-account-menu"
          ref={accountMenuRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setAccountOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !accountOpen) return;
            event.preventDefault();
            event.stopPropagation();
            setAccountOpen(false);
            accountButtonRef.current?.focus();
          }}
        >
          <button
            className="header-account"
            ref={accountButtonRef}
            type="button"
            aria-label="Account menu"
            aria-haspopup="dialog"
            aria-controls={accountPanelId}
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen((open) => !open)}
          >
            {session.user.image ? <img src={session.user.image} alt="" referrerPolicy="no-referrer" /> : <UserRound size={22} aria-hidden="true" />}
            <ChevronDown className="account-chevron" size={13} aria-hidden="true" />
          </button>
          <div id={accountPanelId} className="header-account-panel" role="dialog" aria-label="Account menu" hidden={!accountOpen}>
            <p className="account-name">{session.user.name}</p>
            <p className="account-balance" role="status">
              {benefitError ? 'Balance unavailable. Please try again.' : unified ? `${unified.credits} Credits` : legacy ? `Free uses ${legacy.balance}/${legacy.cap}` : 'Loading balance…'}
            </p>
            <a href="/app/image">Open workspace</a>
            {legacy && <p className="account-balance">
              {benefitError ? 'Purchased image credits unavailable' : legacy ? `Purchased image credits ${legacy.paidBalance ?? 0}` : 'Loading image credits…'}
            </p>}
            <a href={legacy ? '/pricing' : '/app/credits'}>{legacy ? 'Buy image credits' : 'Credits & orders'}</a>
            {benefitError ? <button type="button" onClick={loadBenefits} disabled={benefitPending}>{benefitPending ? 'Updating…' : 'Retry'}</button> : (
              <button className="account-menu-check-in" type="button" onClick={checkIn} disabled={benefitPending || !benefits || benefits.checkedInToday || balanceFull}>
                {benefitPending ? 'Updating…' : checkInLabel}
              </button>
            )}
            <button className="account-sign-out" type="button" onClick={signOut} disabled={actionPending}>
              <LogOut size={16} aria-hidden="true" />{actionPending ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <button className="header-cta" type="button" onClick={signIn} disabled={isPending || actionPending}>
      {actionPending ? 'Connecting…' : 'Sign in with Google'}
    </button>
  );
}
