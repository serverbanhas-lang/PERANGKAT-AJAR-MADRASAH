export type CbtQuestionType = 'pg_tunggal' | 'pg_kompleks' | 'menjodohkan' | 'benar_salah';

export interface CbtOptionItem {
  id: string;
  teks: string;
}

export interface CbtMatchingPair {
  id: string;
  kiri: string;
  kunciKanan: string;
}

export interface CbtBankSoalItem {
  nomor: number;
  tipe: CbtQuestionType;
  stimulus: string;
  pertanyaan: string;
  opsi?: CbtOptionItem[];
  kunci?: string | string[];
  pasangan?: CbtMatchingPair[];
  pilihanKanan?: CbtOptionItem[];
  pembahasan: string;
}

export interface CbtGeneratorConfig {
  namaSekolah: string;
  tahunPelajaran: string;
  semester: string;
  mapel: string;
  elemen: string;
  tingkatLabel: string;
  faseLabel: string;
  alokasiJp: string;
  judulTopik: string;
  tujuanPembelajaran: string;
  pinGuru: string;
  durasiMenit: number;
  daftarKelas: string[];
  bankSoal: CbtBankSoalItem[];
}

function escapeHtmlText(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsEmbed(data: unknown): string {
  return JSON.stringify(data, null, 2)
    .replace(/<\//g, '<\\/')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function makeSlug(text: string): string {
  const s = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return s || 'cbt_materi';
}

function summarizeTypeRanges(bankSoal: CbtBankSoalItem[]): Array<{
  tipe: CbtQuestionType;
  label: string;
  count: number;
  rangeText: string;
}> {
  const meta: Record<CbtQuestionType, string> = {
    pg_tunggal: 'PG Tunggal',
    pg_kompleks: 'PG Kompleks',
    menjodohkan: 'Menjodohkan',
    benar_salah: 'Benar/Salah',
  };
  const order: CbtQuestionType[] = ['pg_tunggal', 'pg_kompleks', 'menjodohkan', 'benar_salah'];
  const result: Array<{ tipe: CbtQuestionType; label: string; count: number; rangeText: string }> = [];

  for (const tipe of order) {
    const nums = bankSoal.filter((q) => q.tipe === tipe).map((q) => q.nomor);
    if (nums.length === 0) continue;
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const rangeText = nums.length === 1 ? `No. ${min}` : `No. ${min}–${max}`;
    result.push({
      tipe,
      label: meta[tipe],
      count: nums.length,
      rangeText,
    });
  }

  return result;
}

function sanitizeAndRepairJsonText(input: string): string {
  // Replace curly/smart double quotes only outside? Better: normalize smart quotes inside text to regular single quotes/escaped or handle cleanly
  let src = input
    .replace(/^\uFEFF/, '')
    .replace(/[\u201C\u201D]/g, "'")
    .replace(/[\u2018\u2019]/g, "'");

  // Strip JS variable declaration wrappers like `const BANK_SOAL = ` or `export default `
  src = src.replace(/^\s*(?:export\s+default\s+|(?:const|let|var)\s+[A-Za-z0-9_$]+\s*=\s*)/i, '');
  src = src.replace(/;\s*$/, '').trim();

  let out = '';
  let i = 0;
  const n = src.length;
  let expectingKey = false;
  const stack: Array<'{' | '['> = [];

  const peekNextNonWs = (from: number): { ch: string; idx: number } => {
    let k = from;
    while (k < n && /\s/.test(src[k])) k++;
    return { ch: k < n ? src[k] : '', idx: k };
  };

  while (i < n) {
    const ch = src[i];

    // Whitespace
    if (/\s/.test(ch)) {
      out += ch;
      i++;
      continue;
    }

    // JS line comments
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    // JS block comments
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    if (ch === '{') {
      stack.push('{');
      expectingKey = true;
      out += '{';
      i++;
      continue;
    }

    if (ch === '[') {
      stack.push('[');
      expectingKey = false;
      out += '[';
      i++;
      continue;
    }

    if (ch === '}' || ch === ']') {
      // Remove trailing comma before } or ]
      out = out.replace(/,\s*$/, '');
      stack.pop();
      expectingKey = false;
      out += ch;
      i++;
      continue;
    }

    if (ch === ',') {
      expectingKey = stack[stack.length - 1] === '{';
      out += ',';
      i++;
      continue;
    }

    if (ch === ':') {
      expectingKey = false;
      out += ':';
      i++;
      continue;
    }

    // Double-quoted or single-quoted string
    if (ch === '"' || ch === "'") {
      const quoteChar = ch;
      const isKeyContext = expectingKey;
      out += '"';
      i++;
      while (i < n) {
        const sc = src[i];
        if (sc === '\\') {
          const next = src[i + 1];
          if (next === undefined) {
            out += '\\\\';
            i++;
            break;
          }
          if ('"\\/bfnrt'.includes(next)) {
            out += '\\' + next;
            i += 2;
            continue;
          }
          if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
            out += src.slice(i, i + 6);
            i += 6;
            continue;
          }
          if (next === "'") {
            out += "'";
            i += 2;
            continue;
          }
          // Invalid backslash escape (e.g. \a or LaTeX \frac) -> escape the backslash
          out += '\\\\' + next;
          i += 2;
          continue;
        }

        if (sc === '\n') {
          out += '\\n';
          i++;
          continue;
        }
        if (sc === '\r') {
          out += '\\r';
          i++;
          continue;
        }
        if (sc === '\t') {
          out += '\\t';
          i++;
          continue;
        }

        if (sc === quoteChar) {
          const after = peekNextNonWs(i + 1);
          let isClosing = false;
          if (isKeyContext) {
            isClosing = after.ch === ':';
          } else {
            if (after.ch === '' || after.ch === '}' || after.ch === ']') {
              isClosing = true;
            } else if (after.ch === ',') {
              const afterComma = peekNextNonWs(after.idx + 1);
              if (
                afterComma.ch === '"' ||
                afterComma.ch === "'" ||
                afterComma.ch === '{' ||
                afterComma.ch === '[' ||
                afterComma.ch === '}' ||
                afterComma.ch === ']' ||
                afterComma.ch === '-' ||
                /[0-9]/.test(afterComma.ch) ||
                /^(?:true|false|null)\b/.test(src.slice(afterComma.idx, afterComma.idx + 6)) ||
                (stack[stack.length - 1] === '{' && /^[A-Za-z_$][A-Za-z0-9_$]*\s*:/.test(src.slice(afterComma.idx, afterComma.idx + 40)))
              ) {
                isClosing = true;
              }
            }
          }

          if (isClosing) {
            out += '"';
            i++;
            break;
          }
          // Interior unescaped quote
          out += quoteChar === '"' ? '\\"' : "'";
          i++;
          continue;
        }

        if (quoteChar === "'" && sc === '"') {
          out += '\\"';
          i++;
          continue;
        }

        out += sc;
        i++;
      }
      if (isKeyContext) expectingKey = false;
      continue;
    }

    // Unquoted object key (e.g. nomor: 1)
    if (expectingKey && /[A-Za-z_$]/.test(ch)) {
      let key = '';
      while (i < n && /[A-Za-z0-9_$]/.test(src[i])) {
        key += src[i];
        i++;
      }
      out += `"${key}"`;
      expectingKey = false;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

export function repairAndParseAiJson(raw: string): unknown {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('Teks JSON masih kosong.');
  }

  const fenceMatch = trimmed.match(/```(?:json|javascript|js)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : trimmed).trim();

  try {
    return JSON.parse(candidate);
  } catch {
    // Try extracting array or object slice first
    const objStart = candidate.indexOf('{');
    const objEnd = candidate.lastIndexOf('}');
    const arrStart = candidate.indexOf('[');
    const arrEnd = candidate.lastIndexOf(']');

    let slice = candidate;
    if (arrStart !== -1 && arrEnd > arrStart && (objStart === -1 || arrStart < objStart)) {
      slice = candidate.slice(arrStart, arrEnd + 1);
    } else if (objStart !== -1 && objEnd > objStart) {
      slice = candidate.slice(objStart, objEnd + 1);
    }

    try {
      return JSON.parse(slice);
    } catch {
      const repaired = sanitizeAndRepairJsonText(slice);
      try {
        return JSON.parse(repaired);
      } catch (innerErr) {
        const detail = innerErr instanceof Error ? innerErr.message : '';
        throw new Error(
          `Format JSON tidak dapat dibaca (${detail || 'sintaks JSON terpotong/tidak valid'}). Pastikan seluruh blok JSON tersalin utuh dan tidak menggunakan tanda kutip ganda (") tanpa backslash (\\") di dalam teks.`
        );
      }
    }
  }
}

export function parseCbtBankSoalJson(raw: string): CbtBankSoalItem[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('Teks JSON BANK_SOAL masih kosong.');
  }
  const parsed = repairAndParseAiJson(trimmed);

  const root =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  const list: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(root?.bankSoal)
      ? root.bankSoal
      : Array.isArray(root?.BANK_SOAL)
        ? root.BANK_SOAL
        : Array.isArray(root?.questions)
          ? root.questions
          : Array.isArray(root?.soal)
            ? root.soal
            : [];

  if (list.length === 0) {
    throw new Error('JSON tidak berisi daftar soal ("bankSoal" atau array soal).');
  }

  const LETTERS = ['A', 'B', 'C', 'D', 'E'];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const tipeRaw = String(item.tipe || item.type || 'pg_tunggal').toLowerCase().trim();
      const stimulus = String(item.stimulus || '').trim();
      const pertanyaan = String(item.pertanyaan || item.question || `Soal nomor ${idx + 1}`).trim();
      const pembahasan = String(
        item.pembahasan || item.explanation || item.essayRubric || 'Pembahasan merujuk pada bahan ajar.'
      ).trim();

      if (tipeRaw === 'pg_kompleks') {
        const rawOpsi = Array.isArray(item.opsi) ? item.opsi : [];
        const opsi = (rawOpsi.length >= 2 ? rawOpsi : LETTERS.map((l) => ({ id: l, teks: `Pernyataan ${l}` })))
          .slice(0, 5)
          .map((o: unknown, oi: number) => {
            const obj = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
            return {
              id: LETTERS[oi] || String(obj.id || LETTERS[oi]).toUpperCase().charAt(0),
              teks: String(obj.teks || o || `Pernyataan ${LETTERS[oi]}`).trim(),
            };
          });
        const rawKunci = Array.isArray(item.kunci)
          ? item.kunci
          : Array.isArray(item.kunciKompleks)
            ? item.kunciKompleks
            : ['A', 'B'];
        const kunci = rawKunci.map((k) => String(k).trim().toUpperCase().charAt(0)).filter(Boolean);
        return {
          nomor: idx + 1,
          tipe: 'pg_kompleks',
          stimulus,
          pertanyaan,
          opsi,
          kunci: kunci.length ? Array.from(new Set(kunci)) : ['A'],
          pembahasan,
        };
      }

      if (tipeRaw === 'menjodohkan') {
        const rawKanan = Array.isArray(item.pilihanKanan) ? item.pilihanKanan : [];
        const pilihanKanan = (rawKanan.length >= 2 ? rawKanan : ['A', 'B', 'C', 'D'].map((l) => ({ id: l, teks: `Pilihan ${l}` })))
          .map((pk: unknown, pi: number) => {
            const obj = (pk && typeof pk === 'object' ? pk : {}) as Record<string, unknown>;
            return {
              id: LETTERS[pi] || String(obj.id || 'A').toUpperCase().charAt(0),
              teks: String(obj.teks || pk || '').trim(),
            };
          });
        const rawPasangan = Array.isArray(item.pasangan) ? item.pasangan : [];
        const pasangan = (rawPasangan.length >= 2 ? rawPasangan : pilihanKanan.map((pk, pi) => ({ id: `P${pi + 1}`, kiri: `${pi + 1}. Pernyataan ${pi + 1}`, kunciKanan: pk.id })))
          .map((p: unknown, pi: number) => {
            const obj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
            return {
              id: `P${pi + 1}`,
              kiri: String(obj.kiri || `${pi + 1}. Item ${pi + 1}`).trim(),
              kunciKanan: String(obj.kunciKanan || 'A').trim().toUpperCase().charAt(0),
            };
          });
        return {
          nomor: idx + 1,
          tipe: 'menjodohkan',
          stimulus,
          pertanyaan,
          pasangan,
          pilihanKanan,
          pembahasan,
        };
      }

      if (tipeRaw === 'benar_salah') {
        const rawKunci = String(item.kunci ?? item.kunciTunggal ?? 'BENAR').trim().toUpperCase();
        return {
          nomor: idx + 1,
          tipe: 'benar_salah',
          stimulus,
          pertanyaan,
          kunci: rawKunci.includes('SALAH') ? 'SALAH' : 'BENAR',
          pembahasan,
        };
      }

      const rawOpsi = Array.isArray(item.opsi)
        ? item.opsi
        : Array.isArray(item.options)
          ? item.options
          : [];
      const opsi = (rawOpsi.length >= 2 ? rawOpsi : LETTERS.map((l) => ({ id: l, teks: `Opsi ${l}` })))
        .slice(0, 5)
        .map((o: unknown, oi: number) => {
          const obj = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
          return {
            id: LETTERS[oi] || String(obj.id || LETTERS[oi]).toUpperCase().charAt(0),
            teks: String(obj.teks || (typeof o === 'string' ? o : '') || `Pilihan ${LETTERS[oi]}`).trim(),
          };
        });
      const rawKunci =
        typeof item.correctAnswerIndex === 'number'
          ? LETTERS[item.correctAnswerIndex] || 'A'
          : String(item.kunci ?? item.kunciTunggal ?? 'A').trim().toUpperCase().charAt(0);
      return {
        nomor: idx + 1,
        tipe: 'pg_tunggal',
        stimulus,
        pertanyaan,
        opsi,
        kunci: opsi.some((o) => o.id === rawKunci) ? rawKunci : opsi[0].id,
        pembahasan,
      };
    });
}

export function buildCbtBankSoalJsonPrompt(params: {
  materiText: string;
  judul: string;
  mapel: string;
  kelas: string;
  pertemuanJp: string;
  tp: string;
  jumlahPgTunggal: number;
  jumlahPgKompleks: number;
  jumlahMenjodohkan: number;
  jumlahBenarSalah: number;
  tingkatKesulitan: string;
}): string {
  const total =
    params.jumlahPgTunggal +
    params.jumlahPgKompleks +
    params.jumlahMenjodohkan +
    params.jumlahBenarSalah;

  return `Anda adalah guru profesional Madrasah Aliyah dan penyusun soal Asesmen Formatif CBT berbasis HOTS, pemahaman mendalam, dan literasi numerasi.
Buatlah tepat ${total} soal dalam format JSON "bankSoal" berdasarkan BAHAN AJAR MENDALAM berikut.

IDENTITAS:
- Judul / Topik: ${params.judul || '-'}
- Mata Pelajaran: ${params.mapel || '-'}
- Kelas / Fase: ${params.kelas || '-'}
- Pertemuan & Alokasi JP: ${params.pertemuanJp || '-'}
- Tujuan Pembelajaran: ${params.tp || '-'}
- Tingkat Kesulitan: ${params.tingkatKesulitan}

BAHAN AJAR MENDALAM (SUMBER UTAMA):
${String(params.materiText || '').slice(0, 16000)}

KOMPOSISI WAJIB (${total} SOAL):
1. ${params.jumlahPgTunggal} soal "pg_tunggal" (5 opsi A–E, kunci string "A".."E")
2. ${params.jumlahPgKompleks} soal "pg_kompleks" (5 opsi A–E, kunci array huruf misal ["A","B","C"])
3. ${params.jumlahMenjodohkan} soal "menjodohkan" (4 pasangan P1..P4 dan 4 pilihanKanan A..D teracak)
4. ${params.jumlahBenarSalah} soal "benar_salah" (kunci "BENAR" atau "SALAH")

KELUARAN WAJIB:
Kembalikan HANYA JSON valid (tanpa komentar dan tanpa teks pengantar/penutup).
PENTING: Di dalam isi teks ("stimulus", "pertanyaan", "teks", "pembahasan"), JANGAN menulis tanda kutip ganda (") — gunakan tanda kutip tunggal (') misalnya class='arab-text' atau 'istilah' agar sintaks JSON selalu valid!
Struktur wajib:
{
  "bankSoal": [
    {
      "nomor": 1,
      "tipe": "pg_tunggal",
      "stimulus": "Stimulus kasus / ilustrasi / tabel HTML jika numerasi...",
      "pertanyaan": "Pertanyaan...",
      "opsi": [
        { "id": "A", "teks": "..." },
        { "id": "B", "teks": "..." },
        { "id": "C", "teks": "..." },
        { "id": "D", "teks": "..." },
        { "id": "E", "teks": "..." }
      ],
      "kunci": "B",
      "pembahasan": "Penjelasan lengkap..."
    },
    {
      "nomor": 2,
      "tipe": "pg_kompleks",
      "stimulus": "...",
      "pertanyaan": "... (Pilih lebih dari satu jawaban yang benar)",
      "opsi": [
        { "id": "A", "teks": "..." },
        { "id": "B", "teks": "..." },
        { "id": "C", "teks": "..." },
        { "id": "D", "teks": "..." },
        { "id": "E", "teks": "..." }
      ],
      "kunci": ["A", "C"],
      "pembahasan": "..."
    },
    {
      "nomor": 3,
      "tipe": "menjodohkan",
      "stimulus": "...",
      "pertanyaan": "Pasangkan pernyataan berikut secara tepat:",
      "pasangan": [
        { "id": "P1", "kiri": "1. ...", "kunciKanan": "C" },
        { "id": "P2", "kiri": "2. ...", "kunciKanan": "A" },
        { "id": "P3", "kiri": "3. ...", "kunciKanan": "D" },
        { "id": "P4", "kiri": "4. ...", "kunciKanan": "B" }
      ],
      "pilihanKanan": [
        { "id": "A", "teks": "..." },
        { "id": "B", "teks": "..." },
        { "id": "C", "teks": "..." },
        { "id": "D", "teks": "..." }
      ],
      "pembahasan": "..."
    },
    {
      "nomor": 4,
      "tipe": "benar_salah",
      "stimulus": "...",
      "pertanyaan": "Tentukan apakah pernyataan berikut BENAR atau SALAH: '...'",
      "kunci": "BENAR",
      "pembahasan": "..."
    }
  ]
}`;
}

export function buildCbtStandaloneHtml(config: CbtGeneratorConfig): string {
  const namaSekolah = (config.namaSekolah || 'MAS BANU HASYIM').trim() || 'MAS BANU HASYIM';
  const namaSekolahUpper = namaSekolah.toUpperCase();
  const tahunPelajaran = (config.tahunPelajaran || '2026 - 2027').trim();
  const semester = (config.semester || 'Ganjil').trim();
  const semesterUpper = semester.toUpperCase();
  const mapel = (config.mapel || 'Mata Pelajaran').trim();
  const mapelUpper = mapel.toUpperCase();
  const elemen = (config.elemen || '').trim();
  const tingkatLabel = (config.tingkatLabel || 'XI').trim();
  const faseLabel = (config.faseLabel || 'Fase F').trim();
  const alokasiJp = (config.alokasiJp || '2 JP').trim();
  const judulTopik = (config.judulTopik || 'Asesmen Formatif Berbasis Komputer').trim();
  const tujuanPembelajaran = (config.tujuanPembelajaran || '-').trim();
  const pinGuru = (config.pinGuru || '2026').trim() || '2026';
  const durasiMenit = Math.max(5, Math.min(180, Number(config.durasiMenit) || 45));
  const daftarKelas =
    Array.isArray(config.daftarKelas) && config.daftarKelas.length > 0
      ? config.daftarKelas
      : [`${tingkatLabel} - A`, `${tingkatLabel} - B`];

  const normalizedBank: CbtBankSoalItem[] = (config.bankSoal || []).map((q, idx) => ({
    ...q,
    nomor: idx + 1,
  }));
  const totalSoal = normalizedBank.length;
  const ranges = summarizeTypeRanges(normalizedBank);

  const slug = makeSlug(`${mapel}_${tingkatLabel}_${semester}_${judulTopik}`);
  const storageKeyProgres = `cbt_banuhasyim_${slug}_progres`;
  const storageKeyRekap = `cbt_banuhasyim_${slug}_rekap`;
  const csvBaseName = `Rekap_CBT_${makeSlug(mapel)}_${makeSlug(tingkatLabel)}_BanuHasyim`;

  const komposisiCardsHtml =
    ranges.length > 0
      ? ranges
          .map(
            (r) => `                <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div class="font-extrabold text-madrasah-700 text-base">${r.count} Soal</div>
                  <div class="text-[11px] font-medium text-slate-600">${escapeHtmlText(r.label)} (${escapeHtmlText(r.rangeText)})</div>
                </div>`
          )
          .join('\n')
      : `                <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200 col-span-full">
                  <div class="font-extrabold text-madrasah-700 text-base">${totalSoal} Soal</div>
                  <div class="text-[11px] font-medium text-slate-600">Evaluasi Pembelajaran</div>
                </div>`;

  const gridColsClass =
    ranges.length === 1
      ? 'grid-cols-1'
      : ranges.length === 2
        ? 'grid-cols-2'
        : ranges.length === 3
          ? 'grid-cols-1 sm:grid-cols-3'
          : 'grid-cols-2 sm:grid-cols-4';

  const mapelElemenText = elemen ? `${mapel} / ${elemen}` : mapel;
  const faseShort = faseLabel.replace(/^Fase\s+/i, '');

  const configObj = {
    PIN_GURU: pinGuru,
    DURASI_MENIT: durasiMenit,
    DAFTAR_KELAS: daftarKelas,
    STORAGE_KEY_PROGRES: storageKeyProgres,
    STORAGE_KEY_REKAP: storageKeyRekap,
    CSV_FILENAME_PREFIX: csvBaseName,
  };

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CBT ${escapeHtmlText(mapel)} ${escapeHtmlText(tingkatLabel)}/${escapeHtmlText(faseShort)} - ${escapeHtmlText(namaSekolahUpper)}</title>

  <!-- Tailwind CSS CDN -->
  <script src="https://cdn.tailwindcss.com"></script>

  <!-- FontAwesome CDN untuk Ikon -->
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css" />

  <!-- Google Fonts: Inter & Amiri (untuk teks Arab berharakat jika diperlukan) -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">

  <script>
    tailwind.config = {
      theme: {
        extend: {
          fontFamily: {
            sans: ['Inter', 'system-ui', 'sans-serif'],
            arabic: ['Amiri', 'serif'],
          },
          colors: {
            madrasah: {
              50: '#ecfdf5',
              100: '#d1fae5',
              500: '#10b981',
              600: '#059669',
              700: '#047857',
              800: '#065f46',
              900: '#064e3b',
            }
          }
        }
      }
    }
  </script>

  <style>
    body {
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      background-color: #f1f5f9;
      color: #1e293b;
    }
    .arab-text {
      font-family: 'Amiri', serif;
      direction: rtl;
      unicode-bidi: isolate;
      font-size: 1.45rem;
      line-height: 2.2;
    }
    /* Custom scrollbar */
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: #f1f5f9; }
    ::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
    ::-webkit-scrollbar-thumb:hover { background: #94a3b8; }

    /* Pengaturan Cetak Rekap Guru */
    @media print {
      body * { visibility: hidden; }
      #print-area, #print-area * { visibility: visible; }
      #print-area {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
        background: white !important;
        padding: 10px;
      }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body class="min-h-screen flex flex-col">

  <!-- ===================================================================== -->
  <!-- KONFIGURASI GURU (MUDAH DIEDIT OLEH GURU MATA PELAJARAN)              -->
  <!-- ===================================================================== -->
  <script>
    const KONFIGURASI_UJIAN = ${safeJsEmbed(configObj)};
  </script>

  <!-- PERINGATAN KOMPATIBILITAS BROWSER -->
  <noscript>
    <div class="bg-red-600 text-white p-4 text-center font-bold">
      Browser Anda menonaktifkan JavaScript. Aplikasi CBT ini memerlukan JavaScript aktif untuk berjalan.
    </div>
  </noscript>
  <div id="storage-warning" class="hidden bg-amber-600 text-white px-4 py-2 text-xs text-center font-medium">
    <i class="fa-solid fa-triangle-exclamation mr-1"></i> Penyimpanan lokal browser (LocalStorage) dibatasi atau tidak didukung. Progres ujian tidak akan tersimpan jika halaman dimuat ulang.
  </div>

  <!-- ===================================================================== -->
  <!-- A. HEADER APLIKASI                                                    -->
  <!-- ===================================================================== -->
  <header class="bg-madrasah-900 text-white shadow-md sticky top-0 z-40 no-print">
    <div class="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <!-- Identitas Madrasah & Mapel -->
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-xl bg-madrasah-700 border border-madrasah-500 flex items-center justify-center shadow-inner shrink-0">
          <i class="fa-solid fa-graduation-cap text-xl text-emerald-200"></i>
        </div>
        <div>
          <div class="flex items-center gap-2 flex-wrap">
            <h1 class="font-extrabold text-base sm:text-lg tracking-wide leading-tight">${escapeHtmlText(namaSekolahUpper)}</h1>
            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-700">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              Mode Lokal • Siap
            </span>
          </div>
          <p class="text-xs sm:text-sm text-emerald-100/90 font-medium">
            CBT ${escapeHtmlText(mapelUpper)} • KELAS ${escapeHtmlText(tingkatLabel)} / ${escapeHtmlText(faseLabel.toUpperCase())} (${escapeHtmlText(semesterUpper)} ${escapeHtmlText(tahunPelajaran)})
          </p>
        </div>
      </div>

      <!-- Tombol Dasbor Guru -->
      <div class="flex items-center gap-2">
        <button id="btn-buka-guru" type="button" class="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 active:bg-white/25 border border-white/20 text-xs sm:text-sm font-semibold transition flex items-center gap-2">
          <i class="fa-solid fa-chalkboard-user text-emerald-300"></i>
          <span>Dasbor Guru</span>
        </button>
      </div>
    </div>
  </header>

  <!-- KONTEN UTAMA -->
  <main class="flex-1 max-w-7xl w-full mx-auto px-4 py-6">

    <!-- =================================================================== -->
    <!-- B. HALAMAN LOGIN SISWA & INFORMASI UJIAN                            -->
    <!-- =================================================================== -->
    <section id="view-login" class="max-w-4xl mx-auto">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

        <!-- Kartu Identitas & Kisi-Kisi Ujian (Kiri) -->
        <div class="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div class="bg-gradient-to-r from-madrasah-800 to-madrasah-700 px-6 py-4 text-white">
            <span class="text-xs uppercase tracking-wider font-semibold text-emerald-200 block mb-1">Asesmen Formatif Berbasis Komputer</span>
            <h2 class="text-lg sm:text-xl font-bold leading-snug">${escapeHtmlText(judulTopik)}</h2>
          </div>

          <div class="p-6 space-y-5 text-sm">
            <!-- Tabel Metadata Kurikulum -->
            <div class="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
              <div>
                <span class="text-xs text-slate-500 block">Satuan Pendidikan</span>
                <span class="font-bold text-slate-800">${escapeHtmlText(namaSekolahUpper)}</span>
              </div>
              <div>
                <span class="text-xs text-slate-500 block">Tahun Pelajaran / Semester</span>
                <span class="font-bold text-slate-800">${escapeHtmlText(tahunPelajaran)} / ${escapeHtmlText(semester)}</span>
              </div>
              <div>
                <span class="text-xs text-slate-500 block">Mata Pelajaran / Elemen</span>
                <span class="font-bold text-slate-800">${escapeHtmlText(mapelElemenText)}</span>
              </div>
              <div>
                <span class="text-xs text-slate-500 block">Kelas / Fase / Alokasi</span>
                <span class="font-bold text-slate-800">${escapeHtmlText(tingkatLabel)} / ${escapeHtmlText(faseLabel)} (${escapeHtmlText(alokasiJp)})</span>
              </div>
            </div>

            <!-- Tujuan Pembelajaran -->
            <div>
              <h3 class="font-bold text-slate-800 mb-1 flex items-center gap-2">
                <i class="fa-solid fa-bullseye text-madrasah-600"></i> Tujuan Pembelajaran (TP)
              </h3>
              <p class="text-slate-600 leading-relaxed bg-emerald-50/60 border-l-4 border-madrasah-600 p-3 rounded-r-lg">
                ${escapeHtmlText(tujuanPembelajaran)}
              </p>
            </div>

            <!-- Komposisi Soal -->
            <div>
              <h3 class="font-bold text-slate-800 mb-2 flex items-center gap-2">
                <i class="fa-solid fa-list-check text-madrasah-600"></i> Komposisi ${totalSoal} Soal &amp; Ketentuan Pengerjaan
              </h3>
              <div class="grid ${gridColsClass} gap-2 text-center mb-3">
${komposisiCardsHtml}
              </div>
              <ul class="space-y-1.5 text-xs text-slate-600 list-disc pl-5">
                <li>Waktu pengerjaan adalah <strong id="label-durasi-info">${durasiMenit} menit</strong> dan berjalan otomatis setelah tombol mulai ditekan.</li>
                <li>Setiap soal wajib diklik tombol <strong>"Kunci Jawaban"</strong> untuk melihat umpan balik &amp; pembahasan. Jawaban yang sudah dikunci <strong>tidak dapat diubah</strong>.</li>
                <li>Tombol <strong>"Selesai &amp; Isi Refleksi"</strong> hanya aktif setelah seluruh ${totalSoal} nomor dikunci.</li>
              </ul>
            </div>
          </div>
        </div>

        <!-- Form Login Peserta (Kanan) -->
        <div class="lg:col-span-5 bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          <div class="flex items-center gap-2.5 mb-4 pb-3 border-b border-slate-100">
            <div class="w-9 h-9 rounded-lg bg-madrasah-100 text-madrasah-700 flex items-center justify-center">
              <i class="fa-solid fa-user-pen"></i>
            </div>
            <div>
              <h3 class="font-bold text-slate-800 text-base">Identitas Peserta Ujian</h3>
              <p class="text-xs text-slate-500">Lengkapi data diri dengan benar sebelum mulai</p>
            </div>
          </div>

          <form id="form-login" class="space-y-4" novalidate>
            <div>
              <label for="input-nama" class="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                Nama Lengkap Siswa <span class="text-red-500">*</span>
              </label>
              <input type="text" id="input-nama" placeholder="Contoh: Ahmad Zaki Mubarok" required
                class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-madrasah-500 focus:border-madrasah-500 transition" />
              <p id="err-nama" class="hidden text-xs text-red-600 mt-1 font-medium"></p>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="input-kelas" class="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  Kelas (${escapeHtmlText(faseLabel)}) <span class="text-red-500">*</span>
                </label>
                <select id="input-kelas" required
                  class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-madrasah-500 focus:border-madrasah-500 transition">
                  <option value="">-- Pilih Kelas --</option>
                </select>
                <p id="err-kelas" class="hidden text-xs text-red-600 mt-1 font-medium"></p>
              </div>

              <div>
                <label for="input-absen" class="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  Nomor Absen (1–45) <span class="text-red-500">*</span>
                </label>
                <input type="number" id="input-absen" min="1" max="45" placeholder="1 - 45" required
                  class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-madrasah-500 focus:border-madrasah-500 transition" />
                <p id="err-absen" class="hidden text-xs text-red-600 mt-1 font-medium"></p>
              </div>
            </div>

            <div class="pt-2">
              <button type="submit" class="w-full py-3 px-4 rounded-xl bg-madrasah-700 hover:bg-madrasah-800 active:scale-[0.99] text-white font-bold text-sm shadow-sm transition flex items-center justify-center gap-2">
                <span>Mulai Mengerjakan Ujian</span>
                <i class="fa-solid fa-arrow-right"></i>
              </button>
            </div>
          </form>
        </div>

      </div>
    </section>

    <!-- =================================================================== -->
    <!-- C & D. HALAMAN PENGERJAAN SOAL & PENGUNCIAN JAWABAN                 -->
    <!-- =================================================================== -->
    <section id="view-exam" class="hidden space-y-4">

      <!-- Bar Identitas Siswa & Timer -->
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-full bg-madrasah-100 text-madrasah-800 font-extrabold flex items-center justify-center text-sm shrink-0" id="exam-avatar">
            AA
          </div>
          <div>
            <div class="font-bold text-slate-800 text-sm sm:text-base" id="exam-student-name">Nama Siswa</div>
            <div class="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
              <span class="bg-slate-100 px-2 py-0.5 rounded font-semibold text-slate-700" id="exam-student-class">Kelas</span>
              <span>•</span>
              <span>No. Absen: <strong id="exam-student-absen" class="text-slate-700">0</strong></span>
              <span>•</span>
              <span class="text-madrasah-700 font-semibold">Terkunci: <span id="exam-locked-count">0</span>/${totalSoal}</span>
            </div>
          </div>
        </div>

        <!-- Timer Mundur -->
        <div class="flex items-center gap-3 ml-auto sm:ml-0">
          <div id="timer-box" class="px-4 py-2 rounded-xl bg-slate-900 text-white flex items-center gap-2.5 shadow-inner">
            <i class="fa-regular fa-clock text-emerald-400" id="timer-icon"></i>
            <div>
              <span class="text-[10px] uppercase tracking-wider text-slate-400 block leading-none">Sisa Waktu</span>
              <span id="timer-display" class="font-mono font-bold text-base sm:text-lg tracking-wider leading-tight">${String(durasiMenit).padStart(2, '0')}:00</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Area Utama: Konten Soal (Kiri) & Navigasi Nomor (Kanan) -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">

        <!-- Kartu Soal Aktif -->
        <div class="lg:col-span-8 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
          <!-- Header Soal -->
          <div class="bg-slate-50 px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <span class="px-3 py-1 rounded-lg bg-madrasah-700 text-white font-bold text-sm">
                Soal No. <span id="soal-nomor">1</span>
              </span>
              <span id="soal-tipe-badge" class="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-xs font-semibold">
                Pilihan Ganda Tunggal
              </span>
            </div>
            <div id="soal-status-badge" class="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-200 text-slate-700">
              Belum Dijawab
            </div>
          </div>

          <!-- Isi Stimulus, Pertanyaan & Opsi -->
          <div class="p-5 sm:p-6 space-y-5">
            <!-- Stimulus (Jika ada) -->
            <div id="soal-stimulus-box" class="hidden p-4 rounded-xl bg-amber-50/70 border border-amber-200/80 text-sm text-slate-700 leading-relaxed">
              <!-- Diisi JS -->
            </div>

            <!-- Teks Pertanyaan -->
            <div id="soal-pertanyaan" class="text-slate-800 font-medium text-sm sm:text-base leading-relaxed">
              <!-- Diisi JS -->
            </div>

            <!-- Area Input Jawaban Dinamis -->
            <div id="soal-opsi-container" class="space-y-2.5">
              <!-- Diisi JS sesuai tipe soal -->
            </div>

            <!-- Tombol Kunci Jawaban -->
            <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <p id="lock-hint" class="text-xs text-slate-500">
                <i class="fa-solid fa-circle-info text-slate-400 mr-1"></i> Pilih/isi jawaban lalu klik <strong>Kunci Jawaban</strong> untuk memeriksa hasil.
              </p>
              <button id="btn-kunci-jawaban" type="button" class="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-bold text-sm shadow-sm transition flex items-center gap-2 ml-auto">
                <i class="fa-solid fa-lock"></i>
                <span>Kunci Jawaban</span>
              </button>
            </div>

            <!-- Kotak Umpan Balik & Pembahasan (Muncul setelah dikunci) -->
            <div id="feedback-box" class="hidden rounded-xl p-4 border text-sm space-y-2">
              <div class="flex items-center gap-2 font-bold text-base" id="feedback-header">
                <!-- Diisi JS -->
              </div>
              <div class="text-slate-700 leading-relaxed" id="feedback-pembahasan">
                <!-- Diisi JS -->
              </div>
            </div>
          </div>

          <!-- Footer Navigasi Sebelumnya / Berikutnya -->
          <div class="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex items-center justify-between gap-3">
            <button id="btn-prev" type="button" class="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none border border-slate-300 text-slate-700 font-semibold text-xs sm:text-sm transition flex items-center gap-2">
              <i class="fa-solid fa-chevron-left"></i>
              <span>Sebelumnya</span>
            </button>

            <button id="btn-next" type="button" class="px-4 py-2 rounded-xl bg-madrasah-700 hover:bg-madrasah-800 disabled:opacity-40 disabled:pointer-events-none text-white font-semibold text-xs sm:text-sm transition flex items-center gap-2">
              <span>Berikutnya</span>
              <i class="fa-solid fa-chevron-right"></i>
            </button>
          </div>
        </div>

        <!-- Panel Navigasi Nomor & Selesai (Kanan) -->
        <div class="lg:col-span-4 space-y-4">
          <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5">
            <h3 class="font-bold text-slate-800 text-sm mb-3 flex items-center justify-between">
              <span>Navigasi Nomor Soal</span>
              <span class="text-xs font-normal text-slate-500">Total ${totalSoal} Soal</span>
            </h3>

            <!-- Grid Tombol Nomor -->
            <div id="nav-grid" class="grid grid-cols-5 gap-2 mb-4">
              <!-- Diisi JS -->
            </div>

            <!-- Legenda Warna -->
            <div class="grid grid-cols-3 gap-2 text-[11px] text-slate-600 pt-3 border-t border-slate-100">
              <div class="flex items-center gap-1.5">
                <span class="w-3.5 h-3.5 rounded bg-slate-100 border border-slate-300 inline-block"></span>
                <span>Belum diisi</span>
              </div>
              <div class="flex items-center gap-1.5">
                <span class="w-3.5 h-3.5 rounded bg-amber-100 border border-amber-400 inline-block"></span>
                <span>Terisi (Belum dikunci)</span>
              </div>
              <div class="flex items-center gap-1.5">
                <span class="w-3.5 h-3.5 rounded bg-madrasah-600 inline-block"></span>
                <span>Sudah dikunci</span>
              </div>
            </div>
          </div>

          <!-- Tombol Selesai & Isi Refleksi -->
          <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-3">
            <button id="btn-selesai-refleksi" type="button" disabled
              class="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-bold text-sm shadow-sm transition flex items-center justify-center gap-2">
              <i class="fa-solid fa-flag-checkered"></i>
              <span>Selesai &amp; Isi Refleksi</span>
            </button>
            <p id="selesai-hint" class="text-xs text-center text-slate-500">
              Kunci seluruh ${totalSoal} jawaban terlebih dahulu untuk mengaktifkan tombol ini.
            </p>
          </div>
        </div>

      </div>
    </section>

    <!-- =================================================================== -->
    <!-- E1. MODAL REFLEKSI PEMBELAJARAN                                     -->
    <!-- =================================================================== -->
    <div id="modal-refleksi" class="hidden fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl shadow-xl max-w-lg w-full overflow-hidden animate-fade-in">
        <div class="bg-madrasah-800 px-6 py-4 text-white">
          <h3 class="font-bold text-lg flex items-center gap-2">
            <i class="fa-solid fa-pen-to-square text-emerald-300"></i>
            Refleksi Akhir Pembelajaran
          </h3>
          <p id="refleksi-subtitle" class="text-xs text-emerald-100 mt-0.5">
            Isi kedua pertanyaan refleksi berikut sebelum melihat hasil akhir Anda.
          </p>
        </div>

        <form id="form-refleksi" class="p-6 space-y-4">
          <div>
            <label for="refleksi-mudah" class="block text-sm font-bold text-slate-800 mb-1.5">
              1. Materi apa yang paling mudah dipahami? <span class="text-red-500">*</span>
            </label>
            <textarea id="refleksi-mudah" rows="3" required placeholder="Tuliskan konsep atau bagian materi yang paling mudah Anda pahami..."
              class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-madrasah-500"></textarea>
          </div>

          <div>
            <label for="refleksi-sulit" class="block text-sm font-bold text-slate-800 mb-1.5">
              2. Bagian mana yang masih terasa sulit? <span class="text-red-500">*</span>
            </label>
            <textarea id="refleksi-sulit" rows="3" required placeholder="Tuliskan bagian materi atau analisis soal yang masih membingungkan..."
              class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-madrasah-500"></textarea>
          </div>

          <p id="err-refleksi" class="hidden text-xs text-red-600 font-semibold"></p>

          <div class="pt-2 flex justify-end gap-2">
            <button type="button" id="btn-batal-refleksi" class="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50">
              Kembali
            </button>
            <button type="submit" id="btn-submit-refleksi" class="px-5 py-2.5 rounded-xl bg-madrasah-700 hover:bg-madrasah-800 text-white font-bold text-sm shadow-sm flex items-center gap-2">
              <i class="fa-solid fa-paper-plane"></i>
              <span>Kirim &amp; Lihat Hasil</span>
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- =================================================================== -->
    <!-- E2. HALAMAN HASIL AKHIR SISWA                                       -->
    <!-- =================================================================== -->
    <section id="view-result" class="hidden max-w-4xl mx-auto space-y-6">
      <!-- Kartu Skor Utama -->
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div class="bg-gradient-to-r from-madrasah-900 to-madrasah-700 p-6 text-white text-center">
          <span class="inline-block px-3 py-1 rounded-full bg-white/15 text-xs font-semibold tracking-wider uppercase mb-2">
            Laporan Hasil Evaluasi Formatif
          </span>
          <h2 class="text-xl sm:text-2xl font-extrabold" id="res-nama">Nama Siswa</h2>
          <p class="text-sm text-emerald-100 mt-1" id="res-meta">Kelas • No. Absen</p>
        </div>

        <div class="p-6">
          <!-- Ringkasan Angka -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center mb-6">
            <div class="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
              <span class="text-xs font-bold text-emerald-700 uppercase block">Nilai Akhir</span>
              <span class="text-3xl sm:text-4xl font-black text-emerald-800 mt-1 block" id="res-nilai">0</span>
              <span class="text-[11px] text-emerald-600">Skala 0 – 100</span>
            </div>
            <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <span class="text-xs font-bold text-slate-500 uppercase block">Skor Mentah</span>
              <span class="text-2xl sm:text-3xl font-extrabold text-slate-800 mt-1 block"><span id="res-benar">0</span>/${totalSoal}</span>
              <span class="text-[11px] text-slate-500">Nomor Tepat</span>
            </div>
            <div class="p-4 rounded-2xl bg-green-50/60 border border-green-200">
              <span class="text-xs font-bold text-green-700 uppercase block">Jawaban Benar</span>
              <span class="text-2xl sm:text-3xl font-extrabold text-green-700 mt-1 block" id="res-jumlah-benar">0</span>
              <span class="text-[11px] text-green-600">Soal</span>
            </div>
            <div class="p-4 rounded-2xl bg-red-50/60 border border-red-200">
              <span class="text-xs font-bold text-red-700 uppercase block">Jawaban Salah</span>
              <span class="text-2xl sm:text-3xl font-extrabold text-red-700 mt-1 block" id="res-jumlah-salah">0</span>
              <span class="text-[11px] text-red-600">Soal</span>
            </div>
          </div>

          <!-- Tampilan Refleksi Siswa -->
          <div class="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3 mb-6">
            <h3 class="font-bold text-slate-800 text-sm flex items-center gap-2">
              <i class="fa-solid fa-comment-dots text-madrasah-600"></i> Catatan Refleksi Peserta Didik
            </h3>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div class="bg-white p-3 rounded-lg border border-slate-200">
                <span class="font-bold text-slate-700 block mb-1">Materi yang paling mudah dipahami:</span>
                <p id="res-refleksi-mudah" class="text-slate-600 italic">-</p>
              </div>
              <div class="bg-white p-3 rounded-lg border border-slate-200">
                <span class="font-bold text-slate-700 block mb-1">Bagian yang masih terasa sulit:</span>
                <p id="res-refleksi-sulit" class="text-slate-600 italic">-</p>
              </div>
            </div>
          </div>

          <!-- Rincian Per Nomor -->
          <div>
            <h3 class="font-bold text-slate-800 text-sm mb-3 flex items-center gap-2">
              <i class="fa-solid fa-table-list text-madrasah-600"></i> Rincian Hasil &amp; Kunci Pembahasan (Nomor 1–${totalSoal})
            </h3>
            <div class="overflow-x-auto border border-slate-200 rounded-xl">
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-100 text-slate-700 font-bold uppercase border-b border-slate-200">
                  <tr>
                    <th class="py-2.5 px-3 w-12 text-center">No</th>
                    <th class="py-2.5 px-3 w-36">Tipe Soal</th>
                    <th class="py-2.5 px-3">Jawaban Anda</th>
                    <th class="py-2.5 px-3">Kunci Jawaban</th>
                    <th class="py-2.5 px-3 w-24 text-center">Status</th>
                  </tr>
                </thead>
                <tbody id="res-detail-tbody" class="divide-y divide-slate-200">
                  <!-- Diisi JS -->
                </tbody>
              </table>
            </div>
          </div>

          <div class="mt-6 pt-4 border-t border-slate-200 flex justify-between items-center flex-wrap gap-3">
            <span class="text-xs text-slate-500">
              <i class="fa-solid fa-circle-check text-emerald-600 mr-1"></i> Hasil Anda telah tersimpan di rekap lokal perangkat ini.
            </span>
            <button id="btn-kembali-awal" type="button" class="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs sm:text-sm transition">
              Kembali ke Halaman Awal
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- F. MODAL PIN & DASBOR GURU                                          -->
    <!-- =================================================================== -->
    <!-- Modal Input PIN Guru -->
    <div id="modal-pin-guru" class="hidden fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 no-print">
      <div class="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6 space-y-4">
        <div class="text-center">
          <div class="w-12 h-12 rounded-full bg-madrasah-100 text-madrasah-700 flex items-center justify-center mx-auto mb-2 text-lg">
            <i class="fa-solid fa-shield-halved"></i>
          </div>
          <h3 class="font-bold text-slate-800 text-base">Akses Dasbor Guru</h3>
          <p class="text-xs text-slate-500 mt-1">Masukkan PIN Guru untuk membuka rekap nilai dan analisis refleksi siswa.</p>
        </div>

        <form id="form-pin-guru" class="space-y-3">
          <input type="password" id="input-pin-guru" placeholder="Masukkan PIN..." autocomplete="off"
            class="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-center font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-madrasah-500" />
          <p id="err-pin-guru" class="hidden text-xs text-red-600 text-center font-semibold"></p>
          <div class="flex gap-2 pt-1">
            <button type="button" id="btn-tutup-pin" class="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-50">
              Batal
            </button>
            <button type="submit" class="flex-1 py-2.5 rounded-xl bg-madrasah-700 hover:bg-madrasah-800 text-white font-bold text-xs">
              Masuk Dasbor
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Halaman Dasbor Guru -->
    <section id="view-teacher" class="hidden space-y-5">
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 sm:p-6">
        <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 no-print">
          <div>
            <h2 class="text-lg sm:text-xl font-extrabold text-slate-800 flex items-center gap-2">
              <i class="fa-solid fa-chart-column text-madrasah-700"></i>
              Dasbor Guru • Rekap Hasil CBT ${escapeHtmlText(mapel)}
            </h2>
            <p class="text-xs text-slate-500 mt-0.5">${escapeHtmlText(namaSekolahUpper)} • Kelas ${escapeHtmlText(tingkatLabel)} / ${escapeHtmlText(faseLabel)} • Tahun Pelajaran ${escapeHtmlText(tahunPelajaran)}</p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button id="btn-export-csv" type="button" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition">
              <i class="fa-solid fa-file-excel"></i>
              <span>Ekspor CSV (Excel)</span>
            </button>
            <button id="btn-print-rekap" type="button" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition">
              <i class="fa-solid fa-print"></i>
              <span>Cetak Rekap</span>
            </button>
            <button id="btn-hapus-semua" type="button" class="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition">
              <i class="fa-solid fa-trash-can"></i>
              <span>Hapus Data</span>
            </button>
            <button id="btn-keluar-guru" type="button" class="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold text-xs transition">
              Tutup Dasbor
            </button>
          </div>
        </div>

        <!-- Filter & Pencarian -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 my-4 no-print">
          <div class="sm:col-span-2 relative">
            <i class="fa-solid fa-magnifying-glass absolute left-3.5 top-3 text-slate-400 text-xs"></i>
            <input type="text" id="filter-search" placeholder="Cari nama siswa atau kata kunci refleksi..."
              class="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-madrasah-500" />
          </div>
          <div>
            <select id="filter-kelas" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-madrasah-500">
              <option value="ALL">Semua Kelas ${escapeHtmlText(tingkatLabel)}</option>
            </select>
          </div>
        </div>

        <!-- Area Cetak Rekap -->
        <div id="print-area">
          <div class="hidden print:block mb-4 border-b-2 border-slate-800 pb-2">
            <h2 class="text-lg font-bold">REKAPITULASI HASIL ASESMEN FORMATIF (CBT)</h2>
            <p class="text-xs">${escapeHtmlText(namaSekolahUpper)} • Mata Pelajaran: ${escapeHtmlText(mapel)} (${escapeHtmlText(tingkatLabel)} / ${escapeHtmlText(faseLabel)}) • TP ${escapeHtmlText(tahunPelajaran)}</p>
          </div>

          <!-- Ringkasan Statistik Kelas -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-center">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-[11px] text-slate-500 block">Total Peserta</span>
              <span id="stat-total" class="font-extrabold text-lg text-slate-800">0</span>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-[11px] text-slate-500 block">Rata-Rata Nilai</span>
              <span id="stat-avg" class="font-extrabold text-lg text-madrasah-700">0</span>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-[11px] text-slate-500 block">Nilai Tertinggi</span>
              <span id="stat-max" class="font-extrabold text-lg text-emerald-600">0</span>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-[11px] text-slate-500 block">Nilai Terendah</span>
              <span id="stat-min" class="font-extrabold text-lg text-amber-600">0</span>
            </div>
          </div>

          <!-- Tabel Rekap Siswa -->
          <div class="overflow-x-auto border border-slate-200 rounded-xl">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-100 text-slate-700 font-bold uppercase border-b border-slate-200">
                <tr>
                  <th class="py-3 px-3 w-10 text-center">No</th>
                  <th class="py-3 px-3">Nama Lengkap</th>
                  <th class="py-3 px-3 w-20">Kelas</th>
                  <th class="py-3 px-3 w-16 text-center">Absen</th>
                  <th class="py-3 px-3 w-28">Durasi / Waktu</th>
                  <th class="py-3 px-3 w-20 text-center">B / S</th>
                  <th class="py-3 px-3 w-20 text-center">Nilai</th>
                  <th class="py-3 px-3">Refleksi (Mudah &amp; Sulit)</th>
                </tr>
              </thead>
              <tbody id="teacher-tbody" class="divide-y divide-slate-200">
                <!-- Diisi JS -->
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>

  </main>

  <!-- FOOTER -->
  <footer class="bg-white border-t border-slate-200 py-4 text-center text-xs text-slate-500 no-print">
    <p>Sistem Evaluasi Formatif Lokal • <strong>${escapeHtmlText(namaSekolahUpper)}</strong> • ${escapeHtmlText(mapel)} Kelas ${escapeHtmlText(tingkatLabel)} / ${escapeHtmlText(faseLabel)} (${escapeHtmlText(tahunPelajaran)})</p>
  </footer>

  <!-- ===================================================================== -->
  <!-- BANK SOAL                                                             -->
  <!-- ===================================================================== -->
  <script>
    const BANK_SOAL = ${safeJsEmbed(normalizedBank)};
  </script>

  <!-- ===================================================================== -->
  <!-- LOGIKA UTAMA APLIKASI CBT                                             -->
  <!-- ===================================================================== -->
  <script>
    (function () {
      "use strict";

      let state = {
        view: "login",
        student: { nama: "", kelas: "", absen: "" },
        currentIndex: 0,
        answers: {},
        locked: {},
        timeLeft: KONFIGURASI_UJIAN.DURASI_MENIT * 60,
        startTime: null,
        submitted: false,
        refleksi: { mudah: "", sulit: "" }
      };

      let timerInterval = null;
      let storageAvailable = true;

      function checkStorage() {
        try {
          const testKey = "__test_storage__";
          localStorage.setItem(testKey, "1");
          localStorage.removeItem(testKey);
          return true;
        } catch (e) {
          return false;
        }
      }

      const $ = (id) => document.getElementById(id);

      function init() {
        storageAvailable = checkStorage();
        if (!storageAvailable) {
          $("storage-warning").classList.remove("hidden");
        }

        $("label-durasi-info").textContent = \`\${KONFIGURASI_UJIAN.DURASI_MENIT} menit\`;

        const selectKelas = $("input-kelas");
        const filterKelas = $("filter-kelas");
        KONFIGURASI_UJIAN.DAFTAR_KELAS.forEach((kls) => {
          const opt1 = document.createElement("option");
          opt1.value = kls;
          opt1.textContent = kls;
          selectKelas.appendChild(opt1);

          const opt2 = document.createElement("option");
          opt2.value = kls;
          opt2.textContent = kls;
          filterKelas.appendChild(opt2);
        });

        if (storageAvailable) {
          const savedProgres = localStorage.getItem(KONFIGURASI_UJIAN.STORAGE_KEY_PROGRES);
          if (savedProgres) {
            try {
              const parsed = JSON.parse(savedProgres);
              if (parsed && parsed.student && parsed.student.nama && !parsed.submitted && parsed.timeLeft > 0) {
                state = parsed;
                mulaiSesiUjian(true);
                return;
              }
            } catch (e) {
              localStorage.removeItem(KONFIGURASI_UJIAN.STORAGE_KEY_PROGRES);
            }
          }
        }

        bindEvents();
      }

      function saveProgress() {
        if (!storageAvailable) return;
        try {
          localStorage.setItem(KONFIGURASI_UJIAN.STORAGE_KEY_PROGRES, JSON.stringify(state));
        } catch (e) {
          // ignore quota error
        }
      }

      function clearProgress() {
        if (!storageAvailable) return;
        localStorage.removeItem(KONFIGURASI_UJIAN.STORAGE_KEY_PROGRES);
      }

      function switchView(viewName) {
        state.view = viewName;
        ["view-login", "view-exam", "view-result", "view-teacher"].forEach((id) => {
          $(id).classList.add("hidden");
        });
        $(\`view-\${viewName}\`).classList.remove("hidden");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }

      function handleLoginSubmit(e) {
        e.preventDefault();
        if (!Array.isArray(BANK_SOAL) || BANK_SOAL.length === 0) {
          alert("Bank soal masih kosong.");
          return;
        }
        const nama = $("input-nama").value.trim();
        const kelas = $("input-kelas").value;
        const absenRaw = $("input-absen").value.trim();
        const absenNum = parseInt(absenRaw, 10);

        let valid = true;

        ["err-nama", "err-kelas", "err-absen"].forEach((id) => $(id).classList.add("hidden"));

        if (nama.length < 3) {
          $("err-nama").textContent = "Nama lengkap wajib diisi minimal 3 karakter.";
          $("err-nama").classList.remove("hidden");
          valid = false;
        }

        if (!kelas) {
          $("err-kelas").textContent = "Silakan pilih kelas Anda.";
          $("err-kelas").classList.remove("hidden");
          valid = false;
        }

        if (!absenRaw || isNaN(absenNum) || absenNum < 1 || absenNum > 45 || String(absenNum) !== absenRaw) {
          $("err-absen").textContent = "Nomor absen harus berupa angka bulat antara 1 sampai 45.";
          $("err-absen").classList.remove("hidden");
          valid = false;
        }

        if (!valid) return;

        state = {
          view: "exam",
          student: { nama, kelas, absen: absenNum },
          currentIndex: 0,
          answers: {},
          locked: {},
          timeLeft: KONFIGURASI_UJIAN.DURASI_MENIT * 60,
          startTime: Date.now(),
          submitted: false,
          refleksi: { mudah: "", sulit: "" }
        };

        saveProgress();
        mulaiSesiUjian(false);
      }

      function mulaiSesiUjian() {
        bindEvents();
        switchView("exam");

        const initials = state.student.nama
          .split(" ")
          .slice(0, 2)
          .map((n) => (n[0] ? n[0].toUpperCase() : ""))
          .join("");
        $("exam-avatar").textContent = initials || "AA";
        $("exam-student-name").textContent = state.student.nama;
        $("exam-student-class").textContent = \`Kelas \${state.student.kelas}\`;
        $("exam-student-absen").textContent = state.student.absen;

        renderNavGrid();
        renderQuestion(state.currentIndex);
        updateLockedCounter();
        startTimer();
      }

      function startTimer() {
        if (timerInterval) clearInterval(timerInterval);
        updateTimerDisplay();

        timerInterval = setInterval(() => {
          if (state.submitted) {
            clearInterval(timerInterval);
            return;
          }

          state.timeLeft -= 1;
          updateTimerDisplay();
          saveProgress();

          if (state.timeLeft <= 0) {
            clearInterval(timerInterval);
            handleTimeUp();
          }
        }, 1000);
      }

      function updateTimerDisplay() {
        const sec = Math.max(0, state.timeLeft);
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        $("timer-display").textContent = \`\${String(m).padStart(2, "0")}:\${String(s).padStart(2, "0")}\`;

        const timerBox = $("timer-box");
        const timerIcon = $("timer-icon");
        if (sec <= 300) {
          timerBox.classList.remove("bg-slate-900");
          timerBox.classList.add("bg-red-700");
          timerIcon.classList.remove("text-emerald-400");
          timerIcon.classList.add("text-amber-200", "animate-bounce");
        } else {
          timerBox.classList.add("bg-slate-900");
          timerBox.classList.remove("bg-red-700");
          timerIcon.classList.add("text-emerald-400");
          timerIcon.classList.remove("text-amber-200", "animate-bounce");
        }
      }

      function handleTimeUp() {
        BANK_SOAL.forEach((soal) => {
          if (!state.locked[soal.nomor]) {
            state.locked[soal.nomor] = true;
          }
        });
        saveProgress();
        renderNavGrid();
        renderQuestion(state.currentIndex);
        updateLockedCounter();

        $("refleksi-subtitle").textContent = "Waktu pengerjaan telah habis! Seluruh jawaban telah dikunci otomatis. Silakan isi refleksi berikut untuk melihat hasil akhir.";
        $("btn-batal-refleksi").classList.add("hidden");
        $("modal-refleksi").classList.remove("hidden");
      }

      function renderNavGrid() {
        const grid = $("nav-grid");
        grid.innerHTML = "";

        BANK_SOAL.forEach((soal, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = soal.nomor;

          const isCurrent = idx === state.currentIndex;
          const isLocked = !!state.locked[soal.nomor];
          const hasAns = hasAnswer(soal);

          let baseClass = "h-9 rounded-lg font-bold text-xs transition flex items-center justify-center border ";
          if (isLocked) {
            baseClass += "bg-madrasah-600 text-white border-madrasah-700 ";
          } else if (hasAns) {
            baseClass += "bg-amber-100 text-amber-900 border-amber-400 ";
          } else {
            baseClass += "bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200 ";
          }

          if (isCurrent) {
            baseClass += "ring-2 ring-offset-1 ring-slate-900 ";
          }

          btn.className = baseClass;
          btn.addEventListener("click", () => {
            state.currentIndex = idx;
            saveProgress();
            renderNavGrid();
            renderQuestion(idx);
          });

          grid.appendChild(btn);
        });
      }

      function hasAnswer(soal) {
        const ans = state.answers[soal.nomor];
        if (soal.tipe === "pg_tunggal" || soal.tipe === "benar_salah") {
          return typeof ans === "string" && ans.length > 0;
        }
        if (soal.tipe === "pg_kompleks") {
          return Array.isArray(ans) && ans.length > 0;
        }
        if (soal.tipe === "menjodohkan") {
          if (!ans || typeof ans !== "object") return false;
          return soal.pasangan.every((p) => ans[p.id] && ans[p.id].length > 0);
        }
        return false;
      }

      function evaluateQuestion(soal) {
        const ans = state.answers[soal.nomor];
        if (!ans) return false;

        if (soal.tipe === "pg_tunggal" || soal.tipe === "benar_salah") {
          return ans === soal.kunci;
        }

        if (soal.tipe === "pg_kompleks") {
          if (!Array.isArray(ans) || !Array.isArray(soal.kunci)) return false;
          if (ans.length !== soal.kunci.length) return false;
          const sortedAns = [...ans].sort();
          const sortedKunci = [...soal.kunci].sort();
          return sortedAns.every((val, i) => val === sortedKunci[i]);
        }

        if (soal.tipe === "menjodohkan") {
          if (typeof ans !== "object") return false;
          return soal.pasangan.every((p) => ans[p.id] === p.kunciKanan);
        }

        return false;
      }

      function renderQuestion(index) {
        const soal = BANK_SOAL[index];
        if (!soal) return;
        const isLocked = !!state.locked[soal.nomor];

        $("soal-nomor").textContent = soal.nomor;

        const tipeLabels = {
          pg_tunggal: "Pilihan Ganda Tunggal (Pilih 1)",
          pg_kompleks: "Pilihan Ganda Kompleks (Pilih > 1)",
          menjodohkan: "Menjodohkan Pasangan",
          benar_salah: "Benar / Salah"
        };
        $("soal-tipe-badge").textContent = tipeLabels[soal.tipe] || soal.tipe;

        const statusBadge = $("soal-status-badge");
        if (isLocked) {
          statusBadge.textContent = "Sudah Dikunci";
          statusBadge.className = "text-xs font-bold px-2.5 py-1 rounded-full bg-madrasah-100 text-madrasah-800 border border-madrasah-300";
        } else if (hasAnswer(soal)) {
          statusBadge.textContent = "Terisi (Belum Dikunci)";
          statusBadge.className = "text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300";
        } else {
          statusBadge.textContent = "Belum Dijawab";
          statusBadge.className = "text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-200 text-slate-700";
        }

        const stimBox = $("soal-stimulus-box");
        if (soal.stimulus) {
          stimBox.innerHTML = soal.stimulus.replace(/\\n/g, "<br>");
          stimBox.classList.remove("hidden");
        } else {
          stimBox.classList.add("hidden");
        }

        $("soal-pertanyaan").innerHTML = soal.pertanyaan.replace(/\\n/g, "<br>");

        const container = $("soal-opsi-container");
        container.innerHTML = "";

        if (soal.tipe === "pg_tunggal") {
          renderOpsiPgTunggal(soal, container, isLocked);
        } else if (soal.tipe === "pg_kompleks") {
          renderOpsiPgKompleks(soal, container, isLocked);
        } else if (soal.tipe === "menjodohkan") {
          renderOpsiMenjodohkan(soal, container, isLocked);
        } else if (soal.tipe === "benar_salah") {
          renderOpsiBenarSalah(soal, container, isLocked);
        }

        const btnLock = $("btn-kunci-jawaban");
        if (isLocked) {
          btnLock.disabled = true;
          btnLock.innerHTML = '<i class="fa-solid fa-lock"></i><span>Jawaban Terkunci</span>';
          $("lock-hint").innerHTML = '<i class="fa-solid fa-shield-check text-madrasah-600 mr-1"></i> Jawaban telah dikunci dan tidak dapat diubah.';
        } else {
          btnLock.disabled = !hasAnswer(soal);
          btnLock.innerHTML = '<i class="fa-solid fa-lock"></i><span>Kunci Jawaban</span>';
          $("lock-hint").innerHTML = '<i class="fa-solid fa-circle-info text-slate-400 mr-1"></i> Pilih/isi jawaban lalu klik <strong>Kunci Jawaban</strong> untuk melihat pembahasan.';
        }

        const fbBox = $("feedback-box");
        if (isLocked) {
          const isCorrect = evaluateQuestion(soal);
          fbBox.classList.remove("hidden");
          if (isCorrect) {
            fbBox.className = "rounded-xl p-4 border border-emerald-300 bg-emerald-50 text-sm space-y-2";
            $("feedback-header").className = "flex items-center gap-2 font-bold text-base text-emerald-800";
            $("feedback-header").innerHTML = '<i class="fa-solid fa-circle-check text-emerald-600 text-lg"></i><span>Jawaban Anda Benar!</span>';
          } else {
            fbBox.className = "rounded-xl p-4 border border-red-300 bg-red-50 text-sm space-y-2";
            $("feedback-header").className = "flex items-center gap-2 font-bold text-base text-red-800";
            $("feedback-header").innerHTML = \`<i class="fa-solid fa-circle-xmark text-red-600 text-lg"></i><span>Jawaban Kurang Tepat (Kunci: \${formatKunciText(soal)})</span>\`;
          }
          $("feedback-pembahasan").innerHTML = \`<strong>Pembahasan:</strong> \${soal.pembahasan}\`;
        } else {
          fbBox.classList.add("hidden");
        }

        $("btn-prev").disabled = index === 0;
        $("btn-next").disabled = index === BANK_SOAL.length - 1;
      }

      function renderOpsiPgTunggal(soal, container, isLocked) {
        const currentAns = state.answers[soal.nomor] || "";
        (soal.opsi || []).forEach((opt) => {
          const isSelected = currentAns === opt.id;
          const label = document.createElement("label");
          let style = "flex items-start gap-3 p-3.5 rounded-xl border text-sm transition cursor-pointer ";
          if (isLocked) {
            style += "cursor-not-allowed ";
            if (opt.id === soal.kunci) {
              style += "bg-emerald-50 border-emerald-500 text-emerald-950 font-medium ";
            } else if (isSelected && opt.id !== soal.kunci) {
              style += "bg-red-50 border-red-400 text-red-950 ";
            } else {
              style += "bg-slate-50 border-slate-200 text-slate-500 ";
            }
          } else {
            if (isSelected) {
              style += "bg-madrasah-50 border-madrasah-600 text-slate-900 font-medium ring-1 ring-madrasah-600 ";
            } else {
              style += "bg-white border-slate-200 hover:bg-slate-50 text-slate-700 ";
            }
          }
          label.className = style;

          const radio = document.createElement("input");
          radio.type = "radio";
          radio.name = \`soal_\${soal.nomor}\`;
          radio.value = opt.id;
          radio.checked = isSelected;
          radio.disabled = isLocked;
          radio.className = "mt-1 accent-madrasah-700";

          radio.addEventListener("change", () => {
            if (isLocked) return;
            state.answers[soal.nomor] = opt.id;
            saveProgress();
            renderNavGrid();
            renderQuestion(state.currentIndex);
          });

          const badge = document.createElement("span");
          badge.className = \`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0 \${isSelected ? "bg-madrasah-700 text-white" : "bg-slate-100 text-slate-700"}\`;
          badge.textContent = opt.id;

          const textSpan = document.createElement("span");
          textSpan.className = "leading-relaxed";
          textSpan.innerHTML = opt.teks;

          label.appendChild(radio);
          label.appendChild(badge);
          label.appendChild(textSpan);
          container.appendChild(label);
        });
      }

      function renderOpsiPgKompleks(soal, container, isLocked) {
        const info = document.createElement("p");
        info.className = "text-xs font-semibold text-blue-700 bg-blue-50 px-3 py-2 rounded-lg border border-blue-200";
        info.innerHTML = '<i class="fa-solid fa-square-check mr-1"></i> Centang <strong>semua</strong> pernyataan yang benar (jawaban benar apabila seluruh pilihan tepat).';
        container.appendChild(info);

        const currentAns = Array.isArray(state.answers[soal.nomor]) ? state.answers[soal.nomor] : [];
        const kunciList = Array.isArray(soal.kunci) ? soal.kunci : [];

        (soal.opsi || []).forEach((opt) => {
          const isChecked = currentAns.includes(opt.id);
          const isKey = kunciList.includes(opt.id);

          const label = document.createElement("label");
          let style = "flex items-start gap-3 p-3.5 rounded-xl border text-sm transition cursor-pointer ";
          if (isLocked) {
            style += "cursor-not-allowed ";
            if (isKey) {
              style += "bg-emerald-50 border-emerald-500 text-emerald-950 font-medium ";
            } else if (isChecked && !isKey) {
              style += "bg-red-50 border-red-400 text-red-950 ";
            } else {
              style += "bg-slate-50 border-slate-200 text-slate-500 ";
            }
          } else {
            if (isChecked) {
              style += "bg-madrasah-50 border-madrasah-600 text-slate-900 font-medium ring-1 ring-madrasah-600 ";
            } else {
              style += "bg-white border-slate-200 hover:bg-slate-50 text-slate-700 ";
            }
          }
          label.className = style;

          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.value = opt.id;
          checkbox.checked = isChecked;
          checkbox.disabled = isLocked;
          checkbox.className = "mt-1 w-4 h-4 accent-madrasah-700 rounded";

          checkbox.addEventListener("change", () => {
            if (isLocked) return;
            let updated = Array.isArray(state.answers[soal.nomor]) ? [...state.answers[soal.nomor]] : [];
            if (checkbox.checked) {
              if (!updated.includes(opt.id)) updated.push(opt.id);
            } else {
              updated = updated.filter((item) => item !== opt.id);
            }
            state.answers[soal.nomor] = updated;
            saveProgress();
            renderNavGrid();
            renderQuestion(state.currentIndex);
          });

          const badge = document.createElement("span");
          badge.className = \`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0 \${isChecked ? "bg-madrasah-700 text-white" : "bg-slate-100 text-slate-700"}\`;
          badge.textContent = opt.id;

          const textSpan = document.createElement("span");
          textSpan.className = "leading-relaxed";
          textSpan.innerHTML = opt.teks;

          label.appendChild(checkbox);
          label.appendChild(badge);
          label.appendChild(textSpan);
          container.appendChild(label);
        });
      }

      function renderOpsiMenjodohkan(soal, container, isLocked) {
        const info = document.createElement("p");
        info.className = "text-xs font-semibold text-blue-700 bg-blue-50 px-3 py-2 rounded-lg border border-blue-200";
        info.innerHTML = '<i class="fa-solid fa-arrows-left-right mr-1"></i> Pilih pasangan yang paling tepat pada menu dropdown di sebelah kanan setiap pernyataan.';
        container.appendChild(info);

        const currentAns = state.answers[soal.nomor] || {};

        const listDiv = document.createElement("div");
        listDiv.className = "space-y-3";

        (soal.pasangan || []).forEach((item) => {
          const row = document.createElement("div");
          const selectedVal = currentAns[item.id] || "";
          const isPairCorrect = selectedVal === item.kunciKanan;

          let rowStyle = "p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm ";
          if (isLocked) {
            rowStyle += isPairCorrect ? "bg-emerald-50 border-emerald-400 " : "bg-red-50 border-red-300 ";
          } else {
            rowStyle += selectedVal ? "bg-madrasah-50/40 border-madrasah-400 " : "bg-white border-slate-200 ";
          }
          row.className = rowStyle;

          const leftText = document.createElement("div");
          leftText.className = "font-medium text-slate-800 sm:w-1/2";
          leftText.textContent = item.kiri;

          const rightBox = document.createElement("div");
          rightBox.className = "sm:w-1/2";

          const select = document.createElement("select");
          select.disabled = isLocked;
          select.className = "w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-madrasah-500 disabled:bg-slate-100";

          const defaultOpt = document.createElement("option");
          defaultOpt.value = "";
          defaultOpt.textContent = "-- Pilih Pasangan --";
          select.appendChild(defaultOpt);

          (soal.pilihanKanan || []).forEach((pk) => {
            const opt = document.createElement("option");
            opt.value = pk.id;
            opt.textContent = \`\${pk.id}. \${pk.teks}\`;
            if (selectedVal === pk.id) opt.selected = true;
            select.appendChild(opt);
          });

          select.addEventListener("change", () => {
            if (isLocked) return;
            if (!state.answers[soal.nomor]) state.answers[soal.nomor] = {};
            state.answers[soal.nomor][item.id] = select.value;
            saveProgress();
            renderNavGrid();
            renderQuestion(state.currentIndex);
          });

          rightBox.appendChild(select);
          row.appendChild(leftText);
          row.appendChild(rightBox);
          listDiv.appendChild(row);
        });

        container.appendChild(listDiv);
      }

      function renderOpsiBenarSalah(soal, container, isLocked) {
        const currentAns = state.answers[soal.nomor] || "";
        const choices = [
          { id: "BENAR", label: "BENAR", icon: "fa-circle-check" },
          { id: "SALAH", label: "SALAH", icon: "fa-circle-xmark" }
        ];

        const grid = document.createElement("div");
        grid.className = "grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1";

        choices.forEach((ch) => {
          const isSelected = currentAns === ch.id;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.disabled = isLocked;

          let style = "p-4 rounded-xl border-2 font-bold text-sm flex items-center justify-center gap-2.5 transition ";
          if (isLocked) {
            style += "cursor-not-allowed ";
            if (ch.id === soal.kunci) {
              style += "bg-emerald-50 border-emerald-600 text-emerald-800 ";
            } else if (isSelected && ch.id !== soal.kunci) {
              style += "bg-red-50 border-red-500 text-red-800 ";
            } else {
              style += "bg-slate-50 border-slate-200 text-slate-400 ";
            }
          } else {
            if (isSelected) {
              style += "bg-madrasah-700 border-madrasah-700 text-white shadow-sm ";
            } else {
              style += "bg-white border-slate-200 hover:border-madrasah-500 text-slate-700 ";
            }
          }

          btn.className = style;
          btn.innerHTML = \`<i class="fa-solid \${ch.icon} text-base"></i><span>\${ch.label}</span>\`;

          btn.addEventListener("click", () => {
            if (isLocked) return;
            state.answers[soal.nomor] = ch.id;
            saveProgress();
            renderNavGrid();
            renderQuestion(state.currentIndex);
          });

          grid.appendChild(btn);
        });

        container.appendChild(grid);
      }

      function formatKunciText(soal) {
        if (soal.tipe === "pg_tunggal" || soal.tipe === "benar_salah") {
          return soal.kunci;
        }
        if (soal.tipe === "pg_kompleks") {
          return Array.isArray(soal.kunci) ? soal.kunci.join(", ") : "-";
        }
        if (soal.tipe === "menjodohkan") {
          return (soal.pasangan || []).map((p, idx) => \`\${idx + 1}→\${p.kunciKanan}\`).join("; ");
        }
        return "-";
      }

      function formatStudentAnswerText(soal) {
        const ans = state.answers[soal.nomor];
        if (!ans) return "(Kosong)";
        if (soal.tipe === "pg_tunggal" || soal.tipe === "benar_salah") {
          return ans;
        }
        if (soal.tipe === "pg_kompleks") {
          return ans.length ? [...ans].sort().join(", ") : "(Kosong)";
        }
        if (soal.tipe === "menjodohkan") {
          return (soal.pasangan || []).map((p, idx) => \`\${idx + 1}→\${ans[p.id] || "-"}\`).join("; ");
        }
        return "-";
      }

      function handleLockAnswer() {
        const soal = BANK_SOAL[state.currentIndex];
        if (!soal || state.locked[soal.nomor] || !hasAnswer(soal)) return;

        state.locked[soal.nomor] = true;
        saveProgress();
        renderNavGrid();
        renderQuestion(state.currentIndex);
        updateLockedCounter();
      }

      function updateLockedCounter() {
        const lockedCount = Object.keys(state.locked).filter((k) => state.locked[k]).length;
        $("exam-locked-count").textContent = lockedCount;

        const btnSelesai = $("btn-selesai-refleksi");
        const hint = $("selesai-hint");
        if (lockedCount === BANK_SOAL.length) {
          btnSelesai.disabled = false;
          hint.textContent = \`Seluruh \${BANK_SOAL.length} soal sudah dikunci. Klik tombol di atas untuk mengisi refleksi.\`;
          hint.classList.remove("text-slate-500");
          hint.classList.add("text-emerald-700", "font-semibold");
        } else {
          btnSelesai.disabled = true;
          hint.textContent = \`Tersisa \${BANK_SOAL.length - lockedCount} soal lagi yang belum dikunci.\`;
          hint.classList.add("text-slate-500");
          hint.classList.remove("text-emerald-700", "font-semibold");
        }
      }

      function handleRefleksiSubmit(e) {
        e.preventDefault();
        if (state.submitted) return;

        const mudah = $("refleksi-mudah").value.trim();
        const sulit = $("refleksi-sulit").value.trim();

        if (!mudah || !sulit) {
          $("err-refleksi").textContent = "Kedua pertanyaan refleksi wajib diisi sebelum mengirim hasil.";
          $("err-refleksi").classList.remove("hidden");
          return;
        }

        $("err-refleksi").classList.add("hidden");
        state.submitted = true;
        state.refleksi = { mudah, sulit };

        if (timerInterval) clearInterval(timerInterval);

        let jumlahBenar = 0;
        BANK_SOAL.forEach((soal) => {
          if (evaluateQuestion(soal)) jumlahBenar += 1;
        });
        const jumlahSalah = BANK_SOAL.length - jumlahBenar;
        const nilaiAkhir = BANK_SOAL.length > 0 ? Math.round((jumlahBenar / BANK_SOAL.length) * 100) : 0;

        const totalDetikTerpakai = Math.max(1, (KONFIGURASI_UJIAN.DURASI_MENIT * 60) - Math.max(0, state.timeLeft));
        const menitPakai = Math.floor(totalDetikTerpakai / 60);
        const detikPakai = totalDetikTerpakai % 60;
        const durasiText = \`\${menitPakai}m \${detikPakai}d\`;

        const record = {
          id: \`\${Date.now()}_\${Math.random().toString(36).slice(2, 7)}\`,
          timestamp: new Date().toLocaleString("id-ID"),
          nama: state.student.nama,
          kelas: state.student.kelas,
          absen: state.student.absen,
          durasi: durasiText,
          benar: jumlahBenar,
          salah: jumlahSalah,
          nilai: nilaiAkhir,
          refleksiMudah: mudah,
          refleksiSulit: sulit
        };

        saveToTeacherRekap(record);
        clearProgress();

        $("modal-refleksi").classList.add("hidden");
        renderResultView(record);
        switchView("result");
      }

      function saveToTeacherRekap(record) {
        if (!storageAvailable) return;
        try {
          const existing = JSON.parse(localStorage.getItem(KONFIGURASI_UJIAN.STORAGE_KEY_REKAP) || "[]");
          existing.push(record);
          localStorage.setItem(KONFIGURASI_UJIAN.STORAGE_KEY_REKAP, JSON.stringify(existing));
        } catch (e) {
          // ignore
        }
      }

      function renderResultView(record) {
        $("res-nama").textContent = record.nama;
        $("res-meta").textContent = \`Kelas \${record.kelas} • No. Absen \${record.absen} • Waktu Pengerjaan: \${record.durasi}\`;
        $("res-nilai").textContent = record.nilai;
        $("res-benar").textContent = record.benar;
        $("res-jumlah-benar").textContent = record.benar;
        $("res-jumlah-salah").textContent = record.salah;
        $("res-refleksi-mudah").textContent = \`"\${record.refleksiMudah}"\`;
        $("res-refleksi-sulit").textContent = \`"\${record.refleksiSulit}"\`;

        const tbody = $("res-detail-tbody");
        tbody.innerHTML = "";

        const tipeShort = {
          pg_tunggal: "PG Tunggal",
          pg_kompleks: "PG Kompleks",
          menjodohkan: "Menjodohkan",
          benar_salah: "Benar / Salah"
        };

        BANK_SOAL.forEach((soal) => {
          const isCorrect = evaluateQuestion(soal);
          const tr = document.createElement("tr");
          tr.className = isCorrect ? "bg-white" : "bg-red-50/30";

          tr.innerHTML = \`
            <td class="py-2.5 px-3 text-center font-bold text-slate-700">\${soal.nomor}</td>
            <td class="py-2.5 px-3 text-slate-600">\${tipeShort[soal.tipe] || soal.tipe}</td>
            <td class="py-2.5 px-3 font-medium \${isCorrect ? "text-emerald-700" : "text-red-700"}">\${formatStudentAnswerText(soal)}</td>
            <td class="py-2.5 px-3 font-semibold text-slate-800">\${formatKunciText(soal)}</td>
            <td class="py-2.5 px-3 text-center">
              \${isCorrect
                ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">Benar</span>'
                : '<span class="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-[11px]">Salah</span>'
              }
            </td>
          \`;
          tbody.appendChild(tr);
        });
      }

      function getTeacherData() {
        if (!storageAvailable) return [];
        try {
          return JSON.parse(localStorage.getItem(KONFIGURASI_UJIAN.STORAGE_KEY_REKAP) || "[]");
        } catch (e) {
          return [];
        }
      }

      function renderTeacherDashboard() {
        const allData = getTeacherData();
        const searchTerm = $("filter-search").value.trim().toLowerCase();
        const kelasFilter = $("filter-kelas").value;

        const filtered = allData.filter((item) => {
          const matchKelas = kelasFilter === "ALL" || item.kelas === kelasFilter;
          const matchSearch =
            !searchTerm ||
            item.nama.toLowerCase().includes(searchTerm) ||
            (item.refleksiMudah && item.refleksiMudah.toLowerCase().includes(searchTerm)) ||
            (item.refleksiSulit && item.refleksiSulit.toLowerCase().includes(searchTerm));
          return matchKelas && matchSearch;
        });

        $("stat-total").textContent = filtered.length;
        if (filtered.length > 0) {
          const scores = filtered.map((d) => Number(d.nilai) || 0);
          const sum = scores.reduce((a, b) => a + b, 0);
          $("stat-avg").textContent = (sum / scores.length).toFixed(1);
          $("stat-max").textContent = Math.max(...scores);
          $("stat-min").textContent = Math.min(...scores);
        } else {
          $("stat-avg").textContent = "0";
          $("stat-max").textContent = "0";
          $("stat-min").textContent = "0";
        }

        const tbody = $("teacher-tbody");
        tbody.innerHTML = "";

        if (filtered.length === 0) {
          tbody.innerHTML = \`
            <tr>
              <td colspan="8" class="py-8 text-center text-slate-500">
                Belum ada data hasil ujian siswa yang sesuai filter.
              </td>
            </tr>
          \`;
          return;
        }

        filtered.forEach((item, index) => {
          const tr = document.createElement("tr");
          tr.className = "hover:bg-slate-50 align-top";
          tr.innerHTML = \`
            <td class="py-3 px-3 text-center font-semibold text-slate-600">\${index + 1}</td>
            <td class="py-3 px-3">
              <div class="font-bold text-slate-800">\${escapeHtml(item.nama)}</div>
              <div class="text-[10px] text-slate-400">\${escapeHtml(item.timestamp || "")}</div>
            </td>
            <td class="py-3 px-3 font-medium text-slate-700">\${escapeHtml(item.kelas)}</td>
            <td class="py-3 px-3 text-center font-semibold text-slate-700">\${item.absen}</td>
            <td class="py-3 px-3 text-slate-600">\${escapeHtml(item.durasi)}</td>
            <td class="py-3 px-3 text-center">
              <span class="text-emerald-700 font-bold">\${item.benar}</span> / <span class="text-red-600 font-bold">\${item.salah}</span>
            </td>
            <td class="py-3 px-3 text-center">
              <span class="px-2.5 py-1 rounded-lg font-extrabold \${item.nilai >= 75 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}">\${item.nilai}</span>
            </td>
            <td class="py-3 px-3 text-[11px] space-y-1 max-w-xs">
              <div><strong class="text-emerald-700">Mudah:</strong> \${escapeHtml(item.refleksiMudah)}</div>
              <div><strong class="text-amber-700">Sulit:</strong> \${escapeHtml(item.refleksiSulit)}</div>
            </td>
          \`;
          tbody.appendChild(tr);
        });
      }

      function exportToCSV() {
        const data = getTeacherData();
        if (data.length === 0) {
          alert("Belum ada data siswa untuk diekspor.");
          return;
        }

        const headers = [
          "No",
          "Waktu Selesai",
          "Nama Lengkap",
          "Kelas",
          "No Absen",
          "Durasi Pengerjaan",
          "Jumlah Benar",
          "Jumlah Salah",
          "Nilai Akhir (0-100)",
          "Refleksi: Materi Paling Mudah",
          "Refleksi: Bagian Masih Sulit"
        ];

        const rows = data.map((item, idx) => [
          idx + 1,
          item.timestamp || "",
          item.nama,
          item.kelas,
          item.absen,
          item.durasi,
          item.benar,
          item.salah,
          item.nilai,
          item.refleksiMudah,
          item.refleksiSulit
        ]);

        const csvEscape = (val) => {
          const str = String(val ?? "").replace(/"/g, '""');
          return \`"\${str}"\`;
        };

        const csvContent = "\\uFEFF" + [
          headers.map(csvEscape).join(","),
          ...rows.map((r) => r.map(csvEscape).join(","))
        ].join("\\r\\n");

        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = \`\${KONFIGURASI_UJIAN.CSV_FILENAME_PREFIX}_\${new Date().toISOString().slice(0, 10)}.csv\`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }

      function handleDeleteAllData() {
        const data = getTeacherData();
        if (data.length === 0) {
          alert("Data rekap sudah kosong.");
          return;
        }

        const konfirmasi1 = confirm(\`Apakah Anda yakin ingin menghapus SELURUH (\${data.length}) data hasil ujian siswa? Tindakan ini tidak dapat dibatalkan.\`);
        if (!konfirmasi1) return;

        const konfirmasi2 = prompt('Ketik kata "HAPUS" untuk mengonfirmasi penghapusan permanen seluruh data:');
        if (konfirmasi2 !== "HAPUS") {
          alert("Penghapusan dibatalkan karena kata konfirmasi tidak sesuai.");
          return;
        }

        if (storageAvailable) {
          localStorage.removeItem(KONFIGURASI_UJIAN.STORAGE_KEY_REKAP);
        }
        renderTeacherDashboard();
        alert("Seluruh data rekap berhasil dihapus.");
      }

      function escapeHtml(str) {
        return String(str ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }

      let eventsBound = false;
      function bindEvents() {
        if (eventsBound) return;
        eventsBound = true;

        $("form-login").addEventListener("submit", handleLoginSubmit);
        $("btn-kunci-jawaban").addEventListener("click", handleLockAnswer);

        $("btn-prev").addEventListener("click", () => {
          if (state.currentIndex > 0) {
            state.currentIndex -= 1;
            saveProgress();
            renderNavGrid();
            renderQuestion(state.currentIndex);
          }
        });

        $("btn-next").addEventListener("click", () => {
          if (state.currentIndex < BANK_SOAL.length - 1) {
            state.currentIndex += 1;
            saveProgress();
            renderNavGrid();
            renderQuestion(state.currentIndex);
          }
        });

        $("btn-selesai-refleksi").addEventListener("click", () => {
          const lockedCount = Object.keys(state.locked).filter((k) => state.locked[k]).length;
          if (lockedCount < BANK_SOAL.length) return;
          $("btn-batal-refleksi").classList.remove("hidden");
          $("modal-refleksi").classList.remove("hidden");
        });

        $("btn-batal-refleksi").addEventListener("click", () => {
          $("modal-refleksi").classList.add("hidden");
        });

        $("form-refleksi").addEventListener("submit", handleRefleksiSubmit);

        $("btn-kembali-awal").addEventListener("click", () => {
          $("form-login").reset();
          $("form-refleksi").reset();
          switchView("login");
        });

        $("btn-buka-guru").addEventListener("click", () => {
          $("input-pin-guru").value = "";
          $("err-pin-guru").classList.add("hidden");
          $("modal-pin-guru").classList.remove("hidden");
          setTimeout(() => $("input-pin-guru").focus(), 100);
        });

        $("btn-tutup-pin").addEventListener("click", () => {
          $("modal-pin-guru").classList.add("hidden");
        });

        $("form-pin-guru").addEventListener("submit", (e) => {
          e.preventDefault();
          const pinInput = $("input-pin-guru").value.trim();
          if (pinInput === KONFIGURASI_UJIAN.PIN_GURU) {
            $("modal-pin-guru").classList.add("hidden");
            renderTeacherDashboard();
            switchView("teacher");
          } else {
            $("err-pin-guru").textContent = "PIN Guru tidak sesuai. Silakan coba lagi.";
            $("err-pin-guru").classList.remove("hidden");
          }
        });

        $("btn-keluar-guru").addEventListener("click", () => {
          if (state.student.nama && !state.submitted && state.timeLeft > 0) {
            switchView("exam");
          } else {
            switchView("login");
          }
        });

        $("filter-search").addEventListener("input", renderTeacherDashboard);
        $("filter-kelas").addEventListener("change", renderTeacherDashboard);
        $("btn-export-csv").addEventListener("click", exportToCSV);
        $("btn-print-rekap").addEventListener("click", () => window.print());
        $("btn-hapus-semua").addEventListener("click", handleDeleteAllData);
      }

      document.addEventListener("DOMContentLoaded", init);
    })();
  </script>
</body>
</html>`;
}
