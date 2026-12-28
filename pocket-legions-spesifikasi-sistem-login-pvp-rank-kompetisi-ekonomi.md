# Pocket Legions — Spesifikasi Sistem Login, PvP, Rank, Kompetisi & Ekonomi

Dokumen ini merangkum seluruh rancangan teknis dan desain sistem untuk **Pocket Legions** (`pocketlegions.yufa.biz.id`), mencakup autentikasi akun, fair play PvP, monetisasi non-pay-to-win, kompetisi *out-of-game*, tangga rank, *matchmaking*, serta ekonomi koin *trials* dan kosmetik.

---

## 1. Ringkasan Eksekutif & Arsitektur Inti

* **Platform & Visual:** Web game *tabletop* / *chibi medieval-fantasy* ringan dengan arena grid **5×20** (HTML5 2D + *faux 2.5D CSS* + spritesheet WebP HD-2D, ramah browser HP — **5 faksi: Plant, Zombie, Human, Robot, Giant Worm**). *(Catatan: migrasi WebGL/Three.js ditangguhkan demi performa mobile.)*
* **Backend:** Node.js + Socket.io sebagai *single source of truth* untuk *match state*, validasi skor, inventori, dan transaksi.
* **Prinsip Utama:**
  * **Google-Bound Accounts** untuk keamanan progres, inventori *deck*, dan integritas *leaderboard*.
  * **Equal-Footing PvP:** Rank, level akun, dan *title* **tidak memberikan tambahan *stat* atau *power*** di dalam arena.
  * **Non-Pay-to-Win (Non-P2W):** Monetisasi Faction Deck (Rp5.000 – Rp15.000) dan koin *trials* dipisahkan dari kekuatan kompetitif.

---

## 2. Sistem Login, PvP & Fair Play

### 2.1 Autentikasi Akun (Google-Bound)

* **Wajib Google Login untuk Fitur Kompetitif & Toko:** Mengurangi risiko *duplication/rollback* inventori, memudahkan pemulihan perangkat, dan mempermudah audit transaksi dibanding *guest account* yang rawan hilang saat *clear cache*.
* **Transisi UX Ramah Pemain Baru:** *Guest mode* hanya diizinkan untuk *tutorial/trial* lokal tanpa klaim hadiah permanen atau pembelian. Pemain diminta *link* ke Google saat masuk *lobby* PvP, *leaderboard*, atau toko.
* **Kontrak Data Minimal Backend:** Simpan `google_sub` / `user_id`, *owned decks*, saldo koin kosmetik, *match history* ringkas, dan *flag* penalti. Hindari menyimpan *token* sensitif di *client*.

### 2.2 Penanganan Exit & Forfeit yang Adil

* **Forfeit Sadar (Tombol Menyerah):** Langsung menghitung kekalahan bagi pelaku (`0` RP *win* / kena penalti sesuai tabel RP) dan kemenangan bagi lawan. Beri *reward* partisipasi minimal agar tidak memicu *griefing* berlarut.
* **Disconnect Mendadak:** Terapkan *grace window* **30–60 detik** untuk *reconnect* (dengan *state* tersimpan di server) sebelum dinyatakan *forfeit*.
* **Anti-Abuse & Cooldown:** Berikan *cooldown matchmaking* bertahap hanya jika *drop* berulang dalam jendela waktu tertentu.
* **Kompensasi Lawan:**
  * *Drop* setelah fase *draft/deploy* berjalan → lawan mendapat kredit menang penuh.
  * *Drop* sebelum pertandingan benar-benar dimulai → *match* dibatalkan tanpa penalti rank.

### 2.3 Keseimbangan PvP (Equal-Footing Stats)

* **Normalisasi Server:** Semua *mob/tower* dalam *deck* yang sama memakai *base stat* identik di PvP.
* **Pencegahan P2W Terselubung:** Pastikan setiap faksi (*Plant, Zombie, Human, Robot*, dll.) memiliki peran taktis dan *counter* silang yang jelas (bisa dilengkapi *ban/pick* ringan atau rotasi *free-to-play deck* mingguan di turnamen).

