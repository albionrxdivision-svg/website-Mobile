import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, PhoneCall, RotateCcw, Square, Volume2 } from 'lucide-react';
import {
  CallQueueStatus,
  Member,
  MemberTakaJoma,
  MonthlySalesRecord,
  ReportScope,
  VoiceAgentId,
  VoiceCallCenterPrefs,
} from '../types/depot';
import {
  calculateMemberSummary,
  compareMembersByHierarchy,
  formatTaka,
  isDistributionMember,
  selectMpoOnlyTarget,
} from '../utils/depotCalculators';

interface VoiceCallCenterPanelProps {
  members: Member[];
  monthlySales: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  selectedMonth: string;
  scope: ReportScope;
  prefs: VoiceCallCenterPrefs;
  onUpdatePrefs: (next: VoiceCallCenterPrefs) => void;
}

const VOICE_PERSONAS: Array<{ id: VoiceAgentId; name: string; label: string; rate: number }> = [
  { id: 'nadia', name: 'Nadia', label: 'Female · Bangla', rate: 1.0 },
  { id: 'farhana', name: 'Farhana', label: 'Female · Soft', rate: 0.96 },
  { id: 'sumaiya', name: 'Sumaiya', label: 'Female · Clear', rate: 1.04 },
  { id: 'nusrat', name: 'Nusrat', label: 'Female · Warm', rate: 0.98 },
];

