// Difficulty is controlled by real limits, not by an invented win percentage.
const Progression = (() => {
  const levels = [
    { name: "Prima mână", badge: "INIȚIERE", moves: null, redeals: null, mistakes: null },
    { name: "Ritmul mesei", badge: "UCENIC", moves: 240, redeals: 6, mistakes: 12 },
    { name: "Privirea atentă", badge: "ATENT", moves: 220, redeals: 5, mistakes: 10 },
    { name: "Arta răbdării", badge: "STRATEG", moves: 200, redeals: 4, mistakes: 8 },
    { name: "Echilibrul fin", badge: "AVANSAT", moves: 180, redeals: 3, mistakes: 6 },
    { name: "Firul de aur", badge: "EXPERT", moves: 165, redeals: 2, mistakes: 5 },
    { name: "Fără ezitare", badge: "VIRTUOZ", moves: 150, redeals: 2, mistakes: 4 },
    { name: "Marginea nopții", badge: "ELITĂ", moves: 135, redeals: 1, mistakes: 3 },
    { name: "Ultimul răgaz", badge: "MAESTRU", moves: 120, redeals: 1, mistakes: 2 },
    { name: "Mâna perfectă", badge: "LEGENDĂ", moves: 110, redeals: 0, mistakes: 1 },
  ].map((level, index) => Object.freeze({ ...level, number: index + 1 }));
  const endless = Object.freeze({ name: "Dincolo de ultima carte", badge: "ENDLESS", moves: 180, redeals: 3, mistakes: 6 });
  const storageKey = "noir-solitaire.v1";
  const freshProfile = () => ({ completedLevels: 0, campaignScore: 0, bestCampaign: 0, endlessUnlocked: false, bestEndless: 0 });

  function normalizeProfile(value) {
    const profile = freshProfile();
    if (!value || typeof value !== "object") return profile;
    const integer = (number, max) => Number.isSafeInteger(number) && number >= 0 ? Math.min(number, max) : 0;
    profile.completedLevels = integer(value.completedLevels, 10);
    profile.campaignScore = integer(value.campaignScore, profile.completedLevels * 1500);
    profile.bestCampaign = Math.max(profile.campaignScore, integer(value.bestCampaign, 15000));
    profile.endlessUnlocked = profile.completedLevels === 10;
    profile.bestEndless = integer(value.bestEndless, Number.MAX_SAFE_INTEGER);
    return profile;
  }
  function readProfile(storage) {
    try { return normalizeProfile(JSON.parse(storage.getItem(storageKey))); }
    catch { return freshProfile(); }
  }
  function writeProfile(storage, profile) {
    try { storage.setItem(storageKey, JSON.stringify(normalizeProfile(profile))); return true; }
    catch { return false; }
  }
  function reward({ moves, mistakes, redeals }) {
    return 1000 + Math.max(0, 500 - mistakes * 75 - redeals * 40 - Math.max(0, moves - 100) * 4);
  }
  return Object.freeze({ levels: Object.freeze(levels), endless, freshProfile, normalizeProfile, readProfile, writeProfile, reward });
})();