---

## 3. Sistem Reward, Monetisasi & Iklan

### 3.1 Monetisasi Faction Deck (Rp5.000 – Rp15.000)

Pada tiket harga mikro di Indonesia, **biaya tetap (*flat fee* / admin kanal)** lebih menggerus *margin* dibanding persentase.

| Skenario Harga Deck | Estimasi Dampak Biaya Gateway | Catatan Operasional |
| :--- | :--- | :--- |
| **Rp5.000** | Paling rentan tergerus biaya tetap | Cocok untuk *bundle* atau promo terbatas |
| **Rp10.000** | Persentase lebih seimbang | Titik uji paling realistis untuk *impulse buy* |
| **Rp15.000** | Dampak biaya tetap paling kecil | Paling sehat untuk *margin*; butuh pembeda visual/mekanik yang jelas |

* **Implementasi Teknis:** Pertimbangkan *bundle* atau saldo kecil untuk menekan *fee*, serta wajib gunakan pencatatan *webhook* idempoten agar tidak terjadi *double-grant* deck.

### 3.2 Iklan Video / Vignette Ads & Dukungan Kreator

* **Rewarded Video (Opsional):** Dipicu pemain secara sukarela (maks 2×/hari untuk bonus koin *trials*). Jauh lebih ramah retensi dibanding iklan paksa.
* **Vignette / Interstitial Ads:** Batasi frekuensi secara ketat agar tidak memotong transisi *match* atau memicu penalti pengalaman iklan di browser/portal web.
* **Saweria:** Diposisikan sebagai *tip jar* / dukungan komunitas terpisah dari *entitlement* *deck* otomatis (kecuali disertai *webhook* verifikasi ketat).

---

## 4. Sistem Kompetisi Out-of-Game

### 4.1 Pilar Kompetisi

* **Seasonal Faction Wars / Meta Ladder:** Akumulasi poin kemenangan per faksi selama 1 *season* (**4–6 minggu**), lalu direset agar meta tetap segar.
* **Trial & Speedrun Challenge (Solo/Async):** Kompetisi waktu tercepat atau *damage* tertinggi melawan *raid boss*/skenario tertentu dengan *deck* terkunci.
* **Community Bracket & Swiss Cup:** Turnamen mingguan/bulanan berbasis *check-in* web dengan format *Best-of-3* dan *ban/pick* ringan.
* **Creator / Referral Clash:** Papan skor berbasis *match* komunitas di *room* kreator.

### 4.2 Prinsip Fair Play Out-of-Game

* Hadiah utama berupa **prestige** (*badge/title* musiman, *border* profil, *skin tile*/arena, koin kosmetik), bukan *stat boost* maupun *paywalled bracket*.
* Sumber kebenaran hasil turnamen adalah *server* Node.js + Socket.io (`match_id`, log ringkas, status *forfeit/disconnect*), bukan *screenshot* manual.

---

## 5. Skema Perhitungan Poin Season, Anti-Smurf & Anti-Win-Trading

### 5.1 Rumus Poin Season

Dihitung di server setelah event `match_end` tervalidasi:

$$
\text{Points} = \max\Big(0,\; (\text{Base} + \text{UnderdogBonus} + \text{StreakBonus}) \times \text{MatchFactor} \times \text{DecayFactor}\Big)
$$