const WEEKDAYS = [
  { day: 6, label: 'Sat' },
  { day: 0, label: 'Sun' },
  { day: 1, label: 'Mon' },
  { day: 2, label: 'Tue' },
  { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' },
  { day: 5, label: 'Fri' },
];

const QUICK_HOURS = [9, 10, 11, 14, 16, 20];

const BANGLA_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

function formatBanglaPeriod(selectedMonth: string, scope: ReportScope): string {
  if (scope !== 'selected_month' || !selectedMonth) return 'সর্বমোট';
  const [yrStr, moStr] = selectedMonth.split('-');
  const moIdx = Number.parseInt(moStr || '', 10) - 1;
  const monthName = BANGLA_MONTHS[moIdx] || selectedMonth;
  return yrStr ? `${monthName} ${yrStr}` : monthName;
}

function formatBanglaNumber(amount: number): string {
  return Math.round(amount).toLocaleString('bn-BD');
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

export const VoiceCallCenterPanel: React.FC<VoiceCallCenterPanelProps> = ({
  members,
  monthlySales,
  submissions,
  selectedMonth,
  scope,
  prefs,
  onUpdatePrefs,
}) => {
  const [voiceScope, setVoiceScope] = useState<'all_dues' | 'single'>('all_dues');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingVoice, setIsLoadingVoice] = useState(false);
  const [activeSpeakKey, setActiveSpeakKey] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      abortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const dueQueue = useMemo(() => {
    const salesTeam = members.filter((m) => !isDistributionMember(m));
    const mpoTargets = selectMpoOnlyTarget(salesTeam);
    return [...mpoTargets]
      .sort(compareMembersByHierarchy)
      .map((member) => ({
        member,
        summary: calculateMemberSummary(member, monthlySales, submissions, selectedMonth, scope),
      }))
      .filter((item) => item.summary.dues > 0)
      .sort((a, b) => b.summary.dues - a.summary.dues);
  }, [members, monthlySales, submissions, selectedMonth, scope]);

  const stopPlayback = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsLoadingVoice(false);
    setIsSpeaking(false);
    setActiveSpeakKey(null);
  };

  const speakWithBrowserFemaleVoice = (text: string, speakKey = 'browser-fallback'): boolean => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    stopPlayback();
    setActiveSpeakKey(speakKey);

    const persona = VOICE_PERSONAS.find((v) => v.id === prefs.selectedVoice) || VOICE_PERSONAS[0];
    const voices = window.speechSynthesis.getVoices();
    const femalePattern =
      /nabonita|tanishaa|bashundhara|piya|kalpana|sadia|nadia|female|woman|girl|google\s*(বাংলা|bengali|bangla)|\b(ban|bin)\b/i;
    const malePattern = /pradeep|bashkar|bhaskar|hemant|rahul|arjun|\bmale\b|\bman\b|\bboy\b|\b(bdb|bnm)\b/i;

    const bnVoices = voices.filter(
      (v) => v.lang.toLowerCase().startsWith('bn') || /bengali|bangla|বাংলা/i.test(v.name)
    );
    const chosen =
      bnVoices.find((v) => femalePattern.test(v.name) && !malePattern.test(v.name)) ||
      bnVoices.find((v) => !malePattern.test(v.name)) ||
      bnVoices[0];

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = chosen?.lang || 'bn-BD';
    if (chosen) utterance.voice = chosen;
    utterance.pitch = chosen && malePattern.test(chosen.name) ? 1.38 : 1.18;
    utterance.rate = persona.rate;
    utterance.onend = () => {
      setIsSpeaking(false);
      setActiveSpeakKey(null);
    };
    utterance.onerror = () => {
      setIsSpeaking(false);
      setActiveSpeakKey(null);
    };
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
    return true;
  };

  const playAudioUrl = async (url: string, rate: number) => {
    const audio = new Audio(url);
    audio.playbackRate = rate;
    audioRef.current = audio;
    audio.onended = () => {
      setIsSpeaking(false);
      setActiveSpeakKey(null);
      audioRef.current = null;
    };
    audio.onerror = () => {
      setIsSpeaking(false);
      setActiveSpeakKey(null);
      audioRef.current = null;
      setVoiceError('অডিও চালু করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    };
    setIsSpeaking(true);
    await audio.play();
  };

  const speakBanglaText = async (text: string, speakKey: string) => {
    stopPlayback();
    setVoiceError(null);
    setLastSpokenText(text);
    setActiveSpeakKey(speakKey);

    const persona = VOICE_PERSONAS.find((v) => v.id === prefs.selectedVoice) || VOICE_PERSONAS[0];
    const cacheKey = `${persona.id}::${text}`;
    const cachedUrl = audioCacheRef.current.get(cacheKey);

    if (cachedUrl) {
      try {
        await playAudioUrl(cachedUrl, persona.rate);
      } catch {
        if (!speakWithBrowserFemaleVoice(text, speakKey)) {
          setIsSpeaking(false);
          setActiveSpeakKey(null);
          setVoiceError('অডিও চালু করতে সমস্যা হয়েছে।');
        }
      }
      return;
    }

    // Static GitHub Pages & Android Built-in WebView use browser speech synthesis seamlessly when /api/tts is unavailable
    if (typeof window !== 'undefined' && window.location.hostname === 'appassets.local') {
      if (!speakWithBrowserFemaleVoice(text, speakKey)) {
        setVoiceError('এই ডিভাইসে ব্রাউজার ভয়েস সমর্থিত নয়।');
      }
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoadingVoice(true);

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceId: persona.id }),
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };

      if (!res.ok || !payload.audioBase64) {
        if (controller.signal.aborted) return;
        setIsLoadingVoice(false);
        if (speakWithBrowserFemaleVoice(text, speakKey)) {
          return;
        }
        throw new Error('ফিমেল বাংলা ভয়েস চালু করা যায়নি।');
      }

      const objectUrl = base64ToBlobUrl(
        payload.audioBase64,
        payload.mimeType || 'audio/wav'
      );
      audioCacheRef.current.set(cacheKey, objectUrl);

      if (controller.signal.aborted) return;
      setIsLoadingVoice(false);
      await playAudioUrl(objectUrl, persona.rate);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setIsLoadingVoice(false);
      if (speakWithBrowserFemaleVoice(text, speakKey)) {
        return;
      }
      setIsSpeaking(false);
      setActiveSpeakKey(null);
      setVoiceError(
        err instanceof Error ? err.message : 'ফিমেল বাংলা ভয়েস চালু করা যায়নি।'
      );
    }
  };

  const handleSpeakSummary = () => {
    const banglaPeriod = formatBanglaPeriod(selectedMonth, scope);
    if (voiceScope === 'single') {
      const target =
        dueQueue.find((q) => q.member.id === selectedMemberId) || dueQueue[0];
      if (!target) {
        void speakBanglaText(
          `রংপুর ডিপোর ${banglaPeriod} সময়ের জন্য কোনো বকেয়া বাকি নেই।`,
          'summary'
        );
        return;
      }
      void speakBanglaText(
        `আসসালামু আলাইকুম ${target.member.name}। রংপুর ডিপোর ${banglaPeriod} সময়ে আপনার মোট সেলস ${formatBanglaNumber(
          target.summary.totalSales
        )} টাকা, অনুমোদিত জমা ${formatBanglaNumber(
          target.summary.approvedJoma
        )} টাকা এবং বর্তমান বকেয়া ${formatBanglaNumber(
          target.summary.dues
        )} টাকা। অনুগ্রহ করে দ্রুত বকেয়া টাকা জমা দিন।`,
        'summary'
      );
      return;
    }

    if (dueQueue.length === 0) {
      void speakBanglaText(
        `রংপুর ডিপোর ${banglaPeriod} সময়ের হিসাব অনুযায়ী সবার বকেয়া পরিশোধ রয়েছে।`,
        'summary'
      );
      return;
    }

    const totalDues = dueQueue.reduce((acc, q) => acc + q.summary.dues, 0);
    const topNames = dueQueue
      .slice(0, 5)
      .map((q) => `${q.member.name}, বকেয়া ${formatBanglaNumber(q.summary.dues)} টাকা`)
      .join('। ');
    void speakBanglaText(
      `রংপুর ডিপোর ${banglaPeriod} সময়ের বকেয়া রিপোর্ট। মোট ${formatBanglaNumber(
        dueQueue.length
      )} জন সদস্যের কাছে সর্বমোট বকেয়া ${formatBanglaNumber(
        totalDues
      )} টাকা। ${topNames}।`,
      'summary'
    );
  };

  const toggleDay = (day: number) => {
    const exists = prefs.enabledDays.includes(day);
    const nextDays = exists
      ? prefs.enabledDays.filter((d) => d !== day)
      : [...prefs.enabledDays, day];
    onUpdatePrefs({ ...prefs, enabledDays: nextDays });
  };

  const setQueueStatus = (memberId: string, status: CallQueueStatus) => {
    onUpdatePrefs({
      ...prefs,
      callStatuses: { ...prefs.callStatuses, [memberId]: status },
    });
  };

  return (
    <div className="divide-y divide-slate-200">
      {/* Voice Summary Controls */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-black">Voice Summary Report</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isLoadingVoice && activeSpeakKey === 'summary'}
              onClick={handleSpeakSummary}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[38px] cursor-pointer"
            >
              {isLoadingVoice && activeSpeakKey === 'summary' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              <span>
                {isLoadingVoice && activeSpeakKey === 'summary'
                  ? 'Preparing Female Voice...'
                  : isSpeaking && activeSpeakKey === 'summary'
                  ? 'Restart Voice'
                  : 'Play Bangla Summary'}
              </span>
            </button>
            {(isSpeaking || isLoadingVoice) && (
              <button
                type="button"
                onClick={stopPlayback}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-black min-h-[38px] cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>

        {voiceError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-black">
            <span>{voiceError}</span>
            {lastSpokenText && (
              <button
                type="button"
                onClick={() => speakWithBrowserFemaleVoice(lastSpokenText)}
                className="rounded-md border border-sky-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-black cursor-pointer"
              >
                Browser Voice দিয়ে শুনুন
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-medium text-black mb-1.5">Voice Persona</p>
            <div className="flex flex-wrap gap-1.5">
              {VOICE_PERSONAS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, selectedVoice: v.id })}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                    prefs.selectedVoice === v.id
                      ? 'border-sky-500 bg-sky-50 text-black'
                      : 'border-slate-200 bg-slate-50 text-black'
                  }`}
                >
                  {v.name} · {v.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-black mb-1.5">Report Scope</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setVoiceScope('all_dues')}
                className={`rounded-md border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  voiceScope === 'all_dues'
                    ? 'border-sky-500 bg-sky-50 text-black'
                    : 'border-slate-200 bg-slate-50 text-black'
                }`}
              >
                All Due Members
              </button>
              <button
                type="button"
                onClick={() => setVoiceScope('single')}
                className={`rounded-md border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  voiceScope === 'single'
                    ? 'border-sky-500 bg-sky-50 text-black'
                    : 'border-slate-200 bg-slate-50 text-black'
                }`}
              >
                Single Member
              </button>
              {voiceScope === 'single' && dueQueue.length > 0 && (
                <select
                  value={selectedMemberId || dueQueue[0]?.member.id || ''}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-black"
                >
                  {dueQueue.map((q) => (
                    <option key={q.member.id} value={q.member.id}>
                      {q.member.name} ({formatTaka(q.summary.dues)})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Follow-up Call Schedule */}
      <div className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-black">Follow-Up Reminder Schedule</h4>
          <label className="inline-flex items-center gap-2 text-xs text-black cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.autoScheduleEnabled}
              onChange={(e) =>
                onUpdatePrefs({ ...prefs, autoScheduleEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-sky-600"
            />
            <span>Active</span>
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map((w) => {
            const active = prefs.enabledDays.includes(w.day);
            return (
              <button
                key={w.day}
                type="button"
                onClick={() => toggleDay(w.day)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  active
                    ? 'border-emerald-500 bg-emerald-50 text-black'
                    : 'border-slate-200 bg-slate-50 text-black'
                }`}
              >
                {w.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {QUICK_HOURS.map((hr) => (
            <button
              key={hr}
              type="button"
              onClick={() => onUpdatePrefs({ ...prefs, scheduledHour: hr, scheduledMinute: 0 })}
              className={`rounded-md border px-2.5 py-1 font-mono-num text-xs cursor-pointer ${
                prefs.scheduledHour === hr
                  ? 'border-sky-500 bg-sky-50 text-black'
                  : 'border-slate-200 bg-slate-50 text-black'
              }`}
            >
              {hr > 12 ? `${hr - 12}:00 PM` : hr === 12 ? '12:00 PM' : `${hr}:00 AM`}
            </button>
          ))}
        </div>
      </div>

      {/* Due Members Follow-Up Queue */}
      <div className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h4 className="text-sm font-semibold text-black">
            Due Collection Queue ({dueQueue.length})
          </h4>
          {Object.keys(prefs.callStatuses).length > 0 && (
            <button
              type="button"
              onClick={() => onUpdatePrefs({ ...prefs, callStatuses: {} })}
              className="inline-flex items-center gap-1 text-xs text-black hover:text-black cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Queue</span>
            </button>
          )}
        </div>

        {dueQueue.length === 0 ? (
          <p className="py-6 text-center text-sm text-black">
            No members have pending dues in this period.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {dueQueue.map(({ member, summary }) => {
              const status = prefs.callStatuses[member.id] || 'PENDING';
              const rowKey = `member:${member.id}`;
              const isRowLoading = isLoadingVoice && activeSpeakKey === rowKey;
              const isRowSpeaking = isSpeaking && activeSpeakKey === rowKey;

              return (
                <div
                  key={member.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-black">
                      {member.name} {member.code ? `(${member.code})` : ''}
                    </p>
                    <p className="text-xs text-black">
                      {member.designation || 'MPO'} · {member.area || member.depot} ·{' '}
                      <span className="font-mono-num font-semibold text-black">
                        Dues {formatTaka(summary.dues)}
                      </span>{' '}
                      · <span className="text-black">{status}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRowLoading}
                      onClick={() => {
                        if (isRowSpeaking) {
                          stopPlayback();
                          return;
                        }
                        void speakBanglaText(
                          `আসসালামু আলাইকুম ${member.name}, আপনার বর্তমান বকেয়া ${formatBanglaNumber(
                            summary.dues
                          )} টাকা। অনুগ্রহ করে বকেয়া টাকা জমা দিন।`,
                          rowKey
                        );
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer ${
                        isRowSpeaking || isRowLoading
                          ? 'border-sky-500 bg-sky-50 text-black'
                          : 'border-slate-200 bg-slate-50 text-black'
                      }`}
                    >
                      {isRowLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-black" />
                      ) : isRowSpeaking ? (
                        <Square className="h-3.5 w-3.5 text-black" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-black" />
                      )}
                      <span>{isRowSpeaking ? 'Stop' : 'Voice'}</span>
                    </button>
                    {member.phone && (
                      <a
                        href={`tel:${member.phone}`}
                        onClick={() => setQueueStatus(member.id, 'CALLED')}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        <span>Call</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setQueueStatus(member.id, 'ANSWERED')}
                      className="rounded-md border border-emerald-300 px-2.5 py-1.5 text-xs text-black cursor-pointer"
                    >
                      Answered
                    </button>
                    <button
                      type="button"
                      onClick={() => setQueueStatus(member.id, 'SKIPPED')}
                      className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-black cursor-pointer"
                    >
                      Skip
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
