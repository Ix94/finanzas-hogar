import type { Session } from '@supabase/supabase-js';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';

import { checkConnection, clearOfflineData, flushOutbox, getSyncState, onSynced } from './offline';
import { supabase } from './supabase';
import type { Household, Member } from './types';

interface AppState {
  loading: boolean;
  session: Session | null;
  household: Household | null;
  members: Member[];
  /** Personas que este login puede representar (un correo compartido puede tener varias). */
  myMemberIds: string[];
  activeMember: Member | null;
  setActiveMember: (id: string) => void;
  /** Se incrementa cuando cambian datos; las pantallas lo usan para recargar. */
  version: number;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);
const ACTIVE_MEMBER_KEY = 'finanzas.activeMember';
const REALTIME_TABLES = ['transactions', 'accounts', 'cards', 'members', 'alerts', 'reminders', 'receipts'];

interface HouseholdState {
  household: Household | null;
  members: Member[];
  myMemberIds: string[];
  defaultMemberId: string | null;
}

const NO_HOUSEHOLD: HouseholdState = { household: null, members: [], myMemberIds: [], defaultMemberId: null };

async function fetchHouseholdState(userId: string): Promise<HouseholdState> {
  const { data: hh, error } = await supabase
    .from('households')
    .select('*')
    .order('created_at')
    .limit(1)
    .maybeSingle();
  // Sin internet y sin copia guardada: no confundir con "no tiene hogar" (mandaría a crear uno).
  if (error && !hh) throw error;
  if (!hh) return NO_HOUSEHOLD;
  const [{ data: mem }, { data: links }] = await Promise.all([
    supabase.from('members').select('*').eq('household_id', hh.id).order('created_at'),
    supabase.from('member_users').select('member_id, is_default').eq('user_id', userId).eq('household_id', hh.id),
  ]);
  const myMemberIds = (links ?? []).map((l) => l.member_id as string);
  return {
    household: hh,
    members: mem ?? [],
    myMemberIds,
    defaultMemberId: (links ?? []).find((l) => l.is_default)?.member_id ?? myMemberIds[0] ?? null,
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [state, setState] = useState<HouseholdState>(NO_HOUSEHOLD);
  /** Usuario para el que ya se cargó `state` (evita mostrar datos de otra sesión). */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [storedActive, setStoredActive] = useState<string | null>(() => localStorage.getItem(ACTIVE_MEMBER_KEY));
  const [version, setVersion] = useState(0);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;

  const apply = useCallback((uid: string, next: HouseholdState) => {
    setState(next);
    setLoadedFor(uid);
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const attempt = () =>
      fetchHouseholdState(userId)
        .then((next) => alive && apply(userId, next))
        .catch(() => {
          if (alive) retry = setTimeout(attempt, 5000);
        });
    attempt();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [userId, apply]);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      apply(userId, await fetchHouseholdState(userId));
    } catch {
      // sin internet ni copia: se conserva lo que ya se ve
    }
  }, [userId, apply]);

  // Tiempo real: si alguien registra algo en otro teléfono (aunque compartan correo),
  // este se actualiza solo. También se refresca al volver la app a primer plano.
  const householdId = state.household?.id ?? null;
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => {
    if (!householdId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => refreshRef.current(), 700);
    };
    const channel = supabase.channel(`hogar-${householdId}`);
    for (const table of REALTIME_TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `household_id=eq.${householdId}` }, schedule);
    }
    channel.subscribe();
    const sub = RNAppState.addEventListener('change', (s) => s === 'active' && schedule());
    return () => {
      clearTimeout(timer);
      sub.remove();
      supabase.removeChannel(channel);
    };
  }, [householdId]);

  // Sin internet: al volver la conexión se envían los cambios en cola y se recargan los datos.
  useEffect(() => {
    if (!userId) return;
    void flushOutbox();
    const off = onSynced(() => refreshRef.current());
    const timer = setInterval(() => {
      const st = getSyncState();
      if (st.offline) void checkConnection();
      else if (st.pending) void flushOutbox();
    }, 20000);
    const sub = RNAppState.addEventListener('change', (s) => {
      if (s === 'active')
        void checkConnection().then((ok) => {
          if (ok) void flushOutbox();
        });
    });
    return () => {
      off();
      clearInterval(timer);
      sub.remove();
    };
  }, [userId]);

  const setActiveMember = useCallback((id: string) => {
    localStorage.setItem(ACTIVE_MEMBER_KEY, id);
    setStoredActive(id);
  }, []);

  const signOut = useCallback(async () => {
    localStorage.removeItem(ACTIVE_MEMBER_KEY);
    setStoredActive(null);
    await supabase.auth.signOut();
    clearOfflineData();
  }, []);

  const value = useMemo<AppState>(() => {
    const current = userId && loadedFor === userId ? state : NO_HOUSEHOLD;
    const activeId =
      storedActive && current.myMemberIds.includes(storedActive) ? storedActive : current.defaultMemberId;
    return {
      loading: !authReady || (!!userId && loadedFor !== userId),
      session,
      household: current.household,
      members: current.members,
      myMemberIds: current.myMemberIds,
      activeMember: current.members.find((m) => m.id === activeId) ?? null,
      setActiveMember,
      version,
      refresh,
      signOut,
    };
  }, [authReady, userId, loadedFor, state, storedActive, session, setActiveMember, version, refresh, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp debe usarse dentro de <AppProvider>');
  return ctx;
}

/** Ejecuta `load` al montar y cada vez que el hogar se refresca. */
export function useHouseholdData<T>(load: (householdId: string) => Promise<T>, initial: T): [T, boolean] {
  const { household, version } = useApp();
  const [data, setData] = useState<T>(initial);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const key = household ? `${household.id}:${version}` : null;
  useEffect(() => {
    if (!household || !key) return;
    let alive = true;
    load(household.id)
      .then((d) => alive && setData(d))
      .finally(() => alive && setLoadedKey(key));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [data, loadedKey !== key];
}