| Komponen | Nilai Acuan | Keterangan |
| :--- | :--- | :--- |
| **Base** | Menang: `+25`, Kalah: `+4`, Forfeit sadar: `0` | Menghargai partisipasi tanpa memicu *farming* kekalahan |
| **UnderdogBonus** | `0` s.d. `+8` | Diberikan jika menang melawan MMR/rating *season* lebih tinggi |
| **StreakBonus** | `+2` per *win streak* (maks `+6`) | Dibatasi agar tidak meledakkan *gap* papan skor |
| **MatchFactor** | Ranked PvP: `1.0`, Draft/Turnamen: `1.2`, Casual/Trial: `0.25` | *Ranked* tetap menjadi tulang punggung *season* |
| **DecayFactor** | `1.0` (di bawah *cap*), `0.25` (di atas *cap* harian) | Mencegah maraton 24 jam mengunci puncak *leaderboard* |

* **Syarat Klaim Hadiah Season:** Minimal **15–20 *match* tervalidasi** per *season*.
* **Faction Diversity Bonus (Opsional):** `+15` poin *milestone* per 5 kemenangan dengan faksi berbeda.

### 5.2 Mekanisme Anti-Smurf

* Wajib **Google-bound** untuk masuk peringkat berhadiah.
* **Placement Calibration (5–8 laga awal):** Volatilitas MMR lebih tinggi agar akun berpengalaman cepat naik ke *bracket* yang sesuai.
* **Soft Anomaly Flag:** Pantau sinyal perangkat/sesi berulang, *winrate* ekstrem akun baru, dan *spike* performa. Akun ber-*flag* ditahan dari *payout* hadiah *season* sampai lolos verifikasi ringan.

### 5.3 Mekanisme Anti-Win-Trading

* **Pairwise Diminishing Returns:** Pertemuan ke-3 antara pasangan A–B dalam 24 jam menurunkan bobot poin menjadi `0.3x`; pertemuan ke-4+ menjadi `0` untuk *leaderboard season*.
* **Cooldown Rematch:** Cegah *instant rematch* antar pasangan yang sama di *ranked queue*.
* **Deteksi Instant Forfeit:** *Forfeit* di bawah **60–90 detik** setelah *deploy* awal memberi `0` poin *season* bagi pemenang.
* **Audit Server (`anomaly_score`):** Lacak rasio menang tinggi terhadap 1–2 akun yang sama, durasi *match* terlalu singkat berulang, dan *disconnect* berulang saat posisi kalah. Sanksi bertahap: *zeroing* poin → pembatalan hadiah → suspensi kompetisi.

### 5.4 Tabel Ledger Minimal

* **`match_season_ledger`:** `match_id`, `season_id`, `user_id`, `opponent_id`, `points_delta`, `pair_count_24h`, `decay_applied`, `is_flagged`.
* **Idempotensi:** `UNIQUE (match_id, user_id)` untuk mencegah *double count* akibat *retry* Socket.io.

---

## 6. Sistem Rank (Recruit – Sovereign)

### 6.1 Struktur Tier & Divisi

Menggunakan 5 tier utama (3 divisi: `III`, `II`, `I`) + 1 tier puncak tanpa divisi.

| Tier | Divisi | Rentang RP | Identitas Visual / Badge |
| :--- | :--- | :--- | :--- |
| **Recruit** | III – I | `0 – 999` | Pin kayu / lencana rekrut |
| **Scout** | III – I | `1.000 – 1.499` | Kompas / bendera intai |
| **Vanguard** | III – I | `1.500 – 1.999` | Perisai besi garis depan |
| **Commander** | III – I | `2.000 – 2.499` | Epaulette perak / emblem taktis |
| **Warlord** | III – I | `2.500 – 2.999` | Mahkota perunggu / banner faksi |
| **Sovereign** | Single | `3.000+` | Frame emas + aura diorama |

* **Inactivity Decay (Opsional):** Aktif mulai **Commander** ke atas setelah 10–14 hari tidak bermain *ranked* (dibatasi sampai lantai tier, tidak turun ke Recruit).

### 6.2 Tabel RP Gain & Loss per Match (Basis `K = 24`)

Selisih MMR lawan ($\Delta\text{MMR} = \text{MMR}_{\text{lawan}} - \text{MMR}_{\text{pemain}}$):

