export type ModActionType =
  | 'warning'
  | 'timeout_1h'
  | 'timeout_24h'
  | 'kick'
  | 'temp_ban_7d'
  | 'temp_ban_14d'
  | 'perm_ban';

export interface ModRuleAyat {
  code: string; // e.g. 'B1-P1-A1'
  bab: 'I' | 'II' | 'III' | 'IV';
  babLabel: string;
  pasal: number;
  ayat: number;
  pasalTitle: string;
  shortLabel: string; // max ~80 chars for Discord Select Menu label
  summary: string;
  pointsOptions: number[]; // e.g. [1], [2, 3], [3, 4], [5, 6]
  extraNote?: string;
}

export interface StaffInternalRule {
  code: string; // 'B5-P14', 'B5-P15', 'B5-P16'
  title: string;
  summary: string;
  defaultSanction: string;
}

export const MOD_BABS: Array<{ id: 'I' | 'II' | 'III' | 'IV'; label: string; description: string }> = [
  {
    id: 'I',
    label: 'Bab I — Etika, Kenyamanan & Budaya',
    description: 'Pasal 1–5: Toksisitas, Boundaries, Topik Sensitif, Identitas, Privasi/Doxxing',
  },
  {
    id: 'II',
    label: 'Bab II — Kanal Teks, Voice & Bot',
    description: 'Pasal 6–8: OOT/Spam, Etika VC, Salah Kanal Bot, Abuse Custom Role/Bug',
  },
  {
    id: 'III',
    label: 'Bab III — Promosi, Info & Keamanan',
    description: 'Pasal 9–12: Invite Liar, DM Abuse, Hoaks/Fitnah, NSFW/Scam/Raid',
  },
  {
    id: 'IV',
    label: 'Bab IV — Kepatuhan Staff & Ticket',
    description: 'Pasal 13: Abaikan Teguran, Protes Publik, Hina Staff, Punishment Evasion',
  },
];

