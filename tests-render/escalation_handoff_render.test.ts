import 'fake-indexeddb/auto';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PATIENT_PROFILE } from '../src/db/database';
import { runClinicalAnalytics } from '../src/services/analyticsEngine';
import { EscalationAlertCard } from '../src/components/EscalationAlertCard';
import { HandoffCard } from '../src/components/HandoffCard';
import { HomeTab } from '../src/components/HomeTab';
import { subtractDaysDateKey } from '../src/utils/dateUtils';
import type { EsasLog, EsasScores, PatientProfile } from '../src/types/clinical';

const NOW = new Date(2026, 11, 18, 12, 0, 0);

const ZERO: EsasScores = {
  pain: 0,
  tired: 0,
  drowsy: 0,
  nausea: 0,
  appetite: 0,
  sob: 0,
  depression: 0,
  anxiety: 0,
  wellbeing: 0,
  other_score: 0,
};

function severePainLogs(): EsasLog[] {
  return [0, 1, 2].map((daysAgo) => {
    const d = new Date(NOW);
    d.setDate(d.getDate() - daysAgo);
    return {
      log_id: `l${daysAgo}`,
      timestamp: d.toISOString(),
      date_key: subtractDaysDateKey(daysAgo, NOW),
      filled_by: 'Keluarga' as const,
      scores: { ...ZERO, pain: 8 },
      other_label: '',
      notes: '',
      time_block: 'Siang' as const,
    };
  });
}

function analytics(esasLogs: EsasLog[]) {
  return runClinicalAnalytics({
    rangeDays: 7,
    esasLogs,
    medSchedules: [],
    medEvents: [],
    triageSessions: [],
    nowDate: NOW,
  });
}

const withDoctor: PatientProfile = {
  ...DEFAULT_PATIENT_PROFILE,
  emergency_contacts: [
    ...DEFAULT_PATIENT_PROFILE.emergency_contacts,
    { id: 'ec-dr', role: 'Dokter Onkologi', name: 'dr. Sari', phone: '0812-3456-7890' },
  ],
};

describe('Render komponen tambahan', () => {
  it('kartu eskalasi: tidak menampilkan apa pun bila tidak ada peringatan', () => {
    const html = renderToString(
      React.createElement(EscalationAlertCard, {
        analytics: analytics([]),
        profile: DEFAULT_PATIENT_PROFILE,
        onNavigateToBrief: () => {},
      })
    );
    expect(html).toBe('');
  });

  it('kartu eskalasi: menampilkan peringatan mendesak + tombol hubungi kontak dokter', () => {
    const html = renderToString(
      React.createElement(EscalationAlertCard, {
        analytics: analytics(severePainLogs()),
        profile: withDoctor,
        onNavigateToBrief: () => {},
      })
    );
    expect(html).toContain('Segera Hubungi Tim');
    expect(html).toContain('Nyeri berat 3 hari berturut-turut');
    // Memakai sanitizePhoneForTel bawaan aplikasi (tanda hubung dipertahankan)
    expect(html).toContain('href="tel:0812-3456-7890"');
    expect(html).toContain('Hubungi <!-- -->Dokter Onkologi');
    expect(html).toContain('hubungi 119');
    expect(html).toContain('bukan diagnosis');
  });

  it('kartu eskalasi: tanpa kontak dokter, tidak ada tautan tel dan muncul petunjuk', () => {
    const html = renderToString(
      React.createElement(EscalationAlertCard, {
        analytics: analytics(severePainLogs()),
        profile: DEFAULT_PATIENT_PROFILE,
        onNavigateToBrief: () => {},
      })
    );
    expect(html).not.toContain('href="tel:');
    expect(html).toContain('Tambahkan kontak dokter di Pengaturan');
  });

  it('kartu serah-terima: dirender tanpa error saat data belum dimuat', () => {
    const html = renderToString(
      React.createElement(HandoffCard, { profile: DEFAULT_PATIENT_PROFILE })
    );
    expect(html).toContain('Serah-Terima Pendamping');
    expect(html).toContain('Nama saya di HP ini');
    expect(html).toContain('Belum Ada Pemberian Obat');
  });

  it('Beranda: bagian lama tetap utuh dan bagian baru ikut tampil', () => {
    const html = renderToString(
      React.createElement(HomeTab, {
        profile: withDoctor,
        isOnline: true,
        isStandalone: false,
        analytics: analytics(severePainLogs()),
        evaluatedSchedules: [],
        onToggleNightMode: () => {},
        onOpenSettings: () => {},
        onOpenInstallSheet: () => {},
        onSyncCalendarAlarm: () => {},
        onNavigateToTriageVoice: () => {},
        onNavigateToTree: () => {},
        onNavigateToEsasForm: () => {},
        onNavigateToMeds: () => {},
        onNavigateToBrief: () => {},
        onQuickSearchFact: () => {},
        onMarkMedTaken: () => {},
        onSnoozeMed15m: () => {},
      })
    );
    // Bagian lama
    expect(html).toContain('Bantuan Cepat Gejala');
    expect(html).toContain('Layanan Pendamping');
    expect(html).toContain('Jadwal Obat Hari Ini');
    expect(html).toContain('Perhatian untuk Kontrol Dokter'); // strip lama tetap ada
    // Bagian baru
    expect(html).toContain('Segera Hubungi Tim');
    expect(html).toContain('Serah-Terima Pendamping');
  });
});
