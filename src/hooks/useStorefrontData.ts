import { useMemo } from 'react';
import {
  Agent,
  Allotment,
  Booking,
  FlightInquiry,
  GlobalSettings,
  Hotel,
  Package,
  Ticket,
  TransportRoute,
  VisaApplication,
  VisaPackage
} from '../types';
import {
  DEFAULT_GLOBAL_SETTINGS,
  INITIAL_AGENTS,
  INITIAL_ALLOTMENTS,
  INITIAL_BOOKINGS,
  INITIAL_HOTELS,
  INITIAL_PACKAGES,
  INITIAL_TICKETS,
  INITIAL_TRANSPORT
} from '../data';
import { INITIAL_VISAS } from '../lib/serviceModules';
import { useFirestoreCollection } from './useFirestore';

/**
 * Centralized Firestore data engine for GFK Holidays Malaysia.
 * Subscribes to all live operational collections and exposes merged GlobalSettings.
 */
export function useStorefrontData() {
  const [packages, setPackages] = useFirestoreCollection<Package>('packages', INITIAL_PACKAGES);
  const [transport, setTransport] = useFirestoreCollection<TransportRoute>('transport', INITIAL_TRANSPORT);
  const [hotels, setHotels] = useFirestoreCollection<Hotel>('hotels', INITIAL_HOTELS);
  const [tickets, setTickets] = useFirestoreCollection<Ticket>('tickets', INITIAL_TICKETS);
  const [visas, setVisas] = useFirestoreCollection<VisaPackage>('visas', INITIAL_VISAS);
  const [visaApplications, setVisaApplications] = useFirestoreCollection<VisaApplication>(
    'visa_applications',
    []
  );
  const [agents, setAgents] = useFirestoreCollection<Agent>('agents', INITIAL_AGENTS);
  const [bookings, setBookings] = useFirestoreCollection<Booking>('bookings', INITIAL_BOOKINGS);
  const [allotments, setAllotments] = useFirestoreCollection<Allotment>('allotments', INITIAL_ALLOTMENTS);
  const [flightInquiries, setFlightInquiries] = useFirestoreCollection<FlightInquiry>('flight_inquiries', []);
  const [settings, setSettings] = useFirestoreCollection<GlobalSettings>('settings', [DEFAULT_GLOBAL_SETTINGS]);

  const globalSettings: GlobalSettings = useMemo(() => {
    const raw = settings.find((s) => s.id === 'global');
    return {
      ...DEFAULT_GLOBAL_SETTINGS,
      ...(raw || {})
    };
  }, [settings]);

  return {
    packages,
    setPackages,
    transport,
    setTransport,
    hotels,
    setHotels,
    tickets,
    setTickets,
    visas,
    setVisas,
    visaApplications,
    setVisaApplications,
    agents,
    setAgents,
    bookings,
    setBookings,
    allotments,
    setAllotments,
    flightInquiries,
    setFlightInquiries,
    settings,
    setSettings,
    globalSettings
  };
}
