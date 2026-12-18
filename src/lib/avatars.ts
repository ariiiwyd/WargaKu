import { useEffect } from 'react';
import { create } from 'zustand';
import { supabase } from '@/lib/supabase';

/**
 * Signed URL foto profil (bucket privat "avatars").
 * Permintaan dari banyak Avatar di satu layar digabung menjadi satu panggilan
 * createSignedUrls, lalu disimpan sampai hampir kedaluwarsa.
 */
const TTL = 60 * 60; // detik
const REFRESH_MS = 5 * 60_000; // perbarui 5 menit sebelum habis

interface AvatarStore {
  urls: Record<string, { url: string | null; exp: number }>;
}
const useAvatarStore = create<AvatarStore>()(() => ({ urls: {} }));

const queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  timer = null;
  const paths = [...queue];
  queue.clear();
  if (!paths.length || !supabase) return;
  const exp = Date.now() + TTL * 1000;
  const { data, error } = await supabase.storage.from('avatars').createSignedUrls(paths, TTL);
  const next: AvatarStore['urls'] = {};
  // Gagal/terlarang → simpan null sebentar agar tidak diminta berulang; inisial tetap tampil.
  for (const p of paths) next[p] = { url: null, exp: Date.now() + (error ? 60_000 : 10 * 60_000) };
  if (!error) for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) next[d.path] = { url: d.signedUrl, exp };
  useAvatarStore.setState((s) => ({ urls: { ...s.urls, ...next } }));
}

function request(path: string) {
  const hit = useAvatarStore.getState().urls[path];
  if (hit && hit.exp - REFRESH_MS > Date.now()) return;
  queue.add(path);
  timer ??= setTimeout(flush, 30);
}

/** URL foto untuk path di bucket avatars, atau undefined selama belum tersedia. */
export function useAvatarUrl(path: string | null | undefined) {
  const url = useAvatarStore((s) => (path ? s.urls[path]?.url ?? undefined : undefined));
  useEffect(() => {
    if (path) request(path);
  }, [path]);
  return url;
}
