# Playwright untuk ALiMS

Proyek ini menerjemahkan testplan Excel v6 ke Playwright Test dan TypeScript. Cari ID seperti **AL-044** untuk mengikuti satu skenario dari rencana, kode, sampai laporan. **UI-xxx** mengacu ke tombol atau tautan di sheet Kontrol UI. Satu tes dapat membuktikan beberapa ID, dan satu ID bisa memakai beberapa variasi data.

## Mulai dari satu tes publik

Gunakan PowerShell dan Node.js 22.9+ atau 24. Dependensi sudah tersedia pada instalasi ini. Untuk checkout proyek yang baru, pasang dengan `npm.cmd ci`. Jika Playwright melaporkan Chromium belum terpasang, jalankan `npx.cmd playwright install chromium`.

```powershell
Set-Location C:\Tirto\playwright\alims-test-playwright
npm.cmd run check
npm.cmd run coverage
npm.cmd test -- --grep "UI-140" --headed
npm.cmd run report
```

Dua perintah pertama setelah pindah direktori memeriksa TypeScript dan kecocokan ID dengan workbook. Perintah ketiga membuka Chromium, masuk ke detail judul contoh, mengeklik **Back to catalog**, lalu memastikan kolom pencarian katalog muncul. Tes ini dapat dijalankan tanpa akun. Perintah terakhir membuka laporan HTML dari eksekusi.

## Cara kerja satu skenario

1. **Pilih tes.** Playwright membaca `playwright.config.ts`, mencari file `*.spec.ts` di `e2e-tests`, lalu menerapkan filter ID atau tag. Konfigurasi memakai Chromium, bahasa Inggris dan zona waktu Asia/Jakarta. Satu worker dan nol retry menghindari pengulangan otomatis transaksi.
2. **Siapkan peran.** Tes publik memakai halaman baru. Untuk tes lintas peran, `session('Admin')` dan `session('Member')` membuka konteks browser terpisah. Cookie login dapat dipakai kembali di memori worker untuk peran yang sama. Konteks ditutup setelah setiap tes.
3. **Siapkan data.** Tes yang memerlukan data khusus membaca bagian ID-nya dari `fixtures.local.json`. Nilai seperti nomor anggota, barcode, saldo awal dan tanggal jatuh tempo berasal dari fixture tenant uji. Field bertanda `ISI_` harus diganti untuk kasus yang dipilih. Label dan locator pada template merupakan nilai awal yang perlu dicocokkan dengan formulir aktif.
4. **Lakukan aksi.** File spec menjelaskan aksi dengan nama kontrol yang dilihat pengguna, misalnya memilih kategori Guest, mengisi nama dan menekan Record entry. Nama tamu baru dibuat unik dengan awalan `[Playwright]`.
5. **Periksa hasil bisnis.** Pada AL-044, suite mencari entri awal di register staf, menyimpan sekali, memuat ulang daftar dan memeriksa satu baris baru, kategori, identitas, lokasi, tujuan dan waktu WIB.
6. **Baca hasil dan cleanup.** Laporan HTML menampilkan langkah dan assertion yang gagal. Trace dan screenshot disimpan saat gagal. Kasus bisnis menyertakan lampiran `testplan-dan-cleanup.json`. Audit navigasi juga mencatat kontrol yang terlihat. Kontrol baru yang muncul di lampiran memerlukan assertion yang sesuai dengan fungsi kontrolnya.

