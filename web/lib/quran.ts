/**
 * Recitations for Zen. Audio streams from public Quran audio libraries (nothing is bundled), with a second
 * source for each file in case the first is unreachable. Both send CORS headers, which the player needs to
 * route the audio through Web Audio for fades.
 */

export interface Surah {
  n: number;
  name: string;
  arabic: string;
  meaning: string;
  ayahs: number;
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  surahs: Surah[];
}

export interface Reciter {
  id: string;
  name: string;
  credit: string;
  sources: ((n: number) => string)[];
}

const pad = (n: number) => String(n).padStart(3, '0');

export const ALAFASY: Reciter = {
  id: 'alafasy',
  name: 'Mishary Rashid Alafasy',
  credit: 'QuranicAudio.com',
  sources: [
    (n) => `https://download.quranicaudio.com/quran/mishaari_raashid_al_3afaasee/${pad(n)}.mp3`,
    (n) => `https://cdn.mp3quran.net/audio/mishary-alafasy/r1/${pad(n)}.mp3`,
  ],
};

/** Juz 29, which opens with Surah Al-Mulk ("Tabarak"). */
export const JUZ_TABARAK: Collection = {
  id: 'tabarak',
  name: 'Juz Tabarak',
  description: 'Juz 29 · Al-Mulk to Al-Mursalat',
  surahs: [
    { n: 67, name: 'Al-Mulk', arabic: 'الملك', meaning: 'The Sovereignty', ayahs: 30 },
    { n: 68, name: 'Al-Qalam', arabic: 'القلم', meaning: 'The Pen', ayahs: 52 },
    { n: 69, name: 'Al-Haqqah', arabic: 'الحاقة', meaning: 'The Reality', ayahs: 52 },
    { n: 70, name: "Al-Ma'arij", arabic: 'المعارج', meaning: 'The Ascending Stairways', ayahs: 44 },
    { n: 71, name: 'Nuh', arabic: 'نوح', meaning: 'Noah', ayahs: 28 },
    { n: 72, name: 'Al-Jinn', arabic: 'الجن', meaning: 'The Jinn', ayahs: 28 },
    { n: 73, name: 'Al-Muzzammil', arabic: 'المزمل', meaning: 'The Enshrouded One', ayahs: 20 },
    { n: 74, name: 'Al-Muddaththir', arabic: 'المدثر', meaning: 'The Cloaked One', ayahs: 56 },
    { n: 75, name: 'Al-Qiyamah', arabic: 'القيامة', meaning: 'The Resurrection', ayahs: 40 },
    { n: 76, name: 'Al-Insan', arabic: 'الإنسان', meaning: 'Man', ayahs: 31 },
    { n: 77, name: 'Al-Mursalat', arabic: 'المرسلات', meaning: 'Those Sent Forth', ayahs: 50 },
  ],
};

export const surahInfo = (n: number) => JUZ_TABARAK.surahs.find((s) => s.n === n) ?? JUZ_TABARAK.surahs[0];
