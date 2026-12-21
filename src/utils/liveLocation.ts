import { MemberLiveLocation } from '../types/depot';

export interface ReverseGeocodeResult {
  place: string;
  road: string;
  fullAddress: string;
  status: string;
}

export function normalizePhoneDigits(rawPhone: string | undefined | null): string {
  return String(rawPhone || '').replace(/\D/g, '');
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export type LocationFreshness = 'live' | 'recent' | 'stale' | 'unshared';

export function getLocationFreshness(
  loc: MemberLiveLocation | undefined | null,
  nowMs = Date.now()
): { state: LocationFreshness; label: string } {
  if (!loc || !loc.sharingEnabled || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) {
    return { state: 'unshared', label: 'Not Shared' };
  }
  const ageMs = Math.max(0, nowMs - (loc.updatedAtMs || 0));
  if (ageMs <= 2 * 60_000) {
    return { state: 'live', label: 'Live Now' };
  }
  if (ageMs <= 30 * 60_000) {
    const mins = Math.max(1, Math.round(ageMs / 60_000));
    return { state: 'recent', label: `${mins}m ago` };
  }
  if (ageMs <= 24 * 60 * 60_000) {
    const hrs = Math.max(1, Math.round(ageMs / 3_600_000));
    return { state: 'stale', label: `${hrs}h ago` };
  }
  const days = Math.max(1, Math.round(ageMs / 86_400_000));
  return { state: 'stale', label: `${days}d ago` };
}

export function buildGoogleMapsViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

export function isValidCoordinatePair(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180
  );
}

const reverseGeocodeCache: Record<string, ReverseGeocodeResult> = {};

export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult> {
  if (!isValidCoordinatePair(lat, lng)) {
    throw new Error('Invalid GPS coordinates.');
  }
  // Cache within ~11m grid to save geocoding quota
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (reverseGeocodeCache[cacheKey]) {
    return reverseGeocodeCache[cacheKey];
  }

  const res = await fetch('/api/reverse-geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lng }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<ReverseGeocodeResult> & {
    error?: string;
    status?: string;
  };

  if (res.status === 429 || data.status === 'RESOURCE_EXHAUSTED') {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    throw new Error(data.error || 'Google Maps Geocoding quota reached.');
  }

  if (!res.ok) {
    throw new Error(data.error || 'Could not resolve place and road for this GPS point.');
  }

  const result: ReverseGeocodeResult = {
    place: String(data.place || '').trim(),
    road: String(data.road || '').trim(),
    fullAddress: String(data.fullAddress || `${lat.toFixed(6)}, ${lng.toFixed(6)}`).trim(),
    status: String(data.status || 'OK'),
  };
  reverseGeocodeCache[cacheKey] = result;
  return result;
}

export function formatGeolocationError(err: GeolocationPositionError): string {
  const rawMsg = String(err?.message || '').toLowerCase();
  if (rawMsg.includes('permissions policy') || rawMsg.includes('disabled in this document')) {
    return 'GPS is blocked by this preview frame policy. Please open the app directly in a new browser tab and click Allow for Location.';
  }
  if (rawMsg.includes('secure origin') || rawMsg.includes('only secure')) {
    return 'GPS requires a secure HTTPS website link. Please open the app via its HTTPS URL.';
  }
  if (err.code === 1) {
    return 'Location permission denied. Click the lock/settings icon beside the URL bar, set Location to Allow, and try again.';
  }
  if (err.code === 2) {
    return 'GPS location is currently unavailable. Please make sure your device Location/GPS is turned ON and try again.';
  }
  if (err.code === 3) {
    return 'GPS request timed out. Move near a window or turn ON Wi-Fi/Location services, then try again.';
  }
  return 'Could not get GPS location. Please ensure device Location/GPS is turned ON.';
}