## Siapkan akun dan data saat diperlukan

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path fixtures.local.json)) { Copy-Item fixtures.example.json fixtures.local.json }
```

Isi `ADMIN_USER` dan `ADMIN_PASSWORD` untuk pustakawan, `MEMBER_USER` dan `MEMBER_PASSWORD` untuk member A. Untuk AL-002 gunakan email sebagai identitas login atau isi `MEMBER_EMAIL` dengan email profil yang diharapkan. Kasus dua member memerlukan `MEMBER_B_*`. Persetujuan yang memerlukan petugas kedua memakai `APPROVER_*`. Gunakan akun yang mempunyai hak sesuai skenario. Kedua file lokal diabaikan oleh Git.

**Contoh eksekusi transaksi pertama** adalah AL-044. Pilih lokasi aktif pada `AL-044.location`, isi akun admin, lalu gunakan perintah berikut pada tenant dev yang boleh menerima pencatatan uji. Kunjungan tetap tercatat untuk audit. AL-043 juga memerlukan nomor member uji dan memilihnya dari hasil pencarian staf.

```powershell
$env:ALIMS_WRITE = '1'
try { npm.cmd test -- --grep "AL-044" --headed } finally { Remove-Item Env:ALIMS_WRITE }
```

Simpan `ALIMS_WRITE=0` sebagai default di .env. Dalam mode ini, kasus bertag `@write` menghasilkan status skipped. Fixture A/B harus dimiliki oleh akun yang dipakai dan memiliki kondisi awal sesuai `data/cases.json`. Untuk AL-034, contoh kasusnya memerlukan empat usulan terpisah agar satu keputusan tidak memakai ulang kasus yang sudah ditutup.

## Perintah harian

| Kebutuhan | PowerShell |
|---|---|
| Lihat judul tanpa membuka browser | `npm.cmd run plan` |
| Lihat langkah secara interaktif | `npm.cmd run test:ui` |
| Jalankan kontrol publik | `npm.cmd run smoke` |
| Jalankan login pustakawan | `npm.cmd test -- --grep "AL-001" --headed` |
| Jalankan satu modul kunjungan | `npm.cmd test -- visits.spec.ts` |
| Pilih P0 dan kecualikan transaksi tulis | `npm.cmd test -- --grep "@P0" --grep-invert "@write"` |
| Jalankan navigasi berdasarkan inventaris | `npm.cmd test -- --grep "@navigation"` |
| Buka hasil eksekusi terakhir | `npm.cmd run report` |

## Tempat membaca atau mengubah kode

| File di dalam e2e-tests | Alur |
|---|---|
| access-catalog.spec.ts | Login, logout, pembatasan peran, dan pencarian katalog |
| navigation.spec.ts | Menu/pintasan admin, portal member, halaman publik, dan inventaris kontrol per rute |
| ui.spec.ts | Hyperlink publik, sitasi, tautan permanen, MARCXML, dan kiosk |
| visits.spec.ts | Register publik dan entri langsung staf untuk Member atau Guest |
| circulation.spec.ts | Checkout, perpanjangan, pengembalian, insiden, keputusan finansial, pembayaran, dan laporan |
| member.spec.ts | Riwayat/CSV, reservasi, notifikasi, kartu, pinjaman digital, dan bebas pustaka |
| collections.spec.ts | Pembuatan member/katalog/copy/file, lisensi, impor, cetak, pengadaan, serial, dan moderasi |
| policy.spec.ts | Konfigurasi kuota, tanggal jatuh tempo, serta penolakan buku kedua |
| support/alims.ts dan support/circulation.ts | Login, konteks per peran, validasi fixture, serta operasi sirkulasi yang dipakai beberapa kasus |
| data/ | Salinan data terstruktur dari workbook: kasus bisnis, kontrol, rute, dan data latih |

## Data dan hasil yang perlu diperhatikan

- Tes merupakan kasus independen. Siapkan prasyarat setiap ID sebelum eksekusi. Untuk contoh impor, gunakan template aktual ALiMS dan tiga baris yang dijelaskan pada data latih. File PDF contoh untuk AL-039 tersedia di `test-assets/sample.pdf`.
- Buat data baru dengan awalan `[Playwright]` pada nama, judul, tujuan, atau referensi. Gunakan ID unik yang valid untuk barcode, ISBN dan email. Simpan saldo, hak akses, dan tanggal pembanding sebelum tes.
- Sebagian alur memiliki cleanup di kode, misalnya quick return dan pemulihan aturan pinjam. Arsip katalog/member, koreksi finansial dan penutupan beberapa fixture masih memerlukan alur operasional sesuai kolom Cleanup. Setelah kegagalan di tengah transaksi, periksa record dan trace sebelum mengulangi.
- Pemetaan awal mencakup 133 entri rute dan 155 kontrol. Rute yang berbeda filter dapat memiliki halaman dasar yang sama. Audit otomatis merekam keadaan awal dan panel HTML details yang dapat dibuka. Varian modal, izin tambahan dan kontrol baru perlu diverifikasi melalui eksekusi terarah.
- Verifikasi pengiriman mencakup kompilasi TypeScript dan discovery semua ID. Status lulus transaksi, kecocokan setiap selector dinamis, serta cleanup pada tenant aktif baru dapat dinilai setelah eksekusi dengan data yang sesuai. Trace dapat memuat data sesi atau data anggota. Simpan hasil pengujian di lokasi internal.
