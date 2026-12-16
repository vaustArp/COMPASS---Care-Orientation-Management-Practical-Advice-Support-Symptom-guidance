import React from 'react';
import { RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="smartphone-shell flex min-h-[100dvh] flex-col items-center justify-center p-6 text-center">
          <div className="compass-surface w-full rounded-3xl p-6">
            <h1 className="text-base font-extrabold compass-ink">
              Halaman Perlu Dimuat Ulang
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed compass-ink-secondary">
              Seluruh catatan gejala dan jadwal obat Anda tetap tersimpan aman di memori HP ini. Bila pasien mengalami kondisi darurat medis, segera hubungi 119 atau IGD terdekat.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0b6e99] px-4 py-2.5 text-xs font-bold text-white"
              >
                <RotateCcw className="h-4 w-4" />
                Muat Ulang COMPASS
              </button>
              <a
                href="tel:119"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-800"
              >
                Panggil Darurat 119
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
