import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Route,
  Search,
  Trash2,
} from 'lucide-react';
import { Member, MemberLiveLocation } from '../types/depot';
import {
  buildGoogleMapsViewUrl,
  formatGeolocationError,
  getLocationFreshness,
  normalizePhoneDigits,
  reverseGeocodeCoords,
} from '../utils/liveLocation';
import { buildWebsiteMemberUrl, copyTextToClipboard } from '../utils/depotCalculators';

const MAPS_API_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const DEFAULT_CENTER = { lat: 25.7439, lng: 89.2752 }; // Rangpur center view when no pin selected yet

type MapTypeOption = 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
type FilterMode = 'all' | 'shared' | 'unshared';

interface MapCameraControllerProps {
  targetLat: number | null;
  targetLng: number | null;
  targetZoom: number;
  nonce: number;
}

const MapCameraController: React.FC<MapCameraControllerProps> = ({
  targetLat,
  targetLng,
  targetZoom,
  nonce,
}) => {
  const map = useMap();
  const lastNonceRef = useRef<number>(-1);

  useEffect(() => {
    if (!map || targetLat === null || targetLng === null) return;
    if (lastNonceRef.current === nonce) return;
    lastNonceRef.current = nonce;
    map.panTo({ lat: targetLat, lng: targetLng });
    map.setZoom(targetZoom);
  }, [map, targetLat, targetLng, targetZoom, nonce]);

  return null;
};

interface LiveLocationPanelProps {
  members: Member[];
  memberLocations: MemberLiveLocation[];
  memberAppDownloadUrl?: string;
  onDeleteLocation?: (memberId: string) => Promise<void>;
}

