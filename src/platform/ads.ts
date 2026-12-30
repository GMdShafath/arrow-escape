// Optional ads. Rewarded ads are always player-initiated; interstitials are rare.
// Ships with Google's public TEST ad units: replace them (and the AdMob app id in
// AndroidManifest.xml) with your own before publishing. See README.

import { Capacitor } from '@capacitor/core';
import { AdMob, AdmobConsentStatus, RewardAdPluginEvents } from '@capacitor-community/admob';
import { save, persist } from '../storage/store.ts';

const REWARDED = import.meta.env.VITE_ADMOB_REWARDED ?? 'ca-app-pub-3940256099942544/5224354917';
const INTERSTITIAL = import.meta.env.VITE_ADMOB_INTERSTITIAL ?? 'ca-app-pub-3940256099942544/1033173712';
const TESTING = !import.meta.env.VITE_ADMOB_REWARDED;

const WINS_BETWEEN_ADS = 6;
const FIRST_AD_LEVEL = 15;

export const adsAvailable = Capacitor.isNativePlatform();

let ready: Promise<boolean> | null = null;

function init(): Promise<boolean> {
  ready ??= (async () => {
    try {
      await AdMob.initialize();
      const consent = await AdMob.requestConsentInfo();
      if (consent.isConsentFormAvailable && consent.status === AdmobConsentStatus.REQUIRED) {
        await AdMob.showConsentForm();
      }
      return true;
    } catch (error) {
      console.warn('Ads unavailable', error);
      ready = null; // try again later, e.g. once online
      return false;
    }
  })();
  return ready;
}

/** Resolves true only if the player watched enough to earn the reward. */
export async function showRewarded(): Promise<boolean> {
  if (!adsAvailable || !(await init())) return false;
  let earned = false;
  const listener = await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => { earned = true; });
  try {
    await AdMob.prepareRewardVideoAd({ adId: REWARDED, isTesting: TESTING });
    await AdMob.showRewardVideoAd();
  } catch (error) {
    console.warn('Rewarded ad failed', error);
  } finally {
    await listener.remove();
  }
  return earned;
}

export async function maybeShowInterstitial(): Promise<void> {
  const s = save();
  if (!adsAvailable || s.level <= FIRST_AD_LEVEL || s.winsSinceAd < WINS_BETWEEN_ADS) return;
  if (!(await init())) return;
  try {
    await AdMob.prepareInterstitial({ adId: INTERSTITIAL, isTesting: TESTING });
    await AdMob.showInterstitial();
    s.winsSinceAd = 0;
    persist();
  } catch (error) {
    console.warn('Interstitial skipped', error);
  }
}
