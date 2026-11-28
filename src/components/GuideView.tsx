import React from 'react';
import { MapPin, MessageCircle, ShieldCheck } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface GuideViewProps {
  onStartSearching: () => void;
}

export const GuideView: React.FC<GuideViewProps> = ({ onStartSearching }) => {
  return (
    <div className="max-w-4xl mx-auto rounded-2xl bg-white/78 backdrop-blur-xl border border-white/75 shadow-sm p-6 sm:p-10">
      <div className="max-w-2xl">
        <p className="text-xs font-medium text-emerald-800 mb-1.5">
          Panduan Singkat
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
          Cara Memesan Gojek Mandiri dengan Cepat dan Aman
        </h1>
        <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
          Seluruh akun driver didaftarkan dan diverifikasi secara khusus oleh Admin aplikasi. Pemesan terhubung langsung ke WhatsApp driver terdekat tanpa potongan tambahan.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6 pt-8 border-t border-slate-900/10">
        <div className="space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
            <MapPin className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            01. Tentukan Titik Lokasi
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Aktifkan GPS atau pilih area terdekat Anda untuk menemukan driver Gojek Mandiri yang berada di sekitar titik jemput.
          </p>
        </div>

        <div className="space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            02. Pilih Driver Terdekat
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Sistem menampilkan driver terdekat dalam jangkauan yang dapat dipilih. Driver di luar lokasi tetap terlihat untuk informasi, tetapi tidak dapat dipilih.
          </p>
        </div>

        <div className="space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
            <MessageCircle className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            03. Chat via WhatsApp
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Klik tombol Chat via WhatsApp untuk langsung terhubung ke driver terpilih dengan detail titik jemput dan tujuan yang sudah terisi.
          </p>
        </div>
      </div>

      <div className="mt-8 pt-6 border-t border-slate-900/10 flex flex-wrap items-center justify-between gap-4">
        <p className="text-xs text-slate-600">
          Ingin mendaftar sebagai driver? Hubungi Admin aplikasi untuk pembuatan akun resmi.
        </p>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onStartSearching}
            className="px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
          >
            Mulai Cari Driver
          </button>
        </div>
      </div>
    </div>
  );
};