| Skenario Match | RP Win | RP Loss | Catatan |
| :--- | :--- | :--- | :--- |
| **Even Match** ($\Delta$ dalam $\pm 50$) | `+22` s.d. `+26` | `-16` s.d. `-22` | Paling umum; *loss* lebih lunak di tier bawah |
| **Underdog Win** ($\Delta > +50$) | `+27` s.d. `+36` | `-10` s.d. `-15` | Melindungi pemain melawan *bracket* lebih tinggi |
| **Favorite Win** ($\Delta < -50$) | `+12` s.d. `+20` | `-24` s.d. `-32` | Mencegah *farming* RP mudah |
| **Forfeit Sadar** | `0` | `-22` s.d. `-28` | Penalti penuh untuk pelaku |
| **Disconnect (*Grace* Habis)** | `0` | `-24` s.d. `-30` + *flag* | Setara *forfeit* |

> Di **Recruit – Scout**, *loss* dibatasi lebih ringan (maks `-15`). Di **Warlord – Sovereign**, *loss* mendekati simetris dengan *gain*.

### 6.3 Demotion Shield & Proteksi

* **Baru Naik Divisi:** **2 Match Shield** di RP `0` divisi baru.
* **Baru Naik Tier:** **3 Match Shield** sebelum bisa demosi ke divisi tertinggi tier bawah.
* **Demotion Buffer:** Buffer `-25` RP sementara sebelum demosi benar-benar terpicu.
* **Sovereign Drop:** **24 jam / 3 laga *grace*** saat menyentuh `< 3.000` RP.

### 6.4 Soft Reset Antar Season (4–6 Minggu)

Rumus acuan bagi akun yang memenuhi syarat minimal *match* *season*:

$$
\text{RP}_{\text{baru}} = \text{AnchorTier} + \text{round}\Big(0.35 \times (\text{RP}_{\text{lama}} - \text{AnchorTier})\Big)
$$

| Tier Akhir Season Lalu | Target Anchor / Posisi Awal | Placement Wajib |
| :--- | :--- | :--- |
| **Recruit (III–I)** | Recruit (maks Scout III) | 3 laga |
| **Scout (III–I)** | Recruit I – Scout III | 5 laga |
| **Vanguard (III–I)** | Scout II – Vanguard III | 5 laga |
| **Commander (III–I)** | Vanguard II – Commander III | 5 laga |
| **Warlord (III–I)** | Commander I – Warlord III | 5 laga |
| **Sovereign** | Warlord II – I (cap `< 3.000`) | 5 laga |

---

## 7. Placement Match, Rentang MMR Matchmaking & Pembatasan Party/Duo

### 7.1 Aturan Placement Match

* **Jumlah:** **5 laga** untuk *returning player*, **5–8 laga** untuk akun *Google-bound* baru.
* **Baseline Awal:** Akun baru mulai di kisaran **Recruit II – Scout III**; *returning player* mengikuti *anchor soft reset*.
* **Maksimal Cap:** Hasil *placement* tidak melompati **Warlord III** (kecuali riwayat *season* lalu memang *Warlord/Sovereign* terverifikasi).
* **Tampilan Lobby:** Tampilkan status `Placement X/5` dan sembunyikan *badge* divisi final sampai laga terakhir selesai.

### 7.2 Rentang MMR Matchmaking & Ekspansi Antrean

| Waktu Tunggu | Rentang MMR ($\pm$) | Prioritas |
| :--- | :--- | :--- |
| **0 – 20 detik** | `± 120` | Ketat (*equal skill* & ping wajar) |
| **20 – 45 detik** | `± 250` | Menengah (kompensasi RP/underdog aktif) |
| **45 – 90 detik** | `± 400` | Longgar (*underdog bonus* / *favorite cap*) |
| **> 90 detik** | *Fallback bot/practice* (opsional) | **Tidak mengubah RP/MMR *ranked*** |

