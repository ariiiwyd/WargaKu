-- =====================================================================
-- WargaKu · Migration 0015 · Pengingat tunggakan iuran
-- Tunggakan = tagihan belum lunas (unpaid/partial) yang jatuh temponya
-- sudah lewat (tanggal Asia/Jakarta).
-- Ketua RT / Bendahara mengirim pengingat:
--   - channel 'app'      → notifikasi ke akun keluarga, maks. sekali per
--                          3 hari per keluarga (dicek di database);
--   - channel 'whatsapp' → hanya dicatat (pesan dikirim dari HP pengurus).
-- Setiap pengingat dicatat di dues_reminders dan audit log.
-- =====================================================================

create table if not exists public.dues_reminders (
  id uuid primary key default gen_random_uuid(),
  neighborhood_id uuid not null references public.neighborhoods(id),
  household_id uuid not null,
  channel text not null check (channel in ('app', 'whatsapp')),
  invoice_count int not null check (invoice_count > 0),
  total_amount numeric(14,2) not null check (total_amount > 0),
  sent_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (neighborhood_id, household_id) references public.households(neighborhood_id, id)
);
create index if not exists dues_reminders_household on public.dues_reminders (household_id, created_at desc);

alter table public.dues_reminders enable row level security;
create policy "dues staff read reminders" on public.dues_reminders for select to authenticated
  using (public.has_rt_role(neighborhood_id, array['ketua_rt','sekretaris','bendahara']::public.app_role[]));
-- Ditulis hanya lewat RPC di bawah.
revoke insert, update, delete on public.dues_reminders from authenticated;
grant select on public.dues_reminders to authenticated;

create or replace function public.send_dues_reminders(p_household_ids uuid[], p_channel text default 'app')
returns table (household_id uuid, sent boolean, reason text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_hh public.households;
  v_count int;
  v_total numeric;
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_rem public.dues_reminders;
begin
  if p_channel not in ('app', 'whatsapp') then raise exception 'Saluran pengingat tidak dikenal'; end if;
  if coalesce(array_length(p_household_ids, 1), 0) = 0 then return; end if;
  if array_length(p_household_ids, 1) > 500 then raise exception 'Terlalu banyak keluarga sekaligus'; end if;

  for v_hh in select * from public.households where id = any(p_household_ids) loop
    if not public.has_rt_role(v_hh.neighborhood_id, array['ketua_rt','bendahara']::public.app_role[]) then
      raise exception 'Tidak berwenang mengirim pengingat' using errcode = '42501';
    end if;

    select count(*), coalesce(sum(i.amount - i.paid_amount), 0) into v_count, v_total
      from public.dues_invoices i
     where i.household_id = v_hh.id and i.status in ('unpaid', 'partial')
       and i.due_date is not null and i.due_date < v_today;

    if v_count = 0 then
      household_id := v_hh.id; sent := false; reason := 'Tidak ada tunggakan'; return next; continue;
    end if;

    if p_channel = 'app' and exists (
      select 1 from public.dues_reminders r
       where r.household_id = v_hh.id and r.channel = 'app' and r.created_at > now() - interval '3 days') then
      household_id := v_hh.id; sent := false; reason := 'Sudah diingatkan dalam 3 hari terakhir'; return next; continue;
    end if;

    insert into public.dues_reminders (neighborhood_id, household_id, channel, invoice_count, total_amount, sent_by)
    values (v_hh.neighborhood_id, v_hh.id, p_channel, v_count, v_total, (select auth.uid()))
    returning * into v_rem;

    if p_channel = 'app' then
      perform public.notify_household(v_hh.id, 'Pengingat iuran',
        format('Ada %s tagihan lewat jatuh tempo, total Rp%s. Mohon segera dibayar.', v_count, to_char(v_total, 'FM999G999G999')),
        'invoice', v_rem.id);
    end if;
    perform public.write_audit(v_hh.neighborhood_id, 'send_reminder', 'dues_reminders', v_rem.id, null, to_jsonb(v_rem));

    household_id := v_hh.id; sent := true; reason := null; return next;
  end loop;
end $$;

revoke all on function public.send_dues_reminders(uuid[], text) from public, anon;
grant execute on function public.send_dues_reminders(uuid[], text) to authenticated;