export const MOD_RULES: ModRuleAyat[] = [
  // ===================== BAB I =====================
  {
    code: 'B1-P1-A1',
    bab: 'I',
    babLabel: 'Bab I Pasal 1 Ayat 1',
    pasal: 1,
    ayat: 1,
    pasalTitle: 'Kesetaraan & Anti-Toksisitas',
    shortLabel: 'Pasal 1 Ayat 1 (1 Poin • Warning) — Ketus / Sindir / Ejek Hobi',
    summary:
      'Bersikap ketus berlebihan, menyindir pasif-agresif (subtweeting), mengejek selera/hobi, mengabaikan sapaan member baru dengan ketus, atau memancing keributan kecil.',
    pointsOptions: [1],
  },
  {
    code: 'B1-P1-A2',
    bab: 'I',
    babLabel: 'Bab I Pasal 1 Ayat 2',
    pasal: 1,
    ayat: 2,
    pasalTitle: 'Kesetaraan & Anti-Toksisitas',
    shortLabel: 'Pasal 1 Ayat 2 (3 Poin • TO 24 Jam) — Makian / Gatekeeping / Drama',
    summary:
      'Makian langsung ke individu, senioritas (gatekeeping), membawa drama server luar ke Murphy, mengadu domba, menyebar kebencian kelompok, atau dogpiling.',
    pointsOptions: [3],
  },
  {
    code: 'B1-P1-A3',
    bab: 'I',
    babLabel: 'Bab I Pasal 1 Ayat 3',
    pasal: 1,
    ayat: 3,
    pasalTitle: 'Kesetaraan & Anti-Toksisitas',
    shortLabel: 'Pasal 1 Ayat 3 (5–6 Poin • Temp/Perm Ban) — Bullying / SARA / Pelecehan',
    summary:
      'Perundungan (bullying), body shaming berat, ujaran kebencian SARA/gender/disabilitas, pelecehan seksual, serta ancaman fisik/mental.',
    pointsOptions: [5, 6],
  },
  {
    code: 'B1-P2-A1',
    bab: 'I',
    babLabel: 'Bab I Pasal 2 Ayat 1',
    pasal: 2,
    ayat: 1,
    pasalTitle: 'Perlindungan Batasan Pribadi (Boundaries)',
    shortLabel: 'Pasal 2 Ayat 1 (1 Poin • Warning) — Intrusif Data Pribadi',
    summary:
      'Terlalu intrusif menanyakan hal pribadi (umur, alamat, status hubungan, pekerjaan secara memaksa) atau candaan canggung namun kooperatif saat diminta berhenti.',
    pointsOptions: [1],
  },
  {
    code: 'B1-P2-A2',
    bab: 'I',
    babLabel: 'Bab I Pasal 2 Ayat 2',
    pasal: 2,
    ayat: 2,
    pasalTitle: 'Perlindungan Batasan Pribadi (Boundaries)',
    shortLabel: 'Pasal 2 Ayat 2 (3–4 Poin • TO 24J–Kick) — Creepy / VC Stalking / Clique',
    summary:
      'Bersikap creepy/agresif saat PDKT, membuntuti perpindahan VC member tertentu (VC stalking), mengucilkan member baru (toxic clique), atau guilt-tripping.',
    pointsOptions: [3, 4],
  },
  {
    code: 'B1-P2-A3',
    bab: 'I',
    babLabel: 'Bab I Pasal 2 Ayat 3',
    pasal: 2,
    ayat: 3,
    pasalTitle: 'Perlindungan Batasan Pribadi (Boundaries)',
    shortLabel: 'Pasal 2 Ayat 3 (5–6 Poin • Temp 14H–Perm Ban) — Harassment / Blackmail',
    summary:
      'Pelecehan berulang (harassment), penguntitan digital (cyberstalking), pemerasan (blackmail), atau membuat member merasa terancam keselamatannya.',
    pointsOptions: [5, 6],
  },
  {
    code: 'B1-P3-A1',
    bab: 'I',
    babLabel: 'Bab I Pasal 3 Ayat 1',
    pasal: 3,
    ayat: 1,
    pasalTitle: 'Topik Sensitif & Safe Space',
    shortLabel: 'Pasal 3 Ayat 1 (1 Poin • Warning) — Singgung Politik/Agama/Sensitif',
    summary:
      'Menyinggung politik praktis, perbedaan agama, atau topik sensitif (self-harm/depresi) secara tidak sengaja namun kooperatif saat diarahkan.',
    pointsOptions: [1],
  },
  {
    code: 'B1-P3-A2',
    bab: 'I',
    babLabel: 'Bab I Pasal 3 Ayat 2',
    pasal: 3,
    ayat: 2,
    pasalTitle: 'Topik Sensitif & Safe Space',
    shortLabel: 'Pasal 3 Ayat 2 (3–4 Poin • TO 24J–Kick) — Pancing SARA / Ganggu Safe Space',
    summary:
      'Sengaja memancing debat politik/agama/SARA; memakai istilah gangguan mental sebagai ejekan; menghakimi curhatan; atau mengganggu sesi safe space.',
    pointsOptions: [3, 4],
  },
  {
    code: 'B1-P4-A1',
    bab: 'I',
    babLabel: 'Bab I Pasal 4 Ayat 1',
    pasal: 4,
    ayat: 1,
    pasalTitle: 'Identitas Akun & Larangan Penyamaran',
    shortLabel: 'Pasal 4 Ayat 1 (1 Poin • Warning) — Nickname Unpingable / Kurang Pantas',
    summary:
      'Username/display name/status dengan simbol rumit (unpingable), terlalu panjang, atau kurang pantas (+ ganti nickname manual).',
    pointsOptions: [1],
    extraNote: 'Ganti Nickname Manual',
  },
  {
    code: 'B1-P4-A2',
    bab: 'I',
    babLabel: 'Bab I Pasal 4 Ayat 2',
    pasal: 4,
    ayat: 2,
    pasalTitle: 'Identitas Akun & Larangan Penyamaran',
    shortLabel: 'Pasal 4 Ayat 2 (3–4 Poin • TO 24J–Kick) — Avatar/Bio Vulgar / Hate',
    summary:
      'Avatar, banner, atau bio berunsur vulgar, hate symbol, atau promosi terselubung dan menolak mengganti setelah diperingatkan.',
    pointsOptions: [3, 4],
  },
  {
    code: 'B1-P4-A3',
    bab: 'I',
    babLabel: 'Bab I Pasal 4 Ayat 3',
    pasal: 4,
    ayat: 3,
    pasalTitle: 'Identitas Akun & Larangan Penyamaran',
    shortLabel: 'Pasal 4 Ayat 3 (6 Poin • Perm Ban) — Impersonation / Penyamaran',
    summary:
      'Menyamar (impersonation) sebagai Owner, Staff, Developer, atau member lain untuk menipu atau mencemarkan nama baik.',
    pointsOptions: [6],
  },
  {
    code: 'B1-P5-A1',
    bab: 'I',
    babLabel: 'Bab I Pasal 5 Ayat 1',
    pasal: 5,
    ayat: 1,
    pasalTitle: 'Privasi & Keamanan Data Pribadi',
    shortLabel: 'Pasal 5 Ayat 1 (4 Poin • Kick) — Bagikan Data Pribadi Sendiri di Publik',
    summary:
      'Membagikan data pribadi milik sendiri secara ceroboh di publik (nomor WA/HP, alamat lengkap, NIK, email, OTP, atau screenshot chat privat tanpa sensor).',
    pointsOptions: [4],
    extraNote: 'Hapus Pesan',
  },
  {
    code: 'B1-P5-A2',
    bab: 'I',
    babLabel: 'Bab I Pasal 5 Ayat 2',
    pasal: 5,
    ayat: 2,
    pasalTitle: 'Privasi & Keamanan Data Pribadi',
    shortLabel: 'Pasal 5 Ayat 2 (6 Poin • Perm Ban) — Doxxing Data Orang Lain',
    summary:
      'Menyebarkan data pribadi orang lain (doxxing) tanpa izin termasuk face reveal, alamat, sekolah/tempat kerja, medsos pribadi, nomor HP, atau rekaman suara privat.',
    pointsOptions: [6],
  },

  // ===================== BAB II =====================
  {
    code: 'B2-P6-A1',
    bab: 'II',
    babLabel: 'Bab II Pasal 6 Ayat 1',
    pasal: 6,
    ayat: 1,
    pasalTitle: 'Penggunaan Kanal Teks, Thread & Anti-Spam',
    shortLabel: 'Pasal 6 Ayat 1 (1 Poin • Warning) — OOT / Salah Kamar / Thread Sampah',
    summary:
      'OOT berulang di kanal khusus, salah kamar (mischannel), mengirim meme di diskusi serius, membuka Thread sampah, atau memutus alur obrolan penting.',
    pointsOptions: [1],
  },
  {
    code: 'B2-P6-A2',
    bab: 'II',
    babLabel: 'Bab II Pasal 6 Ayat 2',
    pasal: 6,
    ayat: 2,
    pasalTitle: 'Penggunaan Kanal Teks, Thread & Anti-Spam',
    shortLabel: 'Pasal 6 Ayat 2 (2–3 Poin • TO 1–24J) — Flood / Spam / Ghost Ping',
    summary:
      'Flood chat, reaction spam pada pengumuman, spam stiker/GIF, ALL CAPS terus-menerus, wall of text, spoiler palsu jebakan, atau spam mention/ghost ping.',
    pointsOptions: [2, 3],
  },
  {
    code: 'B2-P6-A3',
    bab: 'II',
    babLabel: 'Bab II Pasal 6 Ayat 3',
    pasal: 6,
    ayat: 3,
    pasalTitle: 'Penggunaan Kanal Teks, Thread & Anti-Spam',
    shortLabel: 'Pasal 6 Ayat 3 (4 Poin • Kick) — Mass Mention / @everyone @here',
    summary: 'Mass mention atau menyalahgunakan tag @everyone / @here tanpa izin Staff.',
    pointsOptions: [4],
  },
  {
    code: 'B2-P7-A1',
    bab: 'II',
    babLabel: 'Bab II Pasal 7 Ayat 1',
    pasal: 7,
    ayat: 1,
    pasalTitle: 'Etika Voice Channel & Kegiatan Komunitas',
    shortLabel: 'Pasal 7 Ayat 1 (1 Poin • Warning) — Mic Noise / AFK di VC Penuh',
    summary:
      'Mikrofon bocor bising (noise) tanpa PTT/Noise Suppression, menumpuk akun AFK di VC penuh, atau tidak sengaja memutar soundboard.',
    pointsOptions: [1],
    extraNote: 'Server Mute / Pindah AFK',
  },
  {
    code: 'B2-P7-A2',
    bab: 'II',
    babLabel: 'Bab II Pasal 7 Ayat 2',
    pasal: 7,
    ayat: 2,
    pasalTitle: 'Etika Voice Channel & Kegiatan Komunitas',
    shortLabel: 'Pasal 7 Ayat 2 (2–3 Poin • TO 1–24J) — Earrape / Ganggu Acara VC',
    summary:
      'Earrape, meniup mic, voice changer ekstrem, spam soundboard, channel hopping, screen share/kamera tidak pantas, atau merusak acara rutin.',
    pointsOptions: [2, 3],
  },
  {
    code: 'B2-P8-A1',
    bab: 'II',
    babLabel: 'Bab II Pasal 8 Ayat 1',
    pasal: 8,
    ayat: 1,
    pasalTitle: 'Penggunaan Bot & Fasilitas Server',
    shortLabel: 'Pasal 8 Ayat 1 (2 Poin • TO 1 Jam) — Command Bot di Kanal Umum',
    summary: 'Mengetik command bot di kanal umum alih-alih di #bot-commands secara berulang.',
    pointsOptions: [2],
  },
  {
    code: 'B2-P8-A2',
    bab: 'II',
    babLabel: 'Bab II Pasal 8 Ayat 2',
    pasal: 8,
    ayat: 2,
    pasalTitle: 'Penggunaan Bot & Fasilitas Server',
    shortLabel: 'Pasal 8 Ayat 2 (3–4 Poin • TO 24J–Kick) — Spam Bot / Abuse Custom Role',
    summary:
      'Spam command hingga bot lag, skip/hapus antrean lagu sembarangan, audio troll, abuse TTS, atau nama/ikon custom role menyerupai Staff / melanggar Pasal 1 & 4.',
    pointsOptions: [3, 4],
    extraNote: 'Cabut Custom Role jika terkait',
  },
  {
    code: 'B2-P8-A3',
    bab: 'II',
    babLabel: 'Bab II Pasal 8 Ayat 3',
    pasal: 8,
    ayat: 3,
    pasalTitle: 'Penggunaan Bot & Fasilitas Server',
    shortLabel: 'Pasal 8 Ayat 3 (5–6 Poin • Temp 14H–Perm Ban) — Eksploitasi Bug / Farming',
    summary: 'Mengeksploitasi bug bot/server atau farming poin/ekonomi secara curang.',
    pointsOptions: [5, 6],
  },

  // ===================== BAB III =====================
  {
    code: 'B3-P9-A1',
    bab: 'III',
    babLabel: 'Bab III Pasal 9 Ayat 1',
    pasal: 9,
    ayat: 1,
    pasalTitle: 'Tautan Server, Promosi & Transaksi Liar',
    shortLabel: 'Pasal 9 Ayat 1 (5 Poin • Temp Ban 7–14H) — Invite Liar / Poaching',
    summary:
      'Mengirim invite link server lain, promosi komunitas, ajakan pindah server (poaching), atau self-promote medsos/live terus-menerus tanpa izin.',
    pointsOptions: [5],
    extraNote: 'Hapus Pesan',
  },
  {
    code: 'B3-P9-A2',
    bab: 'III',
    babLabel: 'Bab III Pasal 9 Ayat 2',
    pasal: 9,
    ayat: 2,
    pasalTitle: 'Tautan Server, Promosi & Transaksi Liar',
    shortLabel: 'Pasal 9 Ayat 2 (6 Poin • Perm Ban) — Iklan Komersial / Joki / Paid Promote',
    summary:
      'Menyebarkan iklan komersial, jasa joki/top-up pribadi, tautan afiliasi, atau paid promote liar tanpa izin resmi.',
    pointsOptions: [6],
    extraNote: 'Hapus Pesan',
  },
  {
    code: 'B3-P10-A1',
    bab: 'III',
    babLabel: 'Bab III Pasal 10 Ayat 1',
    pasal: 10,
    ayat: 1,
    pasalTitle: 'Interaksi Pesan Pribadi / DM Abuse',
    shortLabel: 'Pasal 10 Ayat 1 (2–3 Poin • TO 1–24J) — Spam / Creepy DM',
    summary:
      'Spam DM, creepy DM, intimidasi halus, atau terus menghubungi member via DM setelah diminta berhenti (dengan bukti valid di Ticket).',
    pointsOptions: [2, 3],
  },
  {
    code: 'B3-P10-A2',
    bab: 'III',
    babLabel: 'Bab III Pasal 10 Ayat 2',
    pasal: 10,
    ayat: 2,
    pasalTitle: 'Interaksi Pesan Pribadi / DM Abuse',
    shortLabel: 'Pasal 10 Ayat 2 (5–6 Poin • Temp 14H–Perm Ban) — DM Ads / Pelecehan DM',
    summary:
      'DM advertising server lain, promosi jualan, pelecehan seksual, pengancaman, atau tautan mencurigakan via DM (akun utama maupun alt).',
    pointsOptions: [5, 6],
  },
  {
    code: 'B3-P11-A1',
    bab: 'III',
    babLabel: 'Bab III Pasal 11 Ayat 1',
    pasal: 11,
    ayat: 1,
    pasalTitle: 'Larangan Misinformasi, Fitnah & Manipulasi',
    shortLabel: 'Pasal 11 Ayat 1 (2–3 Poin • TO 1–24J) — Rumor / Gosip / Info Keliru',
    summary:
      'Menyebarkan rumor tidak berdasar, gosip internal belum terverifikasi, atau info keliru jadwal/aturan event.',
    pointsOptions: [2, 3],
  },
  {
    code: 'B3-P11-A2',
    bab: 'III',
    babLabel: 'Bab III Pasal 11 Ayat 2',
    pasal: 11,
    ayat: 2,
    pasalTitle: 'Larangan Misinformasi, Fitnah & Manipulasi',
    shortLabel: 'Pasal 11 Ayat 2 (4–5 Poin • Kick–Temp Ban 14H) — Hoaks / Fitnah / Alt Giveaway',
    summary:
      'Menyebarkan hoaks, screenshot editan palsu/out-of-context, fitnah, atau memanipulasi giveaway/voting memakai alt account.',
    pointsOptions: [4, 5],
  },
  {
    code: 'B3-P12-A1',
    bab: 'III',
    babLabel: 'Bab III Pasal 12 Ayat 1',
    pasal: 12,
    ayat: 1,
    pasalTitle: 'Konten Ilegal, Raid & Zero Tolerance',
    shortLabel: 'Pasal 12 Ayat 1 (6 Poin • Perm Ban) — NSFW / Gore / Judol / Crack / Cheat',
    summary:
      'Konten/GIF/tautan NSFW/NSFL, pornografi, seksual eksplisit, materi vulgar, gore, judi online, aplikasi bajakan (crack), atau cheat game.',
    pointsOptions: [6],
    extraNote: 'Hapus Pesan',
  },
  {
    code: 'B3-P12-A2',
    bab: 'III',
    babLabel: 'Bab III Pasal 12 Ayat 2',
    pasal: 12,
    ayat: 2,
    pasalTitle: 'Konten Ilegal, Raid & Zero Tolerance',
    shortLabel: 'Pasal 12 Ayat 2 (6 Poin • Perm Ban) — Scam / Phishing / Malware / Raid',
    summary:
      'Scam, transaksi fiktif, phishing (Nitro/Steam/QRIS palsu), malware, grabber, token logger, atau server raid.',
    pointsOptions: [6],
    extraNote: 'Hapus Pesan + Peringatan Publik',
  },

  // ===================== BAB IV =====================
  {
    code: 'B4-P13-A1',
    bab: 'IV',
    babLabel: 'Bab IV Pasal 13 Ayat 1',
    pasal: 13,
    ayat: 1,
    pasalTitle: 'Kepatuhan Staff, Ticket & Penghindaran Sanksi',
    shortLabel: 'Pasal 13 Ayat 1 (1 Poin • Warning) — Abaikan Teguran / Ticket Iseng',
    summary: 'Mengabaikan teguran ringan Moderator di chat/VC, atau membuka Ticket kosong/iseng.',
    pointsOptions: [1],
  },
  {
    code: 'B4-P13-A2',
    bab: 'IV',
    babLabel: 'Bab IV Pasal 13 Ayat 2',
    pasal: 13,
    ayat: 2,
    pasalTitle: 'Kepatuhan Staff, Ticket & Penghindaran Sanksi',
    shortLabel: 'Pasal 13 Ayat 2 (3–4 Poin • TO 24J–Kick) — Protes Publik / False Report',
    summary:
      'Membantah keputusan Staff dengan nada merendahkan, memprotes sanksi di publik alih-alih via Ticket, rule-lawyering, atau membuat false report.',
    pointsOptions: [3, 4],
  },
  {
    code: 'B4-P13-A3',
    bab: 'IV',
    babLabel: 'Bab IV Pasal 13 Ayat 3',
    pasal: 13,
    ayat: 3,
    pasalTitle: 'Kepatuhan Staff, Ticket & Penghindaran Sanksi',
    shortLabel: 'Pasal 13 Ayat 3 (5–6 Poin • Temp 14H–Perm Ban) — Hina Staff / Evasion',
    summary:
      'Menghina/mengancam Staff, membocorkan isi Ticket ke publik demi drama, atau punishment evasion (keluar-masuk server hapus mute / alt account).',
    pointsOptions: [5, 6],
  },
];

