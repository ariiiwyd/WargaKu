-- Uji · 090 · Batas kiriman per akun (anti-spam)
begin;
select plan(15);
select tests.seed();
-- Kiriman contoh dari seed dianggap lama agar hitungan mulai dari nol.
update public.complaints set created_at = now() - interval '3 days';
update public.letter_requests set created_at = now() - interval '3 days';

create or replace function tests.complain(p_n int, p_at timestamptz default now()) returns void language sql as $$
  insert into public.complaints (neighborhood_id, resident_id, category_id, title, description, created_by, created_at)
  select tests.id('rt_a'), tests.id('res_a1'), tests.id('cc_a'), 'Uji ' || i, 'Uji', tests.id('warga_a1'), p_at from generate_series(1, p_n) i
$$;
create or replace function tests.request_letter(p_n int, p_by text) returns void language sql as $$
  insert into public.letter_requests (neighborhood_id, resident_id, letter_type_id, purpose, created_by)
  select tests.id('rt_a'), tests.id('res_a1'), tests.id('lt_a'), 'Mengurus KTP ke-' || i, tests.id(p_by) from generate_series(1, p_n) i
$$;
grant execute on all functions in schema tests to authenticated;

-- ---------- Pengaduan ----------------------------------------------------
select tests.as_user('warga_a1');
set local role authenticated;
select throws_ok($$ select tests.complain(6) $$, 'P0001', 'Terlalu banyak kiriman dalam satu jam. Tunggu sebentar lalu coba lagi.', 'Enam pengaduan sekaligus dalam satu perintah ditolak');
select lives_ok($$ select tests.complain(5) $$, 'Lima pengaduan dalam satu jam diterima');
select throws_ok($$ select tests.complain(1) $$, 'P0001', null, 'Pengaduan keenam ditolak');
select throws_ok($$ select tests.complain(1, now() - interval '2 days') $$, 'P0001', null, 'Mengisi tanggal lama tidak mengakali batas');
select lives_ok($$ select tests.request_letter(1, 'warga_a1') $$, 'Batas pengaduan tidak menghalangi permohonan surat');
reset role;
select is((select count(*)::int from public.complaints where created_by = tests.id('warga_a1') and created_at > now() - interval '1 hour'), 5, 'Hanya lima pengaduan yang tersimpan');

-- Akun lain tidak ikut terbatasi.
select tests.as_user('warga_a2');
set local role authenticated;
select lives_ok($$ insert into public.complaints (neighborhood_id, resident_id, category_id, title, description, created_by)
  values (tests.id('rt_a'), tests.id('res_a2'), tests.id('cc_a'), 'Uji', 'Uji', tests.id('warga_a2')) $$, 'Warga lain tetap bisa mengirim pengaduan');
reset role;

-- Batas harian: 15 kiriman yang sudah lewat satu jam.
update public.complaints set created_at = now() - interval '5 hours' where created_by = tests.id('warga_a1') and created_at > now() - interval '1 day';
select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
select lives_ok($$ select tests.complain(10, now() - interval '5 hours') $$, 'Tanpa pengguna (seed/pemulihan) tidak dibatasi');
select tests.as_user('warga_a1');
set local role authenticated;
select throws_ok($$ select tests.complain(1) $$, 'P0001', 'Batas kiriman hari ini sudah tercapai. Coba lagi besok atau hubungi pengurus RT.', 'Kiriman ke-16 dalam sehari ditolak');

-- ---------- Surat: pengirim ditetapkan server ------------------------------
select lives_ok($$ select tests.request_letter(4, 'warga_a2') $$, 'Permohonan kedua sampai kelima diterima');
select throws_ok($$ select tests.request_letter(1, 'warga_a2') $$, 'P0001', null, 'Memakai nama orang lain tidak mengakali batas');
reset role;
select tests.as_user('sekretaris_a');
set local role authenticated;
select lives_ok($$ select tests.request_letter(12, 'sekretaris_a') $$, 'Sekretaris boleh membuatkan lebih banyak surat');
reset role;

-- ---------- Berkas ---------------------------------------------------------
create or replace function tests.upload(p_n int) returns void language plpgsql as $$
begin
  for i in 1..p_n loop
    insert into storage.objects (bucket_id, name, owner) values ('complaint-files', tests.id('rt_a') || '/' || gen_random_uuid() || '.jpg', tests.id('warga_a2'));
  end loop;
end $$;
grant execute on function tests.upload(int) to authenticated;
delete from storage.objects where owner = tests.id('warga_a2');
select tests.as_user('warga_a2');
set local role authenticated;
select lives_ok($$ select tests.upload(100) $$, 'Seratus berkas dalam satu jam diterima');
select throws_ok($$ select tests.upload(1) $$, '42501', null, 'Berkas ke-101 ditolak');
reset role;
select ok(not has_function_privilege('anon', 'public.upload_allowed()', 'execute'), 'Anonim tidak bisa memanggil upload_allowed');

select * from finish();
rollback;