export const LiveLocationPanel: React.FC<LiveLocationPanelProps> = ({
  members,
  memberLocations,
  memberAppDownloadUrl,
  onDeleteLocation,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [mapType, setMapType] = useState<MapTypeOption>('hybrid');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<{
    lat: number | null;
    lng: number | null;
    zoom: number;
    nonce: number;
  }>({ lat: null, lng: null, zoom: 12, nonce: 0 });
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  // Admin own live GPS test pin (100% real device GPS)
  const [adminSelfLoc, setAdminSelfLoc] = useState<MemberLiveLocation | null>(null);
  const [locatingSelf, setLocatingSelf] = useState(false);
  const [selfError, setSelfError] = useState('');
  const [geocodedOverride, setGeocodedOverride] = useState<
    Record<string, { place: string; road: string; fullAddress: string }>
  >({});

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const locationByMemberId = useMemo(() => {
    const byId: Record<string, MemberLiveLocation> = {};
    for (const loc of memberLocations) {
      byId[loc.memberId] = loc;
    }
    return byId;
  }, [memberLocations]);

  const combinedRows = useMemo(() => {
    const seenIds: Record<string, boolean> = {};
    const rows: Array<{
      id: string;
      member: Member | null;
      location: MemberLiveLocation | null;
    }> = [];

    for (const m of members) {
      seenIds[m.id] = true;
      const loc = locationByMemberId[m.id] || null;
      rows.push({
        id: m.id,
        member: m,
        location: loc
          ? {
              ...loc,
              name: m.name || loc.name,
              code: m.code || loc.code,
              phone: m.phone || loc.phone,
              ...(geocodedOverride[m.id] || {}),
            }
          : null,
      });
    }

    for (const loc of memberLocations) {
      if (seenIds[loc.memberId]) continue;
      rows.push({
        id: loc.memberId,
        member: null,
        location: {
          ...loc,
          ...(geocodedOverride[loc.memberId] || {}),
        },
      });
    }

    // Sort live-shared members first, then most recently updated
    rows.sort((a, b) => {
      const aShared = a.location?.sharingEnabled ? 1 : 0;
      const bShared = b.location?.sharingEnabled ? 1 : 0;
      if (aShared !== bShared) return bShared - aShared;
      const aTime = a.location?.updatedAtMs || 0;
      const bTime = b.location?.updatedAtMs || 0;
      if (aTime !== bTime) return bTime - aTime;
      const aName = a.member?.name || a.location?.name || '';
      const bName = b.member?.name || b.location?.name || '';
      return aName.localeCompare(bName);
    });

    return rows;
  }, [members, memberLocations, locationByMemberId, geocodedOverride]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = normalizePhoneDigits(searchQuery);

    return combinedRows.filter((row) => {
      const isShared = Boolean(row.location?.sharingEnabled);
      if (filterMode === 'shared' && !isShared) return false;
      if (filterMode === 'unshared' && isShared) return false;

      if (!q) return true;
      const name = (row.member?.name || row.location?.name || '').toLowerCase();
      const code = (row.member?.code || row.location?.code || '').toLowerCase();
      const area = (row.member?.area || row.location?.area || '').toLowerCase();
      const phoneRaw = (row.member?.phone || row.location?.phone || '').toLowerCase();
      const phoneDigits = normalizePhoneDigits(phoneRaw);
      const place = (row.location?.place || '').toLowerCase();
      const road = (row.location?.road || '').toLowerCase();

      if (qDigits.length >= 3 && phoneDigits.includes(qDigits)) return true;
      return (
        phoneRaw.includes(q) ||
        name.includes(q) ||
        code.includes(q) ||
        area.includes(q) ||
        place.includes(q) ||
        road.includes(q)
      );
    });
  }, [combinedRows, searchQuery, filterMode]);

  const sharedPins = useMemo(() => {
    const pins: MemberLiveLocation[] = [];
    for (const row of filteredRows) {
      if (row.location && row.location.sharingEnabled) {
        pins.push(row.location);
      }
    }
    if (adminSelfLoc) {
      pins.push(adminSelfLoc);
    }
    return pins;
  }, [filteredRows, adminSelfLoc]);

  const selectedLocation = useMemo(() => {
    if (!selectedId) return null;
    if (selectedId === '__admin_self__') return adminSelfLoc;
    const hit = combinedRows.find((r) => r.id === selectedId);
    return hit?.location?.sharingEnabled ? hit.location : null;
  }, [selectedId, adminSelfLoc, combinedRows]);

  const totalSharedCount = useMemo(
    () => combinedRows.filter((r) => r.location?.sharingEnabled).length,
    [combinedRows]
  );

  const focusLocation = (loc: MemberLiveLocation, zoom = 17) => {
    setSelectedId(loc.memberId);
    setCameraTarget((prev) => ({
      lat: loc.lat,
      lng: loc.lng,
      zoom,
      nonce: prev.nonce + 1,
    }));
  };

  const handleRefreshAddress = async (loc: MemberLiveLocation) => {
    setRefreshingId(loc.memberId);
    setSelfError('');
    try {
      const geo = await reverseGeocodeCoords(loc.lat, loc.lng);
      if (loc.memberId === '__admin_self__') {
        setAdminSelfLoc((prev) =>
          prev
            ? {
                ...prev,
                place: geo.place,
                road: geo.road,
                fullAddress: geo.fullAddress,
              }
            : prev
        );
      } else {
        setGeocodedOverride((prev) => ({
          ...prev,
          [loc.memberId]: {
            place: geo.place,
            road: geo.road,
            fullAddress: geo.fullAddress,
          },
        }));
      }
    } catch (err) {
      setSelfError(err instanceof Error ? err.message : 'Could not fetch place & road details.');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleLocateMyDevice = () => {
    setSelfError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setSelfError('GPS geolocation is not supported by this browser/device.');
      return;
    }
    setLocatingSelf(true);

    const onSuccess = async (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const accuracy = Math.round(pos.coords.accuracy || 0);
      let place = '';
      let road = '';
      let fullAddress = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      try {
        const geo = await reverseGeocodeCoords(lat, lng);
        place = geo.place;
        road = geo.road;
        fullAddress = geo.fullAddress;
      } catch (err) {
        setSelfError(
          err instanceof Error
            ? err.message
            : 'GPS captured, but place/road lookup failed.'
        );
      }
      const nextLoc: MemberLiveLocation = {
        memberId: '__admin_self__',
        name: 'My Current Device (Admin GPS)',
        code: 'ADMIN',
        phone: '',
        designation: 'Admin',
        area: '',
        lat,
        lng,
        accuracy,
        place,
        road,
        fullAddress,
        sharingEnabled: true,
        updatedAtMs: Date.now(),
      };
      setAdminSelfLoc(nextLoc);
      focusLocation(nextLoc, 18);
      setLocatingSelf(false);
    };

    const requestFix = (highAccuracy: boolean) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => void onSuccess(pos),
        (err) => {
          if (highAccuracy && (err.code === 2 || err.code === 3)) {
            requestFix(false);
            return;
          }
          setLocatingSelf(false);
          setSelfError(formatGeolocationError(err));
        },
        {
          enableHighAccuracy: highAccuracy,
          timeout: highAccuracy ? 15_000 : 20_000,
          maximumAge: highAccuracy ? 0 : 30_000,
        }
      );
    };

    requestFix(true);
  };

  const handleCopyMemberShareLink = async (member: Member | null, key: string) => {
    const url = member
      ? buildWebsiteMemberUrl(member.code || member.id)
      : memberAppDownloadUrl || window.location.origin;
    await copyTextToClipboard(url);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <section className="p-3 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#00D4FF]/35 bg-[#091322]">
            <Navigation className="h-5 w-5 text-[#00D4FF]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#F8FBFF]">
              Member Live Location (Google Maps)
            </h3>
            <p className="text-xs text-[#9CB3D1]">
              Search by phone number, code, or name · Shows exact Place, Road &amp; Full Address from real device GPS
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={locatingSelf}
          onClick={handleLocateMyDevice}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#00D4FF] px-3.5 py-2 text-xs font-semibold text-[#061325] hover:bg-[#38E1FF] disabled:opacity-60 min-h-[38px] cursor-pointer"
        >
          {locatingSelf ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Crosshair className="h-3.5 w-3.5" />
          )}
          <span>{locatingSelf ? 'Getting GPS...' : 'My Current GPS (Test Live)'}</span>
        </button>
      </div>

      {/* Honest Consent / Zero-Fake Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#00D4FF]/30 bg-[#091322] px-3.5 py-2.5 text-xs text-[#9CB3D1]">
        <Info className="h-4 w-4 text-[#00D4FF] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-[#F8FBFF]">100% Real GPS Only:</strong> Members must open their{' '}
          <strong className="text-[#F8FBFF]">Member Portal → Profile → Share Live Location</strong>{' '}
          and grant GPS permission from their own phone. No fake or guessed locations are ever shown.
        </p>
      </div>

      {selfError && (
        <div className="rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-3 py-2 text-xs text-[#FDA4AF]">
          {selfError}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738BA8]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by phone number (e.g. 017...), code, name, place, or road"
            className="w-full rounded-lg border border-[#243B5E] bg-[#091322] pl-9 pr-3 py-2 text-xs sm:text-sm text-[#F8FBFF] placeholder:text-[#5B7290] focus:border-[#00D4FF] focus:outline-none min-h-[42px]"
          />
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-[#1E3352] bg-[#091322] p-1">
          {[
            { id: 'all' as FilterMode, label: `All (${combinedRows.length})` },
            { id: 'shared' as FilterMode, label: `Live (${totalSharedCount})` },
            {
              id: 'unshared' as FilterMode,
              label: `Not Shared (${Math.max(0, combinedRows.length - totalSharedCount)})`,
            },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setFilterMode(btn.id)}
              className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                filterMode === btn.id
                  ? 'bg-[#162B47] text-[#00D4FF]'
                  : 'text-[#9CB3D1] hover:text-[#F8FBFF]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split Grid: Google Map + Member List */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-3">
        {/* Map Column */}
        <div className="space-y-3 min-w-0">
          <div className="rounded-xl border border-[#1E3352] bg-[#091322] overflow-hidden">
            {/* Map Type Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3352] px-3 py-2">
              <div className="flex items-center gap-1.5 text-xs text-[#9CB3D1]">
                <MapPin className="h-3.5 w-3.5 text-[#00D4FF]" />
                <span>
                  {sharedPins.length} active GPS pin{sharedPins.length === 1 ? '' : 's'} on map
                </span>
              </div>
              <div className="flex items-center gap-1">
                {(['roadmap', 'hybrid', 'satellite', 'terrain'] as MapTypeOption[]).map((mt) => (
                  <button
                    key={mt}
                    type="button"
                    onClick={() => setMapType(mt)}
                    className={`rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-wide cursor-pointer ${
                      mapType === mt
                        ? 'bg-[#00D4FF] text-[#061325]'
                        : 'border border-[#243B5E] bg-[#0E1B2E] text-[#9CB3D1] hover:text-[#F8FBFF]'
                    }`}
                  >
                    {mt}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Google Map */}
            <div className="relative h-[380px] sm:h-[440px] w-full bg-[#070E1A]">
              {!MAPS_API_KEY ? (
                <div className="flex h-full items-center justify-center p-6 text-center text-xs text-[#9CB3D1]">
                  Google Maps API key is missing. Reload after Maps setup completes.
                </div>
              ) : (
                <APIProvider apiKey={MAPS_API_KEY} language="en" region="BD">
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    defaultCenter={
                      selectedLocation
                        ? { lat: selectedLocation.lat, lng: selectedLocation.lng }
                        : sharedPins[0]
                          ? { lat: sharedPins[0].lat, lng: sharedPins[0].lng }
                          : DEFAULT_CENTER
                    }
                    defaultZoom={sharedPins.length > 0 ? 14 : 11}
                    mapTypeId={mapType}
                    gestureHandling="greedy"
                    streetViewControl={true}
                    fullscreenControl={true}
                    style={{ width: '100%', height: '100%' }}
                  >
                    <MapCameraController
                      targetLat={cameraTarget.lat}
                      targetLng={cameraTarget.lng}
                      targetZoom={cameraTarget.zoom}
                      nonce={cameraTarget.nonce}
                    />

                    {sharedPins.map((pin) => {
                      const isSelf = pin.memberId === '__admin_self__';
                      const isSelected = selectedId === pin.memberId;
                      const freshness = getLocationFreshness(pin, nowTick);
                      const bg = isSelf
                        ? '#00D4FF'
                        : freshness.state === 'live'
                          ? '#34F59B'
                          : '#FBBF24';
                      const displayLabel = isSelf ? 'My Device (Admin)' : pin.name || 'Member';
                      const dotBgClass = isSelf
                        ? 'bg-[#00D4FF]'
                        : freshness.state === 'live'
                          ? 'bg-[#34F59B]'
                          : 'bg-[#FBBF24]';
                      const borderAccent = isSelected
                        ? 'border-[#00D4FF] shadow-[0_0_0_2px_rgba(0,212,255,0.35)]'
                        : isSelf
                          ? 'border-[#00D4FF]/80'
                          : freshness.state === 'live'
                            ? 'border-[#34F59B]/80'
                            : 'border-[#FBBF24]/80';

                      return (
                        <AdvancedMarker
                          key={pin.memberId}
                          position={{ lat: pin.lat, lng: pin.lng }}
                          zIndex={isSelected ? 200 : isSelf ? 150 : 100}
                          title={`${pin.name}${pin.phone ? ` (${pin.phone})` : ''}`}
                          onClick={() => focusLocation(pin, 17)}
                        >
                          <div className="flex flex-col items-center select-none pointer-events-auto cursor-pointer">
                            <div
                              className={`mb-1 flex items-center gap-1.5 rounded-md border bg-[#061325]/92 px-2 py-0.5 text-[11px] font-bold leading-tight text-[#F8FBFF] shadow-lg backdrop-blur-sm ${borderAccent}`}
                            >
                              <span className={`h-2 w-2 shrink-0 rounded-full ${dotBgClass}`} />
                              <span className="max-w-[150px] truncate whitespace-nowrap">
                                {displayLabel}
                              </span>
                            </div>
                            <Pin
                              background={bg}
                              borderColor="#061325"
                              glyphColor="#061325"
                              scale={isSelected ? 1.15 : 0.95}
                            />
                          </div>
                        </AdvancedMarker>
                      );
                    })}

                    {selectedLocation && (
                      <InfoWindow
                        position={{ lat: selectedLocation.lat, lng: selectedLocation.lng }}
                        pixelOffset={[0, -64]}
                        onCloseClick={() => setSelectedId(null)}
                      >
                        <div className="max-w-[240px] space-y-1 text-[#061325] text-xs p-0.5">
                          <p className="font-bold text-sm">{selectedLocation.name}</p>
                          {selectedLocation.phone && (
                            <p className="font-mono text-[11px] text-[#334155]">
                              {selectedLocation.phone}
                            </p>
                          )}
                          <p>
                            <strong>1. Place:</strong> {selectedLocation.place || 'Unknown'}
                          </p>
                          <p>
                            <strong>2. Road:</strong> {selectedLocation.road || 'Unnamed road'}
                          </p>
                          <p className="text-[11px] leading-snug">
                            <strong>3. Address:</strong> {selectedLocation.fullAddress}
                          </p>
                          <p className="text-[10px] text-[#475569]">
                            GPS ±{Math.round(selectedLocation.accuracy)}m ·{' '}
                            {new Date(selectedLocation.updatedAtMs).toLocaleTimeString()}
                          </p>
                        </div>
                      </InfoWindow>
                    )}
                  </GoogleMap>
                </APIProvider>
              )}
            </div>
          </div>

          {/* 3-Level Detailed Address Readout Card for Selected Pin */}
          {selectedLocation && (
            <div className="rounded-xl border border-[#00D4FF]/40 bg-[#091322] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-[#F8FBFF]">{selectedLocation.name}</h4>
                    {selectedLocation.code && (
                      <span className="font-mono-num text-[11px] text-[#00D4FF]">
                        Code: {selectedLocation.code}
                      </span>
                    )}
                    {(() => {
                      const f = getLocationFreshness(selectedLocation, nowTick);
                      return (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                            f.state === 'live'
                              ? 'border-[#34F59B]/40 bg-[#34F59B]/10 text-[#34F59B]'
                              : 'border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FBBF24]'
                          }`}
                        >
                          {f.label}
                        </span>
                      );
                    })()}
                  </div>
                  {selectedLocation.phone && (
                    <p className="font-mono-num text-xs text-[#9CB3D1] mt-0.5">
                      {selectedLocation.phone}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={refreshingId === selectedLocation.memberId}
                    onClick={() => void handleRefreshAddress(selectedLocation)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-2.5 py-1.5 text-[11px] font-medium text-[#00D4FF] hover:border-[#00D4FF]/60 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        refreshingId === selectedLocation.memberId ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Refresh Address</span>
                  </button>
                  <a
                    href={buildGoogleMapsViewUrl(selectedLocation.lat, selectedLocation.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-2.5 py-1.5 text-[11px] font-medium text-[#F8FBFF] hover:border-[#00D4FF]/60"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open in Maps</span>
                  </a>
                  {onDeleteLocation && selectedLocation.memberId !== '__admin_self__' && (
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteLocation(selectedLocation.memberId);
                      }}
                      title="Remove saved location record"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#FDA4AF] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] p-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#00D4FF]">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>1. Place / Area</span>
                  </div>
                  <p className="text-xs font-medium text-[#F8FBFF] leading-snug">
                    {selectedLocation.place || 'Not available — click Refresh Address'}
                  </p>
                </div>

                <div className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] p-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#34F59B]">
                    <Route className="h-3.5 w-3.5" />
                    <span>2. Road / Street</span>
                  </div>
                  <p className="text-xs font-medium text-[#F8FBFF] leading-snug">
                    {selectedLocation.road || 'Unnamed road / click Refresh Address'}
                  </p>
                </div>

                <div className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] p-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#FBBF24]">
                    <Navigation className="h-3.5 w-3.5" />
                    <span>3. Full Address &amp; GPS</span>
                  </div>
                  <p className="text-xs text-[#F8FBFF] leading-snug">
                    {selectedLocation.fullAddress}
                  </p>
                  <p className="font-mono-num text-[10px] text-[#9CB3D1] pt-0.5">
                    {selectedLocation.lat.toFixed(6)}, {selectedLocation.lng.toFixed(6)} · ±
                    {Math.round(selectedLocation.accuracy)}m
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Member List Column */}
        <div className="rounded-xl border border-[#1E3352] bg-[#091322] flex flex-col overflow-hidden max-h-[580px]">
          <div className="border-b border-[#1E3352] px-3.5 py-2.5 flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#F8FBFF]">
              Members ({filteredRows.length})
            </h4>
            <span className="text-[10px] font-mono-num text-[#34F59B]">
              {totalSharedCount} sharing
            </span>
          </div>

          <div className="overflow-y-auto divide-y divide-[#1E3352] flex-1">
            {filteredRows.length === 0 ? (
              <p className="p-5 text-center text-xs text-[#738BA8]">
                No member matched your phone/name search.
              </p>
            ) : (
              filteredRows.map((row) => {
                const name = row.member?.name || row.location?.name || 'Member';
                const phone = row.member?.phone || row.location?.phone || '';
                const code = row.member?.code || row.location?.code || '';
                const area = row.member?.area || row.location?.area || '';
                const freshness = getLocationFreshness(row.location, nowTick);
                const isSelected = selectedId === row.id;

                return (
                  <div
                    key={row.id}
                    className={`p-3 space-y-1.5 transition-colors ${
                      isSelected ? 'bg-[#132642]' : 'hover:bg-[#0E1B2E]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#F8FBFF]">{name}</p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CB3D1]">
                          {code && <span className="font-mono-num text-[#00D4FF]">{code}</span>}
                          {phone && (
                            <span className="inline-flex items-center gap-1 font-mono-num">
                              <Phone className="h-3 w-3 text-[#738BA8]" />
                              {phone}
                            </span>
                          )}
                          {area && !phone && <span>{area}</span>}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                          freshness.state === 'live'
                            ? 'border-[#34F59B]/40 bg-[#34F59B]/10 text-[#34F59B]'
                            : freshness.state === 'recent'
                              ? 'border-[#00D4FF]/40 bg-[#00D4FF]/10 text-[#00D4FF]'
                              : freshness.state === 'stale'
                                ? 'border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FBBF24]'
                                : 'border-[#243B5E] bg-[#070E1A] text-[#738BA8]'
                        }`}
                      >
                        {freshness.label}
                      </span>
                    </div>

                    {row.location && row.location.sharingEnabled ? (
                      <div className="space-y-1 pt-0.5">
                        <p className="text-[11px] text-[#F8FBFF] truncate">
                          <span className="text-[#00D4FF] font-semibold">Place:</span>{' '}
                          {row.location.place || 'GPS pin ready'}
                        </p>
                        <p className="text-[11px] text-[#9CB3D1] truncate">
                          <span className="text-[#34F59B] font-semibold">Road:</span>{' '}
                          {row.location.road || row.location.fullAddress}
                        </p>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="font-mono-num text-[10px] text-[#738BA8]">
                            GPS ±{Math.round(row.location.accuracy)}m
                          </span>
                          <button
                            type="button"
                            onClick={() => focusLocation(row.location!, 17)}
                            className="rounded border border-[#00D4FF]/40 bg-[#00D4FF]/10 px-2 py-0.5 text-[10px] font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer"
                          >
                            View on Map
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[10px] text-[#738BA8]">
                          GPS not shared from member&apos;s device
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyMemberShareLink(row.member, row.id)}
                          className="inline-flex items-center gap-1 rounded border border-[#243B5E] bg-[#070E1A] px-2 py-0.5 text-[10px] font-medium text-[#9CB3D1] hover:text-[#00D4FF] hover:border-[#00D4FF]/50 cursor-pointer"
                        >
                          {copiedKey === row.id ? (
                            <Check className="h-2.5 w-2.5 text-[#34F59B]" />
                          ) : (
                            <Copy className="h-2.5 w-2.5" />
                          )}
                          <span>{copiedKey === row.id ? 'Copied' : 'Share Link'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