export const STAFF_INTERNAL_RULES: StaffInternalRule[] = [
  {
    code: 'B5-P14',
    title: 'Bab V Pasal 14 — Batas Wewenang Eksekusi & Keputusan Sepihak',
    summary:
      'Rapat/kebijakan sepihak tanpa persetujuan Owner & Koordinator, Kick/Ban/cabut role sesama staf secara sepihak, atau intervensi lintas divisi di publik.',
    defaultSanction: 'SP1 hingga Pencabutan Jabatan (Demotion) + Keputusan Sepihak Dibatalkan',
  },
  {
    code: 'B5-P15',
    title: 'Bab V Pasal 15 — Kerahasiaan Internal & Anti-Leak',
    summary:
      'Membocorkan screenshot ruang rapat staf, log moderasi, perdebatan internal, atau memprovokasi member/staf dengan narasi sepihak.',
    defaultSanction: 'Dismissal (Pemberhentian Tidak Hormat) & Permanent Blacklist',
  },
  {
    code: 'B5-P16',
    title: 'Bab V Pasal 16 — Pengendalian Emosi & Emotional Outburst',
    summary:
      'Meluapkan amarah, menyindir rekan kerja, memaki, atau beradu argumen dengan sesama staf di kanal publik / di hadapan member.',
    defaultSanction: 'Poin Penalti Staf (SP1 / Pembekuan Role Sementara) hingga Pemberhentian',
  },
];

