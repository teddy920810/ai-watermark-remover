import type { BenefitSummary, CheckInResult } from '../benefits/benefit-store';
import { creditsContractVersion } from '../contracts/credits-client';

export async function fetchAccountBenefits(): Promise<BenefitSummary> {
  const response = await fetch('/api/me/benefits', {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-Credits-Contract': creditsContractVersion },
  });
  if (!response.ok) throw new Error('Benefits unavailable');
  return (await response.json()) as BenefitSummary;
}

export async function claimDailyCheckIn(): Promise<CheckInResult> {
  const response = await fetch('/api/me/check-in', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Credits-Contract': creditsContractVersion },
  });
  if (!response.ok) throw new Error('Check-in unavailable');
  return (await response.json()) as CheckInResult;
}

export function formatCheckInAction(benefits: BenefitSummary) {
  const unified = benefits.walletMode === 'unified' ? benefits : null;
  const balanceFull = benefits.walletMode === 'unified' ? benefits.dailyRewardAvailable === 0 : benefits.balance >= benefits.cap;
  const label = benefits.checkedInToday
    ? 'Checked in today'
    : balanceFull
      ? 'Balance full'
      : unified
        ? `Daily check-in +${unified.dailyRewardAvailable} Credits`
        : 'Daily check-in +1';
  return { unified, balanceFull, label, disabled: benefits.checkedInToday || balanceFull };
}
