import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Navigation, Route } from 'lucide-react';
import { Member, MemberLiveLocation } from '../types/depot';
import {
  formatGeolocationError,
  haversineDistanceMeters,
  reverseGeocodeCoords,
} from '../utils/liveLocation';

interface MemberLocationShareCardProps {
  member: Member;
  cloudConnected: boolean;
  onPublishLocation: (loc: MemberLiveLocation) => Promise<void>;
}

export const MemberLocationShareCard: React.FC<MemberLocationShareCardProps> = ({
  member,
  cloudConnected,
  onPublishLocation,
}) => {
  const storageKey = `rangpur_member_gps_share_v1_${member.id}`;
  const [sharing, setSharing] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  const [status, setStatus] = useState<'idle' | 'locating' | 'active' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [currentLoc, setCurrentLoc] = useState<MemberLiveLocation | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastWriteMsRef = useRef<number>(0);
  const lastCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastAddressRef = useRef<{ place: string; road: string; fullAddress: string }>({
    place: '',
    road: '',
    fullAddress: '',
  });
  const onPublishRef = useRef(onPublishLocation);
  onPublishRef.current = onPublishLocation;

  const stopWatching = () => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, sharing ? '1' : '0');
    } catch {
      // Ignore storage errors
    }

    if (!sharing) {
      stopWatching();
      setStatus('idle');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('GPS location is not supported on this device/browser.');
      setStatus('error');
      setSharing(false);
      return;
    }

    setErrorMsg('');
    setStatus('locating');

    const handlePosition = async (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const accuracy = Math.round(pos.coords.accuracy || 0);
      const nowMs = Date.now();

      const prevCoords = lastCoordsRef.current;
      const movedMeters = prevCoords
        ? haversineDistanceMeters(prevCoords.lat, prevCoords.lng, lat, lng)
        : Number.POSITIVE_INFINITY;

      // Throttle Firestore writes & geocoding calls for quota efficiency
      if (nowMs - lastWriteMsRef.current < 15_000 && movedMeters < 25) {
        return;
      }

      let addressInfo = lastAddressRef.current;
      if (movedMeters >= 25 || !addressInfo.fullAddress) {
        try {
          const geo = await reverseGeocodeCoords(lat, lng);
          addressInfo = {
            place: geo.place,
            road: geo.road,
            fullAddress: geo.fullAddress,
          };
          lastAddressRef.current = addressInfo;
        } catch {
          if (!addressInfo.fullAddress) {
            addressInfo = {
              place: '',
              road: '',
              fullAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
            };
          }
        }
      }

      const payload: MemberLiveLocation = {
        memberId: member.id,
        name: member.name,
        code: member.code || '',
        phone: member.phone || '',
        designation: member.designation || '',
        area: member.area || '',
        lat,
        lng,
        accuracy,
        place: addressInfo.place,
        road: addressInfo.road,
        fullAddress: addressInfo.fullAddress,
        sharingEnabled: true,
        updatedAtMs: nowMs,
      };

      lastWriteMsRef.current = nowMs;
      lastCoordsRef.current = { lat, lng };
      setCurrentLoc(payload);
      setStatus('active');
      setErrorMsg('');

      try {
        await onPublishRef.current(payload);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'GPS active locally, but cloud sync failed.'
        );
      }
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => void handlePosition(pos),
      (err) => {
        setStatus('error');
        setErrorMsg(formatGeolocationError(err));
        if (err.code === 1) {
          setSharing(false);
        }
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 }
    );

    return () => {
      stopWatching();
    };
  }, [sharing, storageKey, member.id, member.name, member.code, member.phone, member.designation, member.area]);

  const handleToggle = async (next: boolean) => {
    setSharing(next);
    if (!next && currentLoc) {
      try {
        await onPublishLocation({
          ...currentLoc,
          sharingEnabled: false,
          updatedAtMs: Date.now(),
        });
      } catch {
        // Ignore stop sync error
      }
      setCurrentLoc(null);
    }
  };

  return (
    <section className="rounded-xl border border-[#1E3352] bg-[#0E1B2E] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#00D4FF]/35 bg-[#091322]">
            <Navigation className="h-4 w-4 text-[#00D4FF]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#F8FBFF]">Share Live Location (GPS)</h3>
            <p className="text-[11px] text-[#9CB3D1]">
              When ON, your real device GPS (Place, Road &amp; Map) is shared with Admin. You can turn it OFF anytime.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleToggle(!sharing)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[38px] cursor-pointer ${
            sharing
              ? 'border border-[#FB7185]/45 bg-[#FB7185]/15 text-[#FDA4AF] hover:bg-[#FB7185]/25'
              : 'bg-[#00D4FF] text-[#061325] hover:bg-[#38E1FF]'
          }`}
        >
          {status === 'locating' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>{sharing ? 'Stop Sharing' : 'Start Sharing GPS'}</span>
        </button>
      </div>

      {!cloudConnected && sharing && (
        <p className="text-[11px] text-[#FBBF24]">
          Connect Google Sync in Profile/Login so Admin can see your live location from another device.
        </p>
      )}

      {errorMsg && <p className="text-xs text-[#FDA4AF]">{errorMsg}</p>}

      {currentLoc && sharing && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          <div className="rounded-lg border border-[#172842] bg-[#091322] p-2.5 text-xs">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-[#00D4FF]">
              <MapPin className="h-3 w-3" />
              <span>1. Place / Area</span>
            </div>
            <p className="text-[#F8FBFF] font-medium mt-0.5">{currentLoc.place || 'Resolving...'}</p>
          </div>
          <div className="rounded-lg border border-[#172842] bg-[#091322] p-2.5 text-xs">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-[#34F59B]">
              <Route className="h-3 w-3" />
              <span>2. Road / Street</span>
            </div>
            <p className="text-[#F8FBFF] font-medium mt-0.5">
              {currentLoc.road || 'Unnamed road'}
            </p>
          </div>
          <div className="rounded-lg border border-[#172842] bg-[#091322] p-2.5 text-xs">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-[#FBBF24]">
              <Navigation className="h-3 w-3" />
              <span>3. Full Address</span>
            </div>
            <p className="text-[#F8FBFF] text-[11px] leading-snug mt-0.5">
              {currentLoc.fullAddress}
            </p>
            <p className="font-mono-num text-[10px] text-[#738BA8] mt-0.5">
              ±{currentLoc.accuracy}m accuracy
            </p>
          </div>
        </div>
      )}
    </section>
  );
};