export function getRuleByCode(code: string): ModRuleAyat | undefined {
  return MOD_RULES.find((r) => r.code === code);
}

export function getRulesByBab(bab: 'I' | 'II' | 'III' | 'IV'): ModRuleAyat[] {
  return MOD_RULES.filter((r) => r.bab === bab);
}

export function getStaffRuleByCode(code: string): StaffInternalRule | undefined {
  return STAFF_INTERNAL_RULES.find((r) => r.code === code);
}

export function getPointTierInfo(totalPoints: number, preferTempBanDays: 7 | 14 = 7): {
  actionType: ModActionType;
  actionLabel: string;
  categoryLabel: string;
  resetDays: number | null; // null = Permanen
  resetLabel: string;
  timeoutMs?: number;
  tempBanDays?: number;
} {
  if (totalPoints >= 6) {
    return {
      actionType: 'perm_ban',
      actionLabel: 'Permanent Ban',
      categoryLabel: 'Fatal / Zero Tolerance',
      resetDays: null,
      resetLabel: 'Permanen',
    };
  }
  if (totalPoints === 5) {
    return {
      actionType: preferTempBanDays === 14 ? 'temp_ban_14d' : 'temp_ban_7d',
      actionLabel: `Temporary Ban ${preferTempBanDays} Hari`,
      categoryLabel: 'Berat',
      resetDays: null,
      resetLabel: 'Permanen',
      tempBanDays: preferTempBanDays,
    };
  }
  if (totalPoints === 4) {
    return {
      actionType: 'kick',
      actionLabel: 'Kick',
      categoryLabel: 'Sedang–Berat',
      resetDays: null,
      resetLabel: 'Permanen',
    };
  }
  if (totalPoints === 3) {
    return {
      actionType: 'timeout_24h',
      actionLabel: 'Timeout 24 Jam',
      categoryLabel: 'Sedang',
      resetDays: 60,
      resetLabel: '60 Hari',
      timeoutMs: 24 * 60 * 60 * 1000,
    };
  }
  if (totalPoints === 2) {
    return {
      actionType: 'timeout_1h',
      actionLabel: 'Timeout 1 Jam',
      categoryLabel: 'Ringan–Sedang',
      resetDays: 30,
      resetLabel: '30 Hari',
      timeoutMs: 60 * 60 * 1000,
    };
  }
  return {
    actionType: 'warning',
    actionLabel: 'Warning',
    categoryLabel: 'Ringan',
    resetDays: 30,
    resetLabel: '30 Hari',
  };
}

