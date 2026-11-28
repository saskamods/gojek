import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  RefreshCw,
  User as UserIcon,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { CustomerLocation, Driver, FIELD_LIMITS } from '../types';
import {
  AREA_PRESETS,
  buildWhatsappChatUrl,
  calculateDistanceKm,
  estimateArrivalMinutes,
  formatDistanceKm,
} from '../utils/geo';

interface DriverFinderViewProps {
  drivers: Driver[];
  loadingDrivers: boolean;
  customerLocation: CustomerLocation;
  onChangeLocation: (loc: CustomerLocation) => void;
  user: User | null;
  onOpenAdmin: () => void;
}

interface DriverWithDistance {
  driver: Driver;
  distanceKm: number;
  inRange: boolean;
  selectable: boolean;
}

const LOCAL_AREA_RADIUS_KM = 5;

export const DriverFinderView: React.FC<DriverFinderViewProps> = ({
  drivers,
  loadingDrivers,
  customerLocation,
  onChangeLocation,
  user,
  onOpenAdmin,
}) => {
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState<string>(user?.displayName || '');
  const [pickupDetail, setPickupDetail] = useState<string>(customerLocation.label);
  const [destination, setDestination] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showManualCoords, setShowManualCoords] = useState(false);
  const [manualLat, setManualLat] = useState(String(customerLocation.lat));
  const [manualLng, setManualLng] = useState(String(customerLocation.lng));
  const [orderNotice, setOrderNotice] = useState<string | null>(null);

  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Browser tidak mendukung deteksi GPS. Silakan pilih area di bawah.');
      return;
    }

    setGpsLoading(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        onChangeLocation({
          label: 'Lokasi GPS Saya',
          lat,
          lng,
          source: 'gps',
        });
        setManualLat(String(lat));
        setManualLng(String(lng));
        setPickupDetail('Lokasi GPS Saya');
        setSelectedDriverId(null);
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('Izin lokasi ditolak. Pilih titik area terdekat atau masukkan koordinat manual.');
        } else {
          setGpsError('Gagal membaca GPS. Silakan pilih titik area terdekat.');
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = AREA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setGpsError(null);
    onChangeLocation({
      label: `${preset.label}, ${preset.city}`,
      lat: preset.lat,
      lng: preset.lng,
      source: 'preset',
    });
    setManualLat(String(preset.lat));
    setManualLng(String(preset.lng));
    setPickupDetail(`${preset.label}, ${preset.city}`);
    setSelectedDriverId(null);
  };

  const handleApplyManualCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLat = Number(manualLat);
    const parsedLng = Number(manualLng);
    if (
      Number.isNaN(parsedLat) ||
      Number.isNaN(parsedLng) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      setGpsError('Koordinat tidak valid. Latitude -90..90 dan Longitude -180..180.');
      return;
    }
    setGpsError(null);
    onChangeLocation({
      label: pickupDetail.trim() || 'Titik Koordinat Kustom',
      lat: parsedLat,
      lng: parsedLng,
      source: 'manual',
    });
    setSelectedDriverId(null);
    setShowManualCoords(false);
  };

  const evaluatedDrivers = useMemo<DriverWithDistance[]>(() => {
    return drivers
      .filter((d) => d.isActive)
      .map((driver) => {
        const distanceKm = calculateDistanceKm(
          customerLocation.lat,
          customerLocation.lng,
          driver.lat,
          driver.lng
        );
        const inRange = distanceKm <= LOCAL_AREA_RADIUS_KM;
        const selectable = inRange && driver.isAvailable;
        return {
          driver,
          distanceKm,
          inRange,
          selectable,
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [drivers, customerLocation.lat, customerLocation.lng]);

  const nearbyDrivers = useMemo(
    () => evaluatedDrivers.filter((item) => item.inRange),
    [evaluatedDrivers]
  );

  const outOfAreaDrivers = useMemo(
    () => evaluatedDrivers.filter((item) => !item.inRange),
    [evaluatedDrivers]
  );

  const selectedDriverEntry = useMemo(
    () => nearbyDrivers.find((item) => item.driver.id === selectedDriverId && item.selectable) || null,
    [nearbyDrivers, selectedDriverId]
  );

  const handleWhatsappClick = async (entry: DriverWithDistance) => {
    setOrderNotice(
      `Membuka chat WhatsApp dengan ${entry.driver.name}.`
    );

    if (user && user.emailVerified) {
      const pickupText = (pickupDetail || customerLocation.label).slice(0, FIELD_LIMITS.ADDRESS_MAX);
      const destText = (destination || 'Akan diinfokan di WhatsApp').slice(0, FIELD_LIMITS.ADDRESS_MAX);
      const safeName = (customerName || user.displayName || 'Pemesan')
        .trim()
        .slice(0, FIELD_LIMITS.NAME_MAX);

      if (safeName.length >= FIELD_LIMITS.NAME_MIN && pickupText.length >= FIELD_LIMITS.ADDRESS_MIN) {
        try {
          await addDoc(collection(db, 'orders'), {
            customerId: user.uid,
            customerName: safeName,
            driverId: entry.driver.id,
            driverName: entry.driver.name.slice(0, FIELD_LIMITS.NAME_MAX),
            pickupLabel: pickupText,
            destinationLabel: destText.length >= 2 ? destText : 'Tujuan di chat',
            distanceKm: Number(entry.distanceKm.toFixed(2)),
            status: 'whatsapp_initiated',
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'orders');
        }
      }
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Left Column: Customer Location & Order Details */}
      <section className="lg:col-span-5 flex flex-col rounded-2xl bg-white/75 backdrop-blur-xl border border-white/70 shadow-sm p-6 sm:p-8">
        <div className="mb-6">
          <p className="text-xs font-medium text-emerald-800 mb-1.5">
            Pemesanan Ojek Langsung
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
            Temukan Driver Terdekat dari Lokasi Anda
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Pilih driver dalam radius terdekat, lalu hubungi langsung lewat WhatsApp tanpa perantara.
          </p>
        </div>

        {/* Location Controls */}
        <div className="space-y-4 pb-6 border-b border-slate-900/10">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-900">
              Titik Lokasi Pemesan
            </span>
            <button
              type="button"
              onClick={() => setShowManualCoords((prev) => !prev)}
              className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap shrink-0"
            >
              {showManualCoords ? 'Tutup Koordinat' : 'Ubah Koordinat'}
            </button>
          </div>

          <button
            type="button"
            onClick={handleDetectGps}
            disabled={gpsLoading}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-60 transition-colors"
          >
            {gpsLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Navigation className="w-4 h-4" />
            )}
            <span>{gpsLoading ? 'Mendeteksi Lokasi GPS...' : 'Gunakan Lokasi Saya (GPS)'}</span>
          </button>

          <div>
            <label htmlFor="preset-area" className="block text-xs font-medium text-slate-600 mb-1.5">
              Atau pilih titik area cepat
            </label>
            <div className="relative">
              <select
                id="preset-area"
                value={
                  AREA_PRESETS.find(
                    (p) =>
                      Math.abs(p.lat - customerLocation.lat) < 0.0001 &&
                      Math.abs(p.lng - customerLocation.lng) < 0.0001
                  )?.id || ''
                }
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="w-full rounded-xl bg-white/80 border border-slate-200/90 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              >
                <option value="" disabled>
                  Pilih wilayah titik jemput...
                </option>
                {AREA_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} — {preset.city}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showManualCoords && (
            <form
              onSubmit={handleApplyManualCoords}
              className="p-3.5 rounded-xl bg-white/70 border border-slate-200/80 space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Latitude</label>
                  <input
                    type="text"
                    value={manualLat}
                    onChange={(e) => setManualLat(e.target.value)}
                    className="w-full rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Longitude</label>
                  <input
                    type="text"
                    value={manualLng}
                    onChange={(e) => setManualLng(e.target.value)}
                    className="w-full rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
              >
                Terapkan Koordinat
              </button>
            </form>
          )}

          {gpsError && (
            <p className="text-xs text-amber-800 bg-amber-50/80 border border-amber-200/80 rounded-lg px-3 py-2">
              {gpsError}
            </p>
          )}

          <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
            <span className="truncate pr-2">
              Titik aktif: <strong className="text-slate-900 font-medium">{customerLocation.label}</strong>
            </span>
            <span className="font-mono tabular-nums shrink-0 text-slate-500">
              {customerLocation.lat.toFixed(4)}, {customerLocation.lng.toFixed(4)}
            </span>
          </div>
        </div>

        {/* Trip Details Form */}
        <div className="pt-6 space-y-3.5 flex-1">
          <h2 className="text-sm font-semibold text-slate-900">
            Detail Pesan WhatsApp
          </h2>

          <div>
            <label htmlFor="customer-name" className="block text-xs font-medium text-slate-600 mb-1">
              Nama Pemesan
            </label>
            <input
              id="customer-name"
              type="text"
              maxLength={FIELD_LIMITS.NAME_MAX}
              placeholder="Contoh: Budi Santoso"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full rounded-xl bg-white/80 border border-slate-200/90 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div>
            <label htmlFor="pickup-detail" className="block text-xs font-medium text-slate-600 mb-1">
              Patokan Titik Jemput
            </label>
            <input
              id="pickup-detail"
              type="text"
              maxLength={FIELD_LIMITS.ADDRESS_MAX}
              placeholder="Contoh: Depan Masjid Besar / Alun-Alun Malangbong"
              value={pickupDetail}
              onChange={(e) => setPickupDetail(e.target.value)}
              className="w-full rounded-xl bg-white/80 border border-slate-200/90 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div>
            <label htmlFor="destination" className="block text-xs font-medium text-slate-600 mb-1">
              Tujuan Antar
            </label>
            <input
              id="destination"
              type="text"
              maxLength={FIELD_LIMITS.ADDRESS_MAX}
              placeholder="Contoh: Stasiun Cipeundeuy / Pasar Malangbong"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="w-full rounded-xl bg-white/80 border border-slate-200/90 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div>
            <label htmlFor="notes" className="block text-xs font-medium text-slate-600 mb-1">
              Catatan (opsional)
            </label>
            <input
              id="notes"
              type="text"
              maxLength={140}
              placeholder="Contoh: Pakai jaket biru, bawa tas laptop"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl bg-white/80 border border-slate-200/90 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>
        </div>
      </section>

      {/* Right Column: Driver Proximity Results */}
      <section className="lg:col-span-7 flex flex-col rounded-2xl bg-white/75 backdrop-blur-xl border border-white/70 shadow-sm p-6 sm:p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-5 border-b border-slate-900/10">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              Hasil Pencarian Driver
            </h2>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              {nearbyDrivers.length} driver terdekat di lokasi Anda
              <span className="mx-1.5" aria-hidden="true">·</span>
              {outOfAreaDrivers.length} driver di luar lokasi
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <Compass className="w-3.5 h-3.5 text-emerald-700" />
            <span>Diurutkan dari terdekat</span>
          </div>
        </div>

        {orderNotice && (
          <div className="mt-4 rounded-xl bg-emerald-50/90 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-900">
            {orderNotice}
          </div>
        )}

        {loadingDrivers ? (
          <div className="mt-6 space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-24 rounded-xl bg-white/60 border border-slate-200/60 animate-pulse"
              />
            ))}
          </div>
        ) : evaluatedDrivers.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-14 px-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center mb-4">
              <MapPin className="w-5 h-5 text-emerald-700" />
            </div>
            <h3 className="text-base font-semibold text-slate-900">
              Belum Ada Akun Driver Terdaftar
            </h3>
            <p className="mt-1.5 max-w-sm text-sm text-slate-600 leading-relaxed">
              Akun driver hanya dapat dibuat dan diaktifkan oleh Admin aplikasi melalui menu Login.
            </p>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="mt-5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Login
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-8 flex-1">
            {/* Group 1: Driver Terdekat (Selectable) */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Driver Terdekat di Lokasi Anda
                </h3>
                <span className="text-xs text-emerald-800 font-medium">
                  Dapat dipilih
                </span>
              </div>

              {nearbyDrivers.length === 0 ? (
                <div className="rounded-xl bg-white/60 border border-slate-200/80 p-5 text-sm text-slate-600">
                  Belum ada driver yang berada di sekitar titik jemput Anda saat ini. Silakan ubah titik lokasi jika perlu.
                </div>
              ) : (
                <div className="space-y-3">
                  {nearbyDrivers.map((entry) => {
                    const { driver, distanceKm, selectable } = entry;
                    const isSelected = selectedDriverEntry?.driver.id === driver.id;
                    const waUrl = buildWhatsappChatUrl(driver.whatsappNumber, {
                      driverName: driver.name,
                      driverArea: driver.areaName,
                      customerName: customerName || user?.displayName || 'Pemesan',
                      pickupLabel: pickupDetail || customerLocation.label,
                      destinationLabel: destination || 'Akan diinfokan lewat WhatsApp',
                      distanceKm,
                      notes,
                    });

                    if (!selectable) {
                      return (
                        <div
                          key={driver.id}
                          aria-disabled="true"
                          className="rounded-xl bg-slate-100/65 border border-slate-200/80 p-4 opacity-70 cursor-not-allowed select-none"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className="w-2.5 h-2.5 rounded-full bg-slate-400 shrink-0"
                                />
                                <p className="text-sm font-semibold text-slate-700 truncate">
                                  {driver.name}
                                </p>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {driver.vehicleModel}
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="font-mono">{driver.plateNumber}</span>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                {driver.areaName}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-sm font-semibold font-mono tabular-nums text-slate-700">
                                {formatDistanceKm(distanceKm)}
                              </span>
                            </div>
                          </div>
                          <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-600 font-medium">
                            <span
                              aria-hidden="true"
                              className="w-2 h-2 rounded-full bg-slate-400 shrink-0"
                            />
                            <span>Sibuk (Busy) · Tidak dapat dipilih</span>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={driver.id}
                        className={`rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-white/95 border-emerald-600 shadow-sm'
                            : 'bg-white/65 border-slate-200/80 hover:bg-white/90 hover:border-emerald-400'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedDriverId(driver.id)}
                          className="w-full text-left p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-xl"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex items-start gap-3 min-w-0">
                              <div
                                className={`mt-0.5 w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? 'bg-emerald-700 text-white'
                                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200/70'
                                }`}
                              >
                                {isSelected ? (
                                  <Check className="w-4 h-4" />
                                ) : (
                                  <UserIcon className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    aria-hidden="true"
                                    className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"
                                  />
                                  <p className="text-sm font-bold text-slate-900 truncate">
                                    {driver.name}
                                  </p>
                                </div>
                                <p className="mt-0.5 text-xs text-slate-600 truncate">
                                  {driver.vehicleModel}
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  <span className="font-mono text-slate-700">{driver.plateNumber}</span>
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  {driver.areaName}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <p className="text-sm font-bold font-mono tabular-nums text-emerald-800">
                                {formatDistanceKm(distanceKm)}
                              </p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                ~{estimateArrivalMinutes(distanceKm)} mnt tiba
                              </p>
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between text-xs">
                            <span className="inline-flex items-center gap-1.5 text-emerald-800 font-medium">
                              <span
                                aria-hidden="true"
                                className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                              />
                              <span>Tersedia (Available) · Dalam jangkauan</span>
                            </span>
                            <span className="text-slate-600 font-medium">
                              {isSelected ? 'Terpilih' : 'Klik untuk pilih'}
                            </span>
                          </div>
                        </button>

                        {isSelected && (
                          <div className="px-4 pb-4 pt-2 border-t border-slate-900/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <p className="text-xs text-slate-600 leading-relaxed">
                              Pesan jemput & tujuan Anda akan otomatis terisi saat chat WhatsApp dibuka.
                            </p>
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => void handleWhatsappClick(entry)}
                              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
                            >
                              <MessageCircle className="w-4 h-4" />
                              <span>Chat via WhatsApp</span>
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Group 2: Out-of-Area Drivers (Display ONLY, Cannot Be Selected) */}
            {outOfAreaDrivers.length > 0 && (
              <div className="pt-6 border-t border-slate-900/10">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-700">
                    Driver di Luar Lokasi Anda
                  </h3>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <Lock className="w-3 h-3" />
                    <span>Hanya tampil · Tidak bisa dipilih</span>
                  </span>
                </div>

                <div className="space-y-2.5">
                  {outOfAreaDrivers.map(({ driver, distanceKm }) => (
                    <div
                      key={driver.id}
                      aria-disabled="true"
                      className="rounded-xl bg-slate-100/55 border border-slate-200/75 p-4 opacity-65 cursor-not-allowed select-none"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                driver.isAvailable ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                            <p className="text-sm font-semibold text-slate-700 truncate">
                              {driver.name}
                            </p>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 truncate">
                            {driver.vehicleModel}
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono">{driver.plateNumber}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            {driver.areaName}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-semibold font-mono tabular-nums text-slate-600">
                            {formatDistanceKm(distanceKm)}
                          </p>
                        </div>
                      </div>
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            driver.isAvailable ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        <span>{driver.isAvailable ? 'Tersedia (Available)' : 'Sibuk (Busy)'}</span>
                        <span className="mx-0.5" aria-hidden="true">·</span>
                        <span>Di luar lokasi Anda</span>
                        <span className="mx-0.5" aria-hidden="true">·</span>
                        <span>Hanya tampil tanpa opsi pilih</span>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
