import React, { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DriverFinderView } from './components/DriverFinderView';
import { AdminPanelView } from './components/AdminPanelView';
import { GuideView } from './components/GuideView';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { CustomerLocation, Driver, DriverAccount } from './types';
import { AREA_PRESETS } from './utils/geo';

type ActiveTab = 'finder' | 'guide' | 'admin';

const BACKGROUND_IMAGE_URL = '/src/assets/images/bg_gojek_mandiri_1795863702224.jpg';
const MOBILE_BACKGROUND_IMAGE_URL = '/src/assets/images/bg_gojek_mandiri_mobile_1795866226532.jpg';

function AppContent() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('finder');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loadingDrivers, setLoadingDrivers] = useState(true);
  const [driverAccounts, setDriverAccounts] = useState<DriverAccount[]>([]);
  const [assignedDriverAccount, setAssignedDriverAccount] = useState<DriverAccount | null>(null);
  const [assignedDriver, setAssignedDriver] = useState<Driver | null>(null);

  const [customerLocation, setCustomerLocation] = useState<CustomerLocation>({
    label: `${AREA_PRESETS[0].label}, ${AREA_PRESETS[0].city}`,
    lat: AREA_PRESETS[0].lat,
    lng: AREA_PRESETS[0].lng,
    source: 'preset',
  });

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser || !currentUser.emailVerified) {
        setIsAdmin(false);
        setCheckingAdmin(false);
        return;
      }

      if (currentUser.email === BOOTSTRAPPED_ADMIN_EMAIL) {
        setIsAdmin(true);
        setCheckingAdmin(false);
        return;
      }

      setCheckingAdmin(true);
      try {
        const adminSnap = await getDoc(doc(db, 'admins', currentUser.uid));
        setIsAdmin(adminSnap.exists());
      } catch (err) {
        console.error('Admin verification check failed:', err);
        setIsAdmin(false);
      } finally {
        setCheckingAdmin(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // Listen to drivers collection (active listings for customers, or all for Admin)
  useEffect(() => {
    if (!authReady) return;

    setLoadingDrivers(true);
    const driversQuery =
      isAdmin && user?.email === BOOTSTRAPPED_ADMIN_EMAIL
        ? query(collection(db, 'drivers'))
        : query(collection(db, 'drivers'), where('isActive', '==', true));

    const unsubscribe = onSnapshot(
      driversQuery,
      (snapshot) => {
        const list: Driver[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            name: String(data.name || ''),
            whatsappNumber: String(data.whatsappNumber || ''),
            vehicleModel: String(data.vehicleModel || ''),
            plateNumber: String(data.plateNumber || ''),
            areaName: String(data.areaName || ''),
            lat: Number(data.lat || 0),
            lng: Number(data.lng || 0),
            isAvailable: Boolean(data.isAvailable),
            isActive: Boolean(data.isActive),
            createdBy: String(data.createdBy || ''),
            createdAt: data.createdAt || null,
            updatedAt: data.updatedAt || null,
          };
        });
        setDrivers(list);
        setLoadingDrivers(false);
      },
      (error) => {
        setLoadingDrivers(false);
        handleFirestoreError(error, OperationType.LIST, 'drivers');
      }
    );

    return () => unsubscribe();
  }, [authReady, isAdmin, user?.email]);

  // Listen to admin-only driver_accounts collection OR own driver_account when verified driver logs in
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !user.email) {
      setDriverAccounts([]);
      setAssignedDriverAccount(null);
      return;
    }

    if (isAdmin && user.email === BOOTSTRAPPED_ADMIN_EMAIL) {
      setAssignedDriverAccount(null);
      const unsubscribe = onSnapshot(
        collection(db, 'driver_accounts'),
        (snapshot) => {
          const list: DriverAccount[] = snapshot.docs.map((docSnap) => {
            const data = docSnap.data();
            return {
              id: docSnap.id,
              driverId: String(data.driverId || docSnap.id),
              driverEmail: String(data.driverEmail || ''),
              fullName: String(data.fullName || ''),
              whatsappNumber: String(data.whatsappNumber || ''),
              notes: String(data.notes || ''),
              accountStatus: data.accountStatus === 'suspended' ? 'suspended' : 'active',
              createdBy: String(data.createdBy || ''),
              createdAt: data.createdAt || null,
              updatedAt: data.updatedAt || null,
            };
          });
          setDriverAccounts(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, 'driver_accounts');
        }
      );
      return () => unsubscribe();
    }

    setDriverAccounts([]);
    const ownAccountQuery = query(
      collection(db, 'driver_accounts'),
      where('driverEmail', '==', user.email.toLowerCase())
    );
    const unsubscribe = onSnapshot(
      ownAccountQuery,
      (snapshot) => {
        if (snapshot.empty) {
          setAssignedDriverAccount(null);
          return;
        }
        const docSnap = snapshot.docs[0];
        const data = docSnap.data();
        setAssignedDriverAccount({
          id: docSnap.id,
          driverId: String(data.driverId || docSnap.id),
          driverEmail: String(data.driverEmail || ''),
          fullName: String(data.fullName || ''),
          whatsappNumber: String(data.whatsappNumber || ''),
          notes: String(data.notes || ''),
          accountStatus: data.accountStatus === 'suspended' ? 'suspended' : 'active',
          createdBy: String(data.createdBy || ''),
          createdAt: data.createdAt || null,
          updatedAt: data.updatedAt || null,
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'driver_accounts');
      }
    );

    return () => unsubscribe();
  }, [authReady, isAdmin, user]);

  // Listen to the assigned driver's own listing doc (so even suspended drivers see their status)
  useEffect(() => {
    if (!authReady || isAdmin || !assignedDriverAccount) {
      setAssignedDriver(null);
      return;
    }

    const driverDocRef = doc(db, 'drivers', assignedDriverAccount.driverId);
    const unsubscribe = onSnapshot(
      driverDocRef,
      (docSnap) => {
        if (!docSnap.exists()) {
          setAssignedDriver(null);
          return;
        }
        const data = docSnap.data();
        setAssignedDriver({
          id: docSnap.id,
          name: String(data.name || ''),
          whatsappNumber: String(data.whatsappNumber || ''),
          vehicleModel: String(data.vehicleModel || ''),
          plateNumber: String(data.plateNumber || ''),
          areaName: String(data.areaName || ''),
          lat: Number(data.lat || 0),
          lng: Number(data.lng || 0),
          isAvailable: Boolean(data.isAvailable),
          isActive: Boolean(data.isActive),
          createdBy: String(data.createdBy || ''),
          createdAt: data.createdAt || null,
          updatedAt: data.updatedAt || null,
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `drivers/${assignedDriverAccount.driverId}`);
      }
    );

    return () => unsubscribe();
  }, [authReady, isAdmin, assignedDriverAccount]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError('Autentikasi Google gagal atau dibatalkan. Silakan coba lagi.');
      }
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  return (
    <div className="relative min-h-dvh flex flex-col text-slate-900">
      {/* Device-Adaptive Gojek Mandiri Illustration Backdrop (Android/iOS Portrait & Desktop Landscape) */}
      <div className="fixed inset-0 h-dvh w-full -z-10 overflow-hidden bg-gradient-to-br from-emerald-50 via-stone-50 to-emerald-100">
        <picture className="block w-full h-full">
          <source media="(orientation: portrait)" srcSet={MOBILE_BACKGROUND_IMAGE_URL} />
          <img
            src={BACKGROUND_IMAGE_URL}
            alt="Ilustrasi pengemudi Gojek Mandiri melintas di jalan asri"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center opacity-85 portrait:scale-[1.22] landscape:scale-100 transition-transform duration-300"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        </picture>
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-white/55 via-emerald-50/40 to-white/70"
        />
      </div>

      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/65 backdrop-blur-xl border-b border-white/70 pt-[env(safe-area-inset-top)]">
        <div className="max-w-6xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('finder')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Gojek Mandiri
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-700 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('finder')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'finder'
                  ? 'text-emerald-900 font-semibold underline decoration-emerald-700 decoration-2 underline-offset-8'
                  : 'hover:text-slate-900 hover:underline underline-offset-8'
              }`}
            >
              Cari Driver
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'guide'
                  ? 'text-emerald-900 font-semibold underline decoration-emerald-700 decoration-2 underline-offset-8'
                  : 'hover:text-slate-900 hover:underline underline-offset-8'
              }`}
            >
              Cara Pesan
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'admin'
                  ? 'text-emerald-900 font-semibold underline decoration-emerald-700 decoration-2 underline-offset-8'
                  : 'hover:text-slate-900 hover:underline underline-offset-8'
              }`}
            >
              Login
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="px-4 py-2 rounded-xl bg-white/85 border border-slate-200/90 text-xs font-semibold text-slate-800 hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                Keluar ({user.displayName?.split(' ')[0] || 'Akun'})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('admin');
                  void handleSignIn();
                }}
                className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
              >
                Masuk
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {authError && (
          <div className="mb-6 rounded-xl bg-red-50/90 backdrop-blur-md border border-red-200 px-4 py-3 text-xs text-red-800">
            {authError}
          </div>
        )}

        {activeTab === 'finder' && (
          <DriverFinderView
            drivers={drivers}
            loadingDrivers={loadingDrivers}
            customerLocation={customerLocation}
            onChangeLocation={setCustomerLocation}
            user={user}
            onOpenAdmin={() => setActiveTab('admin')}
          />
        )}

        {activeTab === 'guide' && (
          <GuideView onStartSearching={() => setActiveTab('finder')} />
        )}

        {activeTab === 'admin' && (
          <AdminPanelView
            user={user}
            isAdmin={isAdmin}
            checkingAdmin={checkingAdmin}
            drivers={drivers}
            driverAccounts={driverAccounts}
            assignedDriverAccount={assignedDriverAccount}
            assignedDriver={assignedDriver}
            customerLocation={customerLocation}
            onSignIn={handleSignIn}
            onSwitchToFinder={() => setActiveTab('finder')}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="bg-white/55 backdrop-blur-md border-t border-white/60 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-6xl mx-auto px-6 py-4 text-center text-xs text-slate-600 tabular-nums">
          @ {new Date().getFullYear()} | Aed Studio Creative.
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