export function getActionLabel(actionType: ModActionType): string {
  switch (actionType) {
    case 'warning':
      return 'Warning';
    case 'timeout_1h':
      return 'Timeout 1 Jam';
    case 'timeout_24h':
      return 'Timeout 24 Jam';
    case 'kick':
      return 'Kick';
    case 'temp_ban_7d':
      return 'Temporary Ban 7 Hari';
    case 'temp_ban_14d':
      return 'Temporary Ban 14 Hari';
    case 'perm_ban':
      return 'Permanent Ban';
  }
}

export function formatNativeReason(params: {
  pasalLabel: string;
  points: number;
  actionLabel: string;
  reason: string;
  moderatorUsername: string;
}): string {
  const full = `[${params.pasalLabel} | +${params.points} Poin — ${params.actionLabel}] ${params.reason} | Mod: @${params.moderatorUsername}`;
  return full.slice(0, 500);
}

export function formatPublicWarningText(targetDiscordId: string, pasalLabel: string): string {
  return `Halo <@${targetDiscordId}>, izin mengingatkan ya — untuk obrolan/tindakan tersebut kurang sesuai dengan ketentuan di Murphy (**${pasalLabel}**). Mohon kerja samanya untuk menjaga kenyamanan bersama ya. Apabila ada yang ingin ditanyakan, silakan hubungi tim Staff melalui Ticket. Terima kasih!`;
}

