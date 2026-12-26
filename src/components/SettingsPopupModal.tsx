import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Database,
  HardDrive,
  Landmark,
  MapPin,
  PhoneCall,
  ShieldCheck,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { DepotAppState, MemberLiveLocation, SettingsSubPage } from '../types/depot';
import { isDistributionMember } from '../utils/depotCalculators';
import {
  computeSecurityScore,
  CyberSecurityConfig,
  loadCyberSecurityConfig,
} from '../utils/cyberSecurity';

export interface SettingsMenuItem {
  id: Exclude<SettingsSubPage, 'main'>;
  label: string;
  subtitle: string;
  badge: string;
  Icon: React.ComponentType<{ className?: string }>;
}

export function buildSettingsMenuItems(
  appState: DepotAppState,
  cloudUser: User | null,
  driveConnected = false,
  cyberSecurityConfig?: CyberSecurityConfig,
  memberLocations?: MemberLiveLocation[]
): SettingsMenuItem[] {
  const salesCount = appState.members.filter((m) => !isDistributionMember(m)).length;
  const distCount = appState.members.filter((m) => isDistributionMember(m)).length;
  const liveCount = (memberLocations || []).filter((l) => l.sharingEnabled).length;
  const secCfg = cyberSecurityConfig || loadCyberSecurityConfig();
  const secScore = computeSecurityScore(appState, secCfg, cloudUser);

  return [
    {
      id: 'member_list',
      label: 'Member List',
      subtitle: `${salesCount} Sales · ${appState.members.length} Total`,
      badge: String(salesCount),
      Icon: Users,
    },
    {
      id: 'distribution_members',
      label: 'Distribution Member',
      subtitle: 'Delivery & DA 2% commission team',
      badge: String(distCount),
      Icon: Truck,
    },
    {
      id: 'member_taka_joma',
      label: 'Member Deposit Form',
      subtitle: 'Submit & approve Taka Joma slips',
      badge: String(appState.memberTakaJoma.length),
      Icon: Landmark,
    },
    {
      id: 'sales_upload',
      label: 'Monthly Sales Upload',
      subtitle: 'Add sales or import Excel / CSV',
      badge: String(appState.monthlySales.length),
      Icon: TrendingUp,
    },
    {
      id: 'online_payment',
      label: 'Online Payment',
      subtitle: 'Cash, Nagad, Bkash, IBBL & Transfer',
      badge: appState.onlinePaymentConfig.isOnlinePaymentEnabled ? 'ON' : 'OFF',
      Icon: Wallet,
    },
    {
      id: 'voice_call_center',
      label: 'Voice Summary & Call Queue',
      subtitle: 'Due reminders & Bangla female speech',
      badge: 'Voice',
      Icon: PhoneCall,
    },
    {
      id: 'backup_restore',
      label: 'Export Backup',
      subtitle: 'Export JSON backup, PNG report & restore',
      badge: 'JSON',
      Icon: Database,
    },
    {
      id: 'google_drive',
      label: driveConnected ? 'Google Drive Saved' : 'Google Drive Backup',
      subtitle: driveConnected
        ? 'Drive connected · Save & restore backups'
        : 'Store & restore depot data in Google Drive',
      badge: driveConnected ? 'Saved' : 'Drive',
      Icon: HardDrive,
    },
    {
      id: 'cloud_sync',
      label: cloudUser ? 'Cloud Synced' : 'Cloud Sync (Local Mode)',
      subtitle: cloudUser ? cloudUser.email || 'Connected' : 'Local mode',
      badge: cloudUser ? 'Synced' : 'Local',
      Icon: cloudUser ? Cloud : CloudOff,
    },
    {
      id: 'live_location',
      label: 'Live Location (GPS Map)',
      subtitle:
        liveCount > 0
          ? `${liveCount} member${liveCount === 1 ? '' : 's'} sharing · Place, Road & Map`
          : 'Google Maps · Phone search & real GPS',
      badge: liveCount > 0 ? `${liveCount} Live` : 'Map',
      Icon: MapPin,
    },
    {
      id: 'security',
      label: 'Cyber Security',
      subtitle: secCfg.twoFactorEnabled
        ? `2FA ON · Score ${secScore.score}/100`
        : `Score ${secScore.score}/100 · Lockout & Audit`,
      badge: secCfg.twoFactorEnabled ? `2FA ${secScore.grade}` : `${secScore.score}%`,
      Icon: ShieldCheck,
    },
  ];
}

interface SettingsPopupModalProps {
  isOpen: boolean;
  appState: DepotAppState;
  cloudUser: User | null;
  driveConnected?: boolean;
  cyberSecurityConfig?: CyberSecurityConfig;
  memberLocations?: MemberLiveLocation[];
  activeSubPage: SettingsSubPage;
  isSettingsTabActive: boolean;
  onSelectSubPage: (sub: Exclude<SettingsSubPage, 'main'>) => void;
  onClose: () => void;
}

export const SettingsPopupModal: React.FC<SettingsPopupModalProps> = ({
  isOpen,
  appState,
  cloudUser,
  driveConnected = false,
  cyberSecurityConfig,
  memberLocations,
  activeSubPage,
  isSettingsTabActive,
  onSelectSubPage,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) {
      setAnchorPos(null);
      return;
    }

    const computePosition = () => {
      if (window.innerWidth < 768) {
        setAnchorPos(null);
        return;
      }
      const trigger = document.querySelector('[data-sidebar-tab="settings"]') as HTMLElement | null;
      if (!trigger) {
        setAnchorPos({ top: 120, left: 216 });
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const menuHeight = menuRef.current?.offsetHeight || 420;
      const maxTop = Math.max(12, window.innerHeight - menuHeight - 16);
      const top = Math.min(Math.max(12, rect.top), maxTop);
      setAnchorPos({
        top,
        left: rect.right + 8,
      });
    };

    computePosition();
    window.addEventListener('resize', computePosition);
    return () => window.removeEventListener('resize', computePosition);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const menuItems = buildSettingsMenuItems(
    appState,
    cloudUser,
    driveConnected,
    cyberSecurityConfig,
    memberLocations
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings Menu"
      className={`no-print fixed inset-0 z-50 ${
        anchorPos
          ? 'bg-transparent'
          : 'flex items-center justify-center bg-slate-900/20 p-4'
      }`}
      onClick={onClose}
    >
      <div
        ref={menuRef}
        style={anchorPos ? { top: `${anchorPos.top}px`, left: `${anchorPos.left}px` } : undefined}
        className={`${
          anchorPos ? 'fixed' : 'relative'
        } w-[240px] max-w-[90vw] max-h-[85dvh] overflow-y-auto rounded-lg border border-slate-200/90 bg-white p-1.5 shadow-[0_8px_28px_rgba(15,23,42,0.14)]`}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="px-3 pt-1 pb-1.5 text-[13px] font-semibold text-slate-900">
          Settings
        </p>

        <div className="space-y-0.5">
          {menuItems.map((item) => {
            const isSelected = isSettingsTabActive && activeSubPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSubPage(item.id)}
                className={`block w-full rounded-md px-3 py-1.5 text-left text-[13px] leading-snug transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#EEF6FF] font-medium text-[#2563EB]'
                    : 'font-normal text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