* Lindungi 3 laga pertama akun baru dari pertemuan melawan pemain *Commander+*.
* Batalkan *room* tanpa penalti RP jika terdeteksi *ping*/*packet loss* ekstrem sebelum *match* dimulai.

### 7.3 Pembatasan Party / Duo (Jika Mode Team/2v2 Aktif)

* **Gap Tier Maksimal:** Maksimal **1 tier penuh** (atau **2 divisi** di atas *Vanguard*).
* **Effective MMR:** Gunakan bobot condong ke tertinggi agar tidak mudah *boosting*:

  $$
  \text{MMR}_{\text{party}} = 0.65 \times \text{MMR}_{\max} + 0.35 \times \text{MMR}_{\text{avg}}
  $$
* **Keadilan Queue:** Prioritaskan *party* vs *party* ukuran setara, dan larang anggota *party* yang sama masuk ke *queue* yang sama secara berlawanan (*anti-sniping*).

---

## 8. Reward Kosmetik Rank & Ekonomi Koin Trials

### 8.1 Prinsip Pemisahan Nilai

* **Koin Trials:** Untuk item *evergreen* (recolor mob/tile dasar, *emote* umum, *banner* faksi reguler, *crate* koleksi).
* **Rank Reward:** Untuk *frame*, *title*, dan *crest* ber-tier yang **tidak dijual** dengan koin *trials*.
* **Retroactive Tier Grant:** Pemain menerima hadiah **tier tertinggi yang tercapai** dalam *season* tersebut.
* **Duplicate Conversion:** Item arsip yang sudah dimiliki dikonversi menjadi **15% – 25%** koin *trials* dari nilai setara.

### 8.2 Reward Kosmetik, Frame & Title per Tier Rank

| Tier Rank | Frame Profil / Avatar | Title | Kosmetik Arena / Koleksi | Bonus Koin Trials |
| :--- | :--- | :--- | :--- | :--- |
| **Recruit** | *Timber Pin* (kayu polos) | *Grid Cadet* | *Emote* salam dasar | `+150` koin |
| **Scout** | *Compass Rim* (kuningan tipis) | *Lane Spotter* | *Spawn marker* kecil (2.5D) | `+300` koin |
| **Vanguard** | *Iron Bulwark* (perisai besi) | *Frontline Breaker* | *Tile border* monokrom | `+550` koin |
| **Commander** | *Silver Epaulette* (perak taktis) | *Tactical Marshal* | *Banner* faksi *foil* + *emote* selebrasi | `+900` koin |
| **Warlord** | *Bronze Crown* (mahkota perunggu) | *Deck Sovereign* (musiman) | *Diorama base* + *trail deploy* halus | `+1.400` koin |
| **Sovereign** | *Gilded Crest* (emas + aura) | *Pocket Overlord* (*Top-N*) | *Animated frame* + *crest hall of fame* | `+2.200` koin |

### 8.3 Estimasi Pendapatan Koin Trials per Hari

| Sumber Koin | Kasual / Hari | Aktif / Hari | Catatan |
| :--- | :--- | :--- | :--- |
| **Daily Trial Clear** (3 stage/hari) | `+60` koin | `+90` koin | `+20` s.d. `+30` koin/stage |
| **First Win Bonus** (Ranked/Draft) | `+25` koin | `+25` koin | Mendorong aktivitas PvP harian |
| **Weekly Trial Milestone** (rata-rata harian) | `+20` koin | `+40` koin | `+140` s.d. `+280` koin/minggu |
| **Rewarded Video Ad** (opsional, maks 2×/hari) | `0` koin | `+30` koin | `+15` koin per tontonan sukarela |
| **Total Harian** | **\~105 koin/hari** | **\~185 koin/hari** | **\~735/minggu (kasual)** s.d. **\~1.295/minggu (aktif)** |

* **Akumulasi 1 Season (4–6 minggu / 30–42 hari):**
  * Pemain kasual: **\~3.150 – 4.410 koin**.
  * Pemain aktif: **\~5.550 – 7.770 koin** (belum termasuk bonus koin *reward* rank).

### 8.4 Tabel Harga Item Kosmetik Koin Trials

| Kategori Item Kosmetik | Contoh Item (2.5D Diorama) | Harga Koin Trials | Estimasi Kumpul (Aktif) |
| :--- | :--- | :--- | :--- |
| **Emote & Stiker Dasar** | Salam, kaget, *taunt* ringan | `250 – 400` koin | \~2 hari |
| **Avatar Frame Reguler** | Tema kayu, batu, aksen faksi standar | `500 – 800` koin | \~3 – 4 hari |
| **Banner & Spawn Marker** | *Banner* *Plant/Zombie/Human/Robot* polos | `600 – 1.000` koin | \~4 – 5 hari |
| **Title Evergreen** | *Tactician*, *Collector*, dll. | `750 – 1.200` koin | \~5 – 7 hari |
| **Tile Border / Arena Tint** | Bingkai *grid* 5×20 tipis | `1.500 – 2.200` koin | \~9 – 12 hari |
| **Recolor Mob / Diorama Base** | Varian warna alternatif mob reguler | `2.000 – 3.000` koin | \~11 – 16 hari |
| **Crate / Bundle Koleksi Faksi** | 1 *banner* + 1 *emote* + 1 *title* | `3.200 – 4.500` koin | \~18 – 24 hari |

---

## 9. Spesifikasi Starting Page (Title Screen & Hub Utama)

Saat ini alur masih terasa melompat dari *Splash Screen* langsung ke *Lobby Room* di atas arena kosong. Agar selaras dengan sistem **Login, Rank, Kompetisi, dan Ekonomi Koin Trials**, ditambahkan **Starting Page** 1 layar penuh (mobile-landscape, tanpa scroll) dengan alur:

```text
Splash Screen (splash-bg.webp, 2.5s / tap skip) → Starting Page (Hub) → Mode / Room → Pemilihan Faksi → Arena
```

*(Khusus pemain yang membuka link undangan `?room=KODE` atau scan QR, layar otomatis melewati Starting Page dan langsung menuju preview ruangan agar proses gabung tetap instan.)*

### 9.1 Komposisi UI Starting Page

| Area Layar | Isi & Komponen | Keterkaitan dengan Spesifikasi |
| :--- | :--- | :--- |
| **Background Penuh** | Ilustrasi 5 faksi `public/assets/brand/splash-bg.webp` (`95 KB`, *vignette* tipis & partikel halus) | Identitas dunia *Pocket Legions* yang ceria tanpa UI menumpuk |
| **Top-Left (Profil)** | Avatar + *Frame* + Nama Pemain + status **Guest / Google-Bound** + *Badge* Rank (`Recruit – Sovereign` / `Placement X/5`) | Bagian 2.1, 6, & 7.1 |
| **Top-Right (Ekonomi & Utilitas)** | Saldo **Koin Trials** (`🪙`), tombol **Install PWA**, toggle **Musik (BGM)**, **SFX**, **Panduan (?)** | Bagian 3, 8.3, & 10 |
| **Center-Top (Hero)** | Logo **Pocket Legions** + tagline singkat (*Real-Time 5×20 • 5 Faksi • Co-op Boss Raid*) | Branding |
| **Center-Bottom (CTA Utama)** | **`⚔️ MAIN`** *(Primary, membuka menu mode: Ranked PvP, Casual/Room Kode, PvE AI, Co-op Boss Raid)*, **`🛡️ Faksi & Codex`**, **`🏆 Peringkat`**, **`🛒 Toko / Deck`** | Bagian 2, 3, 4, & 8 |
| **Footer Strip (Info Mini)** | 1 baris dinamis: *Season Timer / Rotasi F2P Deck / Boss Raid Mingguan (mis. Obsidian Magma Wyrm) / Daily Trial Progress* | Bagian 4.1 & 8.3 |

### 9.2 Tahapan Implementasi Starting Page (Disarankan)

1. **Tahap 1 (Ringan / Tanpa Auth Server):** Layout Starting Page penuh di atas `splash-bg.webp`, tombol `MAIN` (membuka lobby yang sudah ada), `Faksi & Codex`, `Peringkat`, nama pemain lokal, dan *bypass* `?room=KODE`.
2. **Tahap 2 (Akun & Rank):** Tombol **Link Google**, *badge* `Guest` vs `Google-Bound`, tampilan tier rank `Recruit–Sovereign` / `Placement X/5`, dan *Daily Trial* badge.
3. **Tahap 3 (Ekonomi & Kompetisi):** Saldo **Koin Trials**, menu **Toko Kosmetik & Faction Deck**, serta *strip* info **Season / Turnamen**.

---

## 10. Aset Audio, Musik Latar (BGM) & Hybrid SFX

### 10.1 Inventaris Musik Latar (`public/assets/music/`)

Saat ini sudah tersedia **2 file musik MP3** yang akan menggantikan BGM *chiptune* prosedural:

| File Saat Ini | Ukuran | Peruntukan State | Catatan Optimasi Mobile |
| :--- | ---: | :--- | :--- |
| `lagu idle.mp3` | `1.69 MB` (`1.734 KB`) | **Non-Battle:** Starting Page, Lobby Room, Pemilihan Faksi, Post-Match | Disarankan kompres ke `96 kbps` MP3 / `64–80 kbps` OGG Opus (~`0.5–0.8 MB`) + rename tanpa spasi (`bgm_idle.mp3`) |
| `lagu battle.mp3` | `5.91 MB` (`6.057 KB`) | **Battle:** Countdown, Playing, Wave Co-op & Boss Raid | **Cukup berat untuk kuota/RAM HP** — sangat disarankan kompres ke `96–112 kbps` MP3 (~`1.5–2.2 MB`), `preload="none"` (lazy-load setelah *user gesture*), + rename (`bgm_battle.mp3`) |

### 10.2 Perilaku Transisi & Kontrol Audio

* **Dual-Track Crossfade:** Saat masuk `countdown` / `playing` → *fade-out* `idle` (`600–800 ms`) & *fade-in* `battle` (loop). Saat kembali ke Starting Page / Lobby / Post-Match → *crossfade* kembali ke `idle`.
* **Mobile Autoplay Compliance:** Pemutaran BGM hanya dimulai setelah interaksi pertama pemain (*tap* splash screen / tombol `MAIN`) agar tidak diblokir iOS Safari & Chrome Mobile.
* **Kontrol Terpisah:** Toggle **BGM** (`btnBgm`) dan **SFX** (`btnMute`) disimpan di `localStorage` (`fw_bgm`, `fw_muted`). Volume default BGM dijaga lebih rendah (`0.28–0.38`) dibanding SFX agar efek benturan & *boss roar* tetap menonjol.
* **Jangan Masukkan ke Precache SW:** File musik berukuran besar **tidak** dimasukkan ke `STATIC_ASSETS` *Service Worker* agar instalasi PWA tetap cepat dan ringan.

### 10.3 Sistem Hybrid SFX (Sudah Aktif)

* **8 File WAV Lokal Pendek** (`public/assets/audio/`, total `~325 KB`): `boss_spawn.wav`, `victory.wav`, `defeat.wav`, `ult_cast.wav`, `bomb_blast.wav`, `spawn_legendary.wav`, `combo_activate.wav`, dan `combo_denied.wav`.
* **Web Audio API (0 KB):** Aksi cepat frekuensi tinggi (`melee`, `ranged`, `crit`, `worm`, `plant`, `robot`, `sell`, `UI`) agar responsif tanpa spam file audio di browser HP.