export function formatMemberDmNotice(params: {
  targetDiscordId: string;
  pasalLabel: string;
  categoryLabel: string;
  reason: string;
  pointsAdded: number;
  totalPointsAfter: number;
  actionLabel: string;
  resetLabel: string;
}): string {
  return [
    `**PEMBERITAHUAN TINDAKAN MODERASI — MURPHY OFFICIAL DISCORD SERVER**`,
    '',
    `Halo **<@${params.targetDiscordId}>**,`,
    `Kami menginformasikan bahwa akun kamu telah dikenakan tindakan penertiban berdasarkan evaluasi tim Moderator dengan rincian sebagai berikut:`,
    '',
    `• **Dasar Pelanggaran:** ${params.pasalLabel} (${params.categoryLabel})`,
    `• **Deskripsi Kejadian:** ${params.reason}`,
    `• **Penambahan Poin:** +${params.pointsAdded} Poin (Total Poin Aktif Saat Ini: **${Math.min(6, params.totalPointsAfter)}/6 Poin**)`,
    `• **Hukuman Diterapkan:** ${params.actionLabel}`,
    `• **Masa Reset Poin:** ${params.resetLabel}`,
    '',
    `Keputusan ini diambil demi menjaga kenyamanan, keamanan, dan budaya saling merangkul bagi seluruh member Murphy. Apabila kamu merasa terjadi kesalahpahaman atau ingin mengajukan keberatan/banding, silakan hubungi tim Staff secara tertib melalui kanal **Ticket** resmi.`,
    '',
    `Terima kasih atas pengertian dan kerja samanya.`,
    `— **Tim Moderator Murphy**`,
  ].join('\n');
}

export function formatAppealApprovedDm(targetDiscordId: string, pasalLabel: string): string {
  return `Halo <@${targetDiscordId}>, setelah meninjau ulang bukti dan kronologi kejadian, tim Koordinator Moderator menyetujui pengajuan banding kamu. Sanksi dan penambahan poin terkait (**${pasalLabel}**) telah kami cabut dari catatan akun kamu. Kami mohon maaf atas ketidaknyamanan yang terjadi dan selamat beraktivitas kembali di Murphy!`;
}
