import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Custom Hand-Crafted Vector Icons exported directly from the COMPASS Figma Design File.
 * Served locally from /icons/*.svg for 100% offline PWA reliability and pixel-exact geometry.
 */

export const DuotonePainIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/pain.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotoneBreathIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/breath.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotoneNauseaIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/nausea.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotoneCalmMindIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/calm-mind.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotoneFeverIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/fever.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotoneVoiceTriageIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/voice-triage.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotoneJournalChartIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/journal-chart.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotoneDoctorBriefIcon: React.FC<IconProps> = ({ className = 'h-8 w-8' }) => (
  <img
    src="/icons/doctor-brief.svg"
    alt=""
    width={32}
    height={32}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);

export const DuotonePillClockIcon: React.FC<IconProps> = ({ className = 'h-7 w-7' }) => (
  <img
    src="/icons/pill-clock.svg"
    alt=""
    width={28}
    height={28}
    aria-hidden="true"
    className={`block shrink-0 ${className}`}
  />
);
