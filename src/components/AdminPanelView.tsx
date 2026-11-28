import React, { useMemo, useState } from 'react';
import {
  Edit3,
  LogIn,
  MapPin,
  Navigation,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { CustomerLocation, Driver, DriverAccount, FIELD_LIMITS } from '../types';
import {
  AREA_PRESETS,
  isValidWhatsappNumber,
  normalizeWhatsappNumber,
} from '../utils/geo';

interface AdminPanelViewProps {
  user: User | null;
  isAdmin: boolean;
  checkingAdmin: boolean;
  drivers: Driver[];
  driverAccounts: DriverAccount[];
  assignedDriverAccount: DriverAccount | null;
  assignedDriver: Driver | null;
  customerLocation: CustomerLocation;
  onSignIn: () => Promise<void>;
  onSwitchToFinder: () => void;
}

interface DriverFormState {
  name: string;
  driverEmail: string;
  whatsappNumber: string;
  vehicleModel: string;
  plateNumber: string;
  areaName: string;
  lat: string;
  lng: string;
  notes: string;
  isAvailable: boolean;
  isActive: boolean;
}

const INITIAL_FORM: DriverFormState = {
  name: '',
  driverEmail: '',
  whatsappNumber: '',
  vehicleModel: '',
  plateNumber: '',
  areaName: '',
  lat: '',
  lng: '',
  notes: '',
  isAvailable: true,
  isActive: true,
};

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  user,
  isAdmin,
  checkingAdmin,
  drivers,
  driverAccounts,
  assignedDriverAccount,
  assignedDriver,
  customerLocation,
  onSignIn,
  onSwitchToFinder,
}) => {
  const [form, setForm] = useState<DriverFormState>({
    ...INITIAL_FORM,
    lat: String(customerLocation.lat),
    lng: String(customerLocation.lng),
    areaName: customerLocation.label,
  });
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'inactive'>('all');

  const [driverUpdating, setDriverUpdating] = useState(false);
  const [driverAreaInput, setDriverAreaInput] = useState('');
  const [driverMessage, setDriverMessage] = useState<string | null>(null);

  const accountByDriverId = useMemo(() => {
    const map = new Map<string, DriverAccount>();
    driverAccounts.forEach((acc) => map.set(acc.driverId, acc));
    return map;
  }, [driverAccounts]);

  const filteredDrivers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return drivers.filter((drv) => {
      if (statusFilter === 'available' && (!drv.isActive || !drv.isAvailable)) {
        return false;
      }
      if (statusFilter === 'inactive' && drv.isActive) {
        return false;
      }
      if (!q) return true;
      const account = accountByDriverId.get(drv.id);
      return (
        drv.name.toLowerCase().includes(q) ||
        drv.areaName.toLowerCase().includes(q) ||
        drv.plateNumber.toLowerCase().includes(q) ||
        (account?.driverEmail.toLowerCase().includes(q) ?? false)
      );
    });
  }, [drivers, searchTerm, statusFilter, accountByDriverId]);

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setFormError('GPS tidak tersedia di perangkat ini.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        setFormError(null);
      },
      () => {
        setFormError('Gagal membaca GPS. Silakan gunakan tombol koordinat pemesan atau isi manual.');
      }
    );
  };

  const handleUseCustomerCoords = () => {
    setForm((prev) => ({
      ...prev,
      lat: String(customerLocation.lat),
      lng: String(customerLocation.lng),
      areaName: prev.areaName || customerLocation.label,
    }));
  };

  const validateForm = (): string | null => {
    const name = form.name.trim();
    const email = form.driverEmail.trim();
    const vehicle = form.vehicleModel.trim();
    const plate = form.plateNumber.trim();
    const area = form.areaName.trim();
    const lat = Number(form.lat);
    const lng = Number(form.lng);

    if (name.length < FIELD_LIMITS.NAME_MIN || name.length > FIELD_LIMITS.NAME_MAX) {
      return `Nama driver harus ${FIELD_LIMITS.NAME_MIN}–${FIELD_LIMITS.NAME_MAX} karakter.`;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > FIELD_LIMITS.EMAIL_MAX) {
      return 'Masukkan alamat email Google driver yang valid.';
    }
    if (!isValidWhatsappNumber(form.whatsappNumber)) {
      return 'Nomor WhatsApp harus valid (contoh: 081234567890 atau 6281234567890).';
    }
    if (vehicle.length < FIELD_LIMITS.VEHICLE_MIN || vehicle.length > FIELD_LIMITS.VEHICLE_MAX) {
      return 'Model kendaraan harus diisi dengan benar.';
    }
    if (plate.length < FIELD_LIMITS.PLATE_MIN || plate.length > FIELD_LIMITS.PLATE_MAX) {
      return 'Plat nomor harus diisi (3–20 karakter).';
    }
    if (area.length < FIELD_LIMITS.AREA_MIN || area.length > FIELD_LIMITS.AREA_MAX) {
      return 'Nama area / pangkalan harus diisi.';
    }
    if (Number.isNaN(lat) || lat < -90 || lat > 90 || Number.isNaN(lng) || lng < -180 || lng > 180) {
      return 'Koordinat Latitude / Longitude tidak valid.';
    }
    if (form.notes.length > FIELD_LIMITS.NOTES_MAX) {
      return `Catatan maksimal ${FIELD_LIMITS.NOTES_MAX} karakter.`;
    }
    return null;
  };

  const handleSubmitDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;

    setFormError(null);
    setFormSuccess(null);

    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const cleanWhatsapp = normalizeWhatsappNumber(form.whatsappNumber);
    const lat = Number(form.lat);
    const lng = Number(form.lng);

    setSubmitting(true);
    try {
      const batch = writeBatch(db);
      const driverId = editingDriverId || doc(collection(db, 'drivers')).id;
      const driverRef = doc(db, 'drivers', driverId);
      const accountRef = doc(db, 'driver_accounts', driverId);

      if (editingDriverId) {
        batch.update(driverRef, {
          name: form.name.trim(),
          whatsappNumber: cleanWhatsapp,
          vehicleModel: form.vehicleModel.trim(),
          plateNumber: form.plateNumber.trim().toUpperCase(),
          areaName: form.areaName.trim(),
          lat,
          lng,
          isAvailable: form.isAvailable,
          isActive: form.isActive,
          updatedAt: serverTimestamp(),
        });
        batch.update(accountRef, {
          driverEmail: form.driverEmail.trim().toLowerCase(),
          fullName: form.name.trim(),
          whatsappNumber: cleanWhatsapp,
          notes: form.notes.trim(),
          accountStatus: form.isActive ? 'active' : 'suspended',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(driverRef, {
          name: form.name.trim(),
          whatsappNumber: cleanWhatsapp,
          vehicleModel: form.vehicleModel.trim(),
          plateNumber: form.plateNumber.trim().toUpperCase(),
          areaName: form.areaName.trim(),
          lat,
          lng,
          isAvailable: form.isAvailable,
          isActive: form.isActive,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(accountRef, {
          driverId,
          driverEmail: form.driverEmail.trim().toLowerCase(),
          fullName: form.name.trim(),
          whatsappNumber: cleanWhatsapp,
          notes: form.notes.trim(),
          accountStatus: form.isActive ? 'active' : 'suspended',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setFormSuccess(
        editingDriverId
          ? `Data driver ${form.name.trim()} berhasil diperbarui.`
          : `Akun driver ${form.name.trim()} berhasil dibuat oleh Admin.`
      );
      setEditingDriverId(null);
      setForm({
        ...INITIAL_FORM,
        lat: String(customerLocation.lat),
        lng: String(customerLocation.lng),
        areaName: customerLocation.label,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'drivers');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditDriver = (driver: Driver) => {
    const account = accountByDriverId.get(driver.id);
    setEditingDriverId(driver.id);
    setForm({
      name: driver.name,
      driverEmail: account?.driverEmail || '',
      whatsappNumber: driver.whatsappNumber,
      vehicleModel: driver.vehicleModel,
      plateNumber: driver.plateNumber,
      areaName: driver.areaName,
      lat: String(driver.lat),
      lng: String(driver.lng),
      notes: account?.notes || '',
      isAvailable: driver.isAvailable,
      isActive: driver.isActive,
    });
    setFormError(null);
    setFormSuccess(null);
  };

  const handleToggleAvailability = async (driver: Driver) => {
    if (!user || !isAdmin) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', driver.id), {
        isAvailable: !driver.isAvailable,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${driver.id}`);
    }
  };

  const handleToggleActive = async (driver: Driver) => {
    if (!user || !isAdmin) return;
    const nextActive = !driver.isActive;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', driver.id), {
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'driver_accounts', driver.id), {
        accountStatus: nextActive ? 'active' : 'suspended',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${driver.id}`);
    }
  };

  const handleDeleteDriver = async (driver: Driver) => {
    if (!user || !isAdmin) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'drivers', driver.id));
      batch.delete(doc(db, 'driver_accounts', driver.id));
      await batch.commit();
      if (editingDriverId === driver.id) {
        setEditingDriverId(null);
        setForm({
          ...INITIAL_FORM,
          lat: String(customerLocation.lat),
          lng: String(customerLocation.lng),
          areaName: customerLocation.label,
        });
      }
      setFormSuccess(`Akun driver ${driver.name} telah dihapus.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `drivers/${driver.id}`);
    }
  };

  const handleSeedSampleDrivers = async () => {
    if (!user || !isAdmin) return;
    setSeeding(true);
    setFormError(null);
    setFormSuccess(null);

    const baseLat = customerLocation.lat;
    const baseLng = customerLocation.lng;

    // 3 drivers inside ~0.7–3.2 km (Malangbong), 3 drivers outside ~8.8–16.5 km
    const sampleProfiles = [
      {
        name: 'Rizky Pratama',
        driverEmail: 'rizky.ojek@example.com',
        whatsappNumber: '6281234500101',
        vehicleModel: 'Honda Vario 160',
        plateNumber: 'Z 4821 GM',
        areaName: 'Alun-Alun Malangbong',
        latOffset: 0.0055,
        lngOffset: 0.0042,
        isAvailable: true,
        notes: 'Driver aktif area Alun-Alun Malangbong.',
      },
      {
        name: 'Andi Wijaya',
        driverEmail: 'andi.ojek@example.com',
        whatsappNumber: '6281234500102',
        vehicleModel: 'Yamaha NMAX 155',
        plateNumber: 'Z 3190 DGP',
        areaName: 'Pasar Malangbong',
        latOffset: -0.012,
        lngOffset: 0.009,
        isAvailable: true,
        notes: 'Driver aktif area Pasar Malangbong.',
      },
      {
        name: 'Dedi Kurniawan',
        driverEmail: 'dedi.ojek@example.com',
        whatsappNumber: '6281234500103',
        vehicleModel: 'Honda Beat Street',
        plateNumber: 'Z 6512 TPK',
        areaName: 'Stasiun Cipeundeuy',
        latOffset: 0.021,
        lngOffset: -0.016,
        isAvailable: false,
        notes: 'Driver sibuk area Cipeundeuy Malangbong.',
      },
      {
        name: 'Hendra Saputra',
        driverEmail: 'hendra.ojek@example.com',
        whatsappNumber: '6281234500104',
        vehicleModel: 'Honda PCX 160',
        plateNumber: 'Z 5094 MND',
        areaName: 'Limbangan',
        latOffset: 0.072,
        lngOffset: 0.048,
        isAvailable: true,
        notes: 'Driver luar area Malangbong (~9.5 km).',
      },
      {
        name: 'Bagus Setiawan',
        driverEmail: 'bagus.ojek@example.com',
        whatsappNumber: '6281234500105',
        vehicleModel: 'Yamaha Aerox',
        plateNumber: 'Z 2748 RTY',
        areaName: 'Ciawi Tasikmalaya',
        latOffset: -0.095,
        lngOffset: -0.055,
        isAvailable: false,
        notes: 'Driver sibuk luar area (~12 km).',
      },
      {
        name: 'Wahyu Nugroho',
        driverEmail: 'wahyu.ojek@example.com',
        whatsappNumber: '6281234500106',
        vehicleModel: 'Honda Scoopy',
        plateNumber: 'Z 7710 KLM',
        areaName: 'Kersamanah',
        latOffset: -0.128,
        lngOffset: 0.078,
        isAvailable: true,
        notes: 'Driver luar area (~16.5 km).',
      },
    ];

    try {
      const batch = writeBatch(db);
      for (const sample of sampleProfiles) {
        const driverId = doc(collection(db, 'drivers')).id;
        batch.set(doc(db, 'drivers', driverId), {
          name: sample.name,
          whatsappNumber: sample.whatsappNumber,
          vehicleModel: sample.vehicleModel,
          plateNumber: sample.plateNumber,
          areaName: sample.areaName,
          lat: Number((baseLat + sample.latOffset).toFixed(6)),
          lng: Number((baseLng + sample.lngOffset).toFixed(6)),
          isAvailable: sample.isAvailable,
          isActive: true,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'driver_accounts', driverId), {
          driverId,
          driverEmail: sample.driverEmail,
          fullName: sample.name,
          whatsappNumber: sample.whatsappNumber,
          notes: sample.notes,
          accountStatus: 'active',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setFormSuccess(
        '6 driver contoh berhasil ditambahkan (3 dalam radius terdekat, 3 di luar jangkauan).'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'drivers');
    } finally {
      setSeeding(false);
    }
  };

  const handleDriverToggleAvailability = async () => {
    if (!assignedDriver || !assignedDriver.isActive) return;
    setDriverUpdating(true);
    setDriverMessage(null);
    try {
      await updateDoc(doc(db, 'drivers', assignedDriver.id), {
        isAvailable: !assignedDriver.isAvailable,
        updatedAt: serverTimestamp(),
      });
      setDriverMessage(
        !assignedDriver.isAvailable
          ? 'Status diperbarui menjadi Tersedia (Available).'
          : 'Status diperbarui menjadi Sibuk (Busy).'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${assignedDriver.id}`);
    } finally {
      setDriverUpdating(false);
    }
  };

  const handleDriverUpdateGps = () => {
    if (!assignedDriver || !assignedDriver.isActive) return;
    if (!navigator.geolocation) {
      setDriverMessage('Browser tidak mendukung GPS.');
      return;
    }
    setDriverUpdating(true);
    setDriverMessage(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const nextLat = Number(pos.coords.latitude.toFixed(6));
          const nextLng = Number(pos.coords.longitude.toFixed(6));
          const nextArea = driverAreaInput.trim() || assignedDriver.areaName;
          await updateDoc(doc(db, 'drivers', assignedDriver.id), {
            lat: nextLat,
            lng: nextLng,
            areaName: nextArea.slice(0, FIELD_LIMITS.AREA_MAX),
            updatedAt: serverTimestamp(),
          });
          setDriverMessage('Lokasi GPS driver berhasil diperbarui.');
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `drivers/${assignedDriver.id}`);
        } finally {
          setDriverUpdating(false);
        }
      },
      () => {
        setDriverUpdating(false);
        setDriverMessage('Gagal membaca lokasi GPS perangkat.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto rounded-2xl bg-white/80 backdrop-blur-xl border border-white/75 shadow-sm p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center mx-auto mb-4">
          <ShieldCheck className="w-6 h-6 text-emerald-700" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Login
        </h1>
        <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
          Masuk menggunakan akun Google Anda. Driver terdaftar dapat mengatur status ketersediaan dan lokasi, sedangkan Admin dengan akses khusus dapat mengelola seluruh akun driver.
        </p>
        <button
          type="button"
          onClick={() => void onSignIn()}
          className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition-colors"
        >
          <LogIn className="w-4 h-4" />
          <span>Masuk dengan Google</span>
        </button>
        <p className="mt-4 text-xs text-slate-500">
          Pembuatan akun driver hanya dapat dilakukan oleh Admin aplikasi.
        </p>
      </div>
    );
  }

  if (checkingAdmin) {
    return (
      <div className="max-w-lg mx-auto rounded-2xl bg-white/80 backdrop-blur-xl border border-white/75 shadow-sm p-8 text-center">
        <p className="text-sm text-slate-600">Memverifikasi akun Driver &amp; akses Admin...</p>
      </div>
    );
  }

  if (!isAdmin && assignedDriverAccount && assignedDriver) {
    return (
      <div className="max-w-2xl mx-auto rounded-2xl bg-white/80 backdrop-blur-xl border border-white/75 shadow-sm p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-900/10">
          <div>
            <p className="text-xs font-medium text-emerald-800 mb-1">
              Portal Driver Terdaftar
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {assignedDriver.name}
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              {assignedDriver.vehicleModel}
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono">{assignedDriver.plateNumber}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              WA: <span className="font-mono tabular-nums">{assignedDriver.whatsappNumber}</span>
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold">
            <span
              aria-hidden="true"
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                assignedDriver.isActive && assignedDriver.isAvailable
                  ? 'bg-emerald-500'
                  : 'bg-slate-400'
              }`}
            />
            <span
              className={
                !assignedDriver.isActive
                  ? 'text-red-700'
                  : assignedDriver.isAvailable
                    ? 'text-emerald-800'
                    : 'text-slate-600'
              }
            >
              {!assignedDriver.isActive
                ? 'Dinonaktifkan Admin'
                : assignedDriver.isAvailable
                  ? 'Tersedia (Available)'
                  : 'Sibuk (Busy)'}
            </span>
          </div>
        </div>

        {driverMessage && (
          <div className="mt-4 rounded-xl bg-emerald-50/90 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-900">
            {driverMessage}
          </div>
        )}

        {!assignedDriver.isActive ? (
          <div className="mt-6 rounded-xl bg-red-50/80 border border-red-200 p-4 text-sm text-red-800">
            Akun driver Anda saat ini sedang dinonaktifkan oleh Admin aplikasi. Hubungi Admin untuk mengaktifkan kembali akun Anda.
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-900/10">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Status Ketersediaan Order
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Pemesan hanya dapat memilih Anda saat status dalam keadaan Tersedia.
                </p>
              </div>
              <button
                type="button"
                disabled={driverUpdating}
                onClick={() => void handleDriverToggleAvailability()}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  assignedDriver.isAvailable
                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                    : 'bg-emerald-700 text-white hover:bg-emerald-800'
                }`}
              >
                {assignedDriver.isAvailable
                  ? 'Ubah ke Sibuk (Busy)'
                  : 'Ubah ke Tersedia (Available)'}
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Lokasi Pangkalan / GPS Saat Ini
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {assignedDriver.lat.toFixed(4)}, {assignedDriver.lng.toFixed(4)}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.AREA_MAX}
                  placeholder={assignedDriver.areaName}
                  value={driverAreaInput}
                  onChange={(e) => setDriverAreaInput(e.target.value)}
                  className="flex-1 rounded-xl bg-white/85 border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                />
                <button
                  type="button"
                  disabled={driverUpdating}
                  onClick={handleDriverUpdateGps}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Perbarui Lokasi GPS</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto rounded-2xl bg-white/80 backdrop-blur-xl border border-white/75 shadow-sm p-8 text-center">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Akun Belum Terdaftar
        </h1>
        <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
          Akun <span className="font-medium text-slate-900">{user.email}</span> belum terdaftar sebagai Driver Gojek Mandiri dan tidak memiliki akses khusus Admin. Pembuatan akun driver hanya dapat dilakukan oleh Admin aplikasi.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onSwitchToFinder}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
          >
            Kembali ke Cari Driver
          </button>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors"
          >
            Ganti Akun Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white/75 backdrop-blur-xl border border-white/75 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span className="text-sm font-semibold text-slate-900">
            Mode Akses Khusus Admin
          </span>
          <span className="text-xs text-slate-400" aria-hidden="true">·</span>
          <span className="text-xs text-slate-600">{user.email}</span>
        </div>
        <span className="text-xs text-slate-600">
          Anda dapat membuat, mengubah, dan menonaktifkan akun driver.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Create / Edit Driver Account Form */}
      <section className="lg:col-span-5 rounded-2xl bg-white/78 backdrop-blur-xl border border-white/75 shadow-sm p-6 sm:p-7">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-900/10">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {editingDriverId ? 'Ubah Data Akun Driver' : 'Buat Akun Driver Baru'}
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              Hanya admin aplikasi yang dapat mendaftarkan driver resmi.
            </p>
          </div>
          {editingDriverId && (
            <button
              type="button"
              onClick={() => {
                setEditingDriverId(null);
                setForm({
                  ...INITIAL_FORM,
                  lat: String(customerLocation.lat),
                  lng: String(customerLocation.lng),
                  areaName: customerLocation.label,
                });
              }}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline shrink-0"
            >
              Batal Edit
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmitDriver(e)} className="mt-5 space-y-3.5">
          {formError && (
            <div className="rounded-xl bg-red-50/90 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
              {formError}
            </div>
          )}
          {formSuccess && (
            <div className="rounded-xl bg-emerald-50/90 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900">
              {formSuccess}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Driver
            </label>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.NAME_MAX}
              placeholder="Contoh: Rizky Pratama"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-xl bg-white/85 border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Email Akun Driver
            </label>
            <input
              type="email"
              required
              maxLength={FIELD_LIMITS.EMAIL_MAX}
              placeholder="driver@gmail.com"
              value={form.driverEmail}
              onChange={(e) => setForm({ ...form, driverEmail: e.target.value })}
              className="w-full rounded-xl bg-white/85 border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nomor WhatsApp Aktif
            </label>
            <input
              type="tel"
              required
              maxLength={FIELD_LIMITS.WHATSAPP_MAX}
              placeholder="081234567890 atau 6281234567890"
              value={form.whatsappNumber}
              onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
              className="w-full rounded-xl bg-white/85 border border-slate-200 px-3.5 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Model Motor
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.VEHICLE_MAX}
                placeholder="Honda Vario 160"
                value={form.vehicleModel}
                onChange={(e) => setForm({ ...form, vehicleModel: e.target.value })}
                className="w-full rounded-xl bg-white/85 border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Plat Nomor
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.PLATE_MAX}
                placeholder="Z 4821 GM"
                value={form.plateNumber}
                onChange={(e) => setForm({ ...form, plateNumber: e.target.value })}
                className="w-full rounded-xl bg-white/85 border border-slate-200 px-3 py-2 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Area / Pangkalan
            </label>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.AREA_MAX}
              placeholder="Contoh: Pasar Malangbong"
              value={form.areaName}
              onChange={(e) => setForm({ ...form, areaName: e.target.value })}
              className="w-full rounded-xl bg-white/85 border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-slate-700">
                Koordinat Lokasi Driver
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleUseCustomerCoords}
                  className="text-xs font-medium text-emerald-800 hover:underline"
                >
                  Titik Pemesan
                </button>
                <span className="text-slate-300" aria-hidden="true">/</span>
                <button
                  type="button"
                  onClick={handleUseCurrentLocation}
                  className="text-xs font-medium text-emerald-800 hover:underline"
                >
                  GPS Saya
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Latitude"
                value={form.lat}
                onChange={(e) => setForm({ ...form, lat: e.target.value })}
                className="w-full rounded-xl bg-white/85 border border-slate-200 px-3 py-2 text-xs font-mono tabular-nums text-slate-900"
              />
              <input
                type="text"
                required
                placeholder="Longitude"
                value={form.lng}
                onChange={(e) => setForm({ ...form, lng: e.target.value })}
                className="w-full rounded-xl bg-white/85 border border-slate-200 px-3 py-2 text-xs font-mono tabular-nums text-slate-900"
              />
            </div>
            <select
              value=""
              onChange={(e) => {
                const p = AREA_PRESETS.find((item) => item.id === e.target.value);
                if (!p) return;
                setForm((prev) => ({
                  ...prev,
                  areaName: `${p.label}, ${p.city}`,
                  lat: String(p.lat),
                  lng: String(p.lng),
                }));
              }}
              className="mt-2 w-full rounded-lg bg-white/75 border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="" disabled>
                Isi koordinat dari area preset...
              </option>
              {AREA_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.city})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Catatan Internal Admin (Privat)
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.NOTES_MAX}
              placeholder="Contoh: Verifikasi SIM C & STNK aktif"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-xl bg-white/85 border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div className="flex items-center gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isAvailable}
                onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Siap Jemput</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Akun Aktif</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-60 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>
              {submitting
                ? 'Menyimpan...'
                : editingDriverId
                  ? 'Simpan Perubahan Driver'
                  : 'Buat Akun Driver'}
            </span>
          </button>
        </form>
      </section>

      {/* Right: Registered Drivers Roster */}
      <section className="lg:col-span-7 rounded-2xl bg-white/78 backdrop-blur-xl border border-white/75 shadow-sm p-6 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-900/10">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              Daftar Akun Driver
            </h2>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              {drivers.length} total akun terdaftar
              <span className="mx-1.5" aria-hidden="true">·</span>
              {drivers.filter((d) => d.isActive && d.isAvailable).length} siap jemput
            </p>
          </div>

          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedSampleDrivers()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{seeding ? 'Membuat Contoh...' : 'Isi 6 Driver Contoh'}</span>
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cari nama, area, plat nomor, atau email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-xl bg-white/85 border border-slate-200 pl-9 pr-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/5 shrink-0">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'available', label: 'Siap Jemput' },
                { id: 'inactive', label: 'Nonaktif' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Driver List */}
        {filteredDrivers.length === 0 ? (
          <div className="py-12 text-center">
            <MapPin className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">
              Belum ada akun driver yang sesuai filter.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Gunakan form di sebelah kiri atau klik &ldquo;Isi 6 Driver Contoh&rdquo; untuk memulai.
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-900/10">
            {filteredDrivers.map((drv) => {
              const acc = accountByDriverId.get(drv.id);
              return (
                <div
                  key={drv.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          drv.isActive && drv.isAvailable ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {drv.name}
                      </p>
                      <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                      <span
                        className={`text-xs font-medium ${
                          !drv.isActive
                            ? 'text-red-700'
                            : drv.isAvailable
                              ? 'text-emerald-800'
                              : 'text-slate-600'
                        }`}
                      >
                        {!drv.isActive
                          ? 'Akun Nonaktif'
                          : drv.isAvailable
                            ? 'Tersedia (Available)'
                            : 'Sibuk (Busy)'}
                      </span>
                    </div>

                    <p className="mt-0.5 text-xs text-slate-600">
                      {drv.vehicleModel}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono">{drv.plateNumber}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {drv.areaName}
                    </p>

                    <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                      WA: {drv.whatsappNumber}
                      {acc?.driverEmail && (
                        <>
                          <span className="mx-1.5 font-sans" aria-hidden="true">·</span>
                          <span className="font-sans">{acc.driverEmail}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleAvailability(drv)}
                      className="px-2.5 py-1.5 rounded-lg bg-white/90 border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      {drv.isAvailable ? 'Set Istirahat' : 'Set Siap'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(drv)}
                      className="px-2.5 py-1.5 rounded-lg bg-white/90 border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      {drv.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditDriver(drv)}
                      aria-label={`Ubah ${drv.name}`}
                      className="p-2 rounded-lg bg-white/90 border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteDriver(drv)}
                      aria-label={`Hapus ${drv.name}`}
                      className="p-2 rounded-lg bg-white/90 border border-red-200 text-red-700 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      </div>
    </div>
  );
};
