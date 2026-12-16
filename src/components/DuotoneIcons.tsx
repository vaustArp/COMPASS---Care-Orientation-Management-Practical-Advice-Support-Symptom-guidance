import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Handcrafted Duotone SVG Icon System for COMPASS (Option A — Soft-Pastel Studio Aesthetic).
 * Replaces generic single-weight wireframe icons with layered two-tone vector marks.
 */

export const DuotonePainIcon: React.FC<IconProps> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="10" fill="#FB7185" fillOpacity="0.22" />
    <circle cx="14" cy="14" r="5.5" fill="#F43F5E" fillOpacity="0.25" />
    <path
      d="M5.5 14.5H9.2L11.4 9.2L14.6 19.2L17.3 12.2L19.1 14.5H22.5"
      stroke="#E11D48"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuotoneBreathIcon: React.FC<IconProps> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <path
      d="M8.5 10.5C6.2 11.2 4.8 13.8 5.2 17.2C5.5 19.6 7.5 21 9.8 20.6C11.6 20.3 12.6 18.7 12.6 16.5V11.8C12.6 10.7 10.5 9.9 8.5 10.5Z"
      fill="#38BDF8"
      fillOpacity="0.32"
    />
    <path
      d="M19.5 10.5C21.8 11.2 23.2 13.8 22.8 17.2C22.5 19.6 20.5 21 18.2 20.6C16.4 20.3 15.4 18.7 15.4 16.5V11.8C15.4 10.7 17.5 9.9 19.5 10.5Z"
      fill="#38BDF8"
      fillOpacity="0.32"
    />
    <path
      d="M14 6.5V13.5M14 13.5L11.2 15.8M14 13.5L16.8 15.8"
      stroke="#0284C7"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9.5 10.4C7 11 5.3 13.6 5.6 17C5.9 19.4 7.8 20.8 10 20.4C11.7 20.1 12.5 18.5 12.5 16.5M18.5 10.4C21 11 22.7 13.6 22.4 17C22.1 19.4 20.2 20.8 18 20.4C16.3 20.1 15.5 18.5 15.5 16.5"
      stroke="#0284C7"
      strokeWidth="1.85"
      strokeLinecap="round"
    />
  </svg>
);

export const DuotoneNauseaIcon: React.FC<IconProps> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <path
      d="M14 5.8C14 5.8 7.5 12.8 7.5 17.4C7.5 21 10.4 23.8 14 23.8C17.6 23.8 20.5 21 20.5 17.4C20.5 12.8 14 5.8 14 5.8Z"
      fill="#FBBF24"
      fillOpacity="0.32"
      stroke="#D97706"
      strokeWidth="1.95"
      strokeLinejoin="round"
    />
    <path
      d="M11.2 17.8C11.5 19.4 12.7 20.5 14.3 20.6"
      stroke="#B45309"
      strokeWidth="1.85"
      strokeLinecap="round"
    />
  </svg>
);

export const DuotoneCalmMindIcon: React.FC<IconProps> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <path
      d="M14 6.5C9.9 6.5 6.8 9.5 6.8 13.4C6.8 15.8 8 17.8 9.8 19.1V21.5H18.2V19.1C20 17.8 21.2 15.8 21.2 13.4C21.2 9.5 18.1 6.5 14 6.5Z"
      fill="#A78BFA"
      fillOpacity="0.28"
      stroke="#6D28D9"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    <path
      d="M11.2 13.6C12 12.4 13.2 12.4 14 13.6C14.8 14.8 16 14.8 16.8 13.6"
      stroke="#6D28D9"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

export const DuotoneFeverIcon: React.FC<IconProps> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <rect
      x="11.5"
      y="5.2"
      width="5"
      height="13"
      rx="2.5"
      fill="#34D399"
      fillOpacity="0.28"
    />
    <circle cx="14" cy="19.8" r="4.2" fill="#10B981" fillOpacity="0.34" />
    <path
      d="M11.5 16.4V7.7C11.5 6.3 12.6 5.2 14 5.2C15.4 5.2 16.5 6.3 16.5 7.7V16.4C17.8 17.2 18.6 18.5 18.6 20.1C18.6 22.6 16.5 24.5 14 24.5C11.5 24.5 9.4 22.6 9.4 20.1C9.4 18.5 10.2 17.2 11.5 16.4Z"
      stroke="#059669"
      strokeWidth="1.9"
    />
    <circle cx="14" cy="20.1" r="1.8" fill="#059669" />
    <path d="M14 11.5V18.5" stroke="#059669" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

export const DuotoneVoiceTriageIcon: React.FC<IconProps> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <rect x="11.5" y="5.5" width="9" height="14" rx="4.5" fill="#38BDF8" fillOpacity="0.32" stroke="#0369A1" strokeWidth="2" />
    <path
      d="M7.5 15.5C7.5 20.2 11.3 23.8 16 23.8C20.7 23.8 24.5 20.2 24.5 15.5M16 23.8V27.2M12.2 27.2H19.8"
      stroke="#0369A1"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path d="M14 11.2H18M14 14.2H17" stroke="#0284C7" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const DuotoneJournalChartIcon: React.FC<IconProps> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <rect x="6.5" y="6" width="19" height="21" rx="4.5" fill="#34D399" fillOpacity="0.25" stroke="#047857" strokeWidth="2" />
    <path d="M11.5 5V8M20.5 5V8" stroke="#047857" strokeWidth="2" strokeLinecap="round" />
    <path
      d="M10.5 19.5L14.2 15.8L17.4 18.2L21.5 13.2"
      stroke="#059669"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="21.5" cy="13.2" r="1.8" fill="#047857" />
  </svg>
);

export const DuotoneDoctorBriefIcon: React.FC<IconProps> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <rect x="7" y="5.5" width="18" height="22" rx="4" fill="#A78BFA" fillOpacity="0.26" stroke="#5B21B6" strokeWidth="2" />
    <path d="M11.5 12H20.5M11.5 16.2H18.5M11.5 20.4H15.5" stroke="#5B21B6" strokeWidth="2" strokeLinecap="round" />
    <circle cx="21.5" cy="21.5" r="4.2" fill="#EDE9FE" stroke="#5B21B6" strokeWidth="1.8" />
    <path d="M20 21.5L21.1 22.6L23.2 20.4" stroke="#5B21B6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuotonePillClockIcon: React.FC<IconProps> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <rect
      x="5.5"
      y="13.5"
      width="13"
      height="7"
      rx="3.5"
      transform="rotate(-35 5.5 13.5)"
      fill="#38BDF8"
      fillOpacity="0.32"
      stroke="#0369A1"
      strokeWidth="1.9"
    />
    <circle cx="19.2" cy="18.8" r="5.2" fill="#E0F2FE" stroke="#0369A1" strokeWidth="1.85" />
    <path d="M19.2 16.4V18.9L21 20" stroke="#0369A1" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